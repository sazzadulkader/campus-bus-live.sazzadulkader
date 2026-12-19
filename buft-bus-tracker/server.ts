import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  BUS_ROUTES,
  BUFT_CAMPUS,
  BUFT_TRACKING_PORTAL_URL,
  INITIAL_NOTICES,
  REAL_BUFT_FLEET_SEED,
  STUDENT_ROUTINES,
} from './src/data/campusData.ts';
import type { NoticeCategory, NoticeItem } from './src/types/app.ts';
import {
  fetchSingleBongoIotLink,
  fetchSingleBongoIotLinkWithDiag,
  getBongoIotLiveSnapshot,
  isAllowedBongoIotQuickviewUrl,
} from './src/server/bongoIotService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DAILY_MESSAGE_LIMIT = 10;
const ALLOWED_CATEGORIES: NoticeCategory[] = ['Sighting', 'Bus', 'Academic', 'Exam', 'Urgent'];

const DATA_DIR = path.resolve(__dirname, 'data');
const NOTICES_FILE = path.resolve(DATA_DIR, 'notices.json');
const VISITORS_FILE = path.resolve(DATA_DIR, 'visitors.json');

// Verify resolved files stay safely inside DATA_DIR
if (
  !NOTICES_FILE.startsWith(DATA_DIR + path.sep) ||
  !VISITORS_FILE.startsWith(DATA_DIR + path.sep)
) {
  throw new Error('Invalid data storage path');
}

// Initialize Gemini SDK on server side only
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// In-memory store with JSON file persistence for community notices
let notices: NoticeItem[] = loadNotices();
const sseClients = new Set<Response>();

// Track daily free chat usage per client ID & UTC date (resets daily)
const dailyChatCounts = new Map<string, number>();

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getClientKey(req: Request): string {
  const headerId = req.headers['x-client-id'];
  const raw = typeof headerId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerId)
    ? headerId
    : req.ip || 'anonymous';
  return `${todayKey()}:${raw}`;
}

function loadNotices(): NoticeItem[] {
  try {
    if (fs.existsSync(NOTICES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NOTICES_FILE, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.slice(0, 40);
      }
    }
  } catch (err) {
    console.warn('Could not read notices.json, using initial seeds:', err);
  }
  return [...INITIAL_NOTICES];
}

function persistNotices(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(NOTICES_FILE, JSON.stringify(notices.slice(0, 40), null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist notices.json:', err);
  }
}

function broadcastNotices(): void {
  const payload = `data: ${JSON.stringify({ type: 'sync', notices })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeCategory(val: unknown): NoticeCategory {
  if (typeof val === 'string' && (ALLOWED_CATEGORIES as string[]).includes(val)) {
    return val as NoticeCategory;
  }
  return 'Bus';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STUDENT_ID_RE = /^\d{3}-\d{3}-\d{3}$/;
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_TEMP_IMAGE_CHARS = 450_000;
const TEMP_IMAGE_TTL_MS = 24 * 60 * 60 * 1000;

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function sanitizeTempImage(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_TEMP_IMAGE_CHARS) return undefined;
  if (!SAFE_IMAGE_DATA_URL_RE.test(trimmed)) return undefined;
  return trimmed;
}

function pruneExpiredImages(): void {
  const now = Date.now();
  let changed = false;
  notices = notices.map((n) => {
    if (n.imageDataUrl && n.imageExpiresAt && Date.parse(n.imageExpiresAt) <= now) {
      changed = true;
      const { imageDataUrl: _img, imageExpiresAt: _exp, ...rest } = n;
      return rest;
    }
    return n;
  });
  if (changed) persistNotices();
}

function buildRoutineSummary(): string {
  return STUDENT_ROUTINES.map((r) => {
    const classLines = r.classes
      .map(
        (c) =>
          `  - ${c.time} | ${c.courseCode} ${c.courseTitle} (${c.type}) | Room: ${c.room}, ${c.building} | Teacher: ${c.teacher}`
      )
      .join('\n');
    return `Roll ${r.roll} (${r.studentName}) | ${r.department} (${r.batch}, ${r.section}) | Recommended Bus: ${r.recommendedBus}\n${classLines}`;
  }).join('\n\n');
}

function buildRouteSummary(): string {
  return BUS_ROUTES.map(
    (r) =>
      `${r.name} (${r.areaGroup}, ~${r.distanceKm} km): ${r.stops.map((s) => s.name).join(' -> ')}`
  ).join('\n');
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// ---- Real Live BongoIoT Telemetry Feed (25 hardcoded BUFT quickview URLs, SSRF-safe) ----
app.get('/api/fleet/live', async (_req, res) => {
  try {
    const snapshot = await getBongoIotLiveSnapshot(false);
    res.json({
      ok: true,
      source: 'bongoiot',
      ...snapshot,
    });
  } catch (err: unknown) {
    res.status(502).json({
      ok: false,
      source: 'bongoiot',
      vehicles: [],
      totalConfigured: 25,
      syncedAt: null,
      error: err instanceof Error ? err.message : 'Failed to fetch BongoIoT live feed',
    });
  }
});

app.post('/api/fleet/live/refresh', async (_req, res) => {
  try {
    const snapshot = await getBongoIotLiveSnapshot(true);
    res.json({
      ok: true,
      source: 'bongoiot',
      ...snapshot,
    });
  } catch (err: unknown) {
    res.status(502).json({
      ok: false,
      source: 'bongoiot',
      vehicles: [],
      totalConfigured: 25,
      syncedAt: null,
      error: err instanceof Error ? err.message : 'Failed to refresh BongoIoT live feed',
    });
  }
});

// Alias endpoint for BongoIoT live sync (GET & POST)
app.all('/api/bongoiot-sync', async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const force = req.method === 'POST' || req.query?.refresh === '1';
  try {
    const trackingUrl = cleanText(req.body?.trackingUrl, 400);
    const busId = cleanText(req.body?.busId, 40);
    if (req.method === 'POST' && trackingUrl && isAllowedBongoIotQuickviewUrl(trackingUrl)) {
      const { vehicle, diagnostic } = await fetchSingleBongoIotLinkWithDiag(busId || 'custom', trackingUrl);
      res.json({
        ok: Boolean(vehicle),
        source: 'bongoiot',
        vehicles: vehicle ? [vehicle] : [],
        diagnostics: [diagnostic],
        totalConfigured: 25,
        syncedAt: new Date().toISOString(),
        fromCache: false,
      });
      return;
    }
    const snapshot = await getBongoIotLiveSnapshot(force);
    res.json({
      ok: true,
      source: 'bongoiot',
      ...snapshot,
    });
  } catch (err: unknown) {
    res.status(502).json({
      ok: false,
      source: 'bongoiot',
      vehicles: [],
      totalConfigured: 25,
      syncedAt: null,
      error: err instanceof Error ? err.message : 'Failed to sync BongoIoT feed',
    });
  }
});

// ---- Unified Portal / Single-Link / Manual JSON Sync Endpoint ----
app.post('/api/sync-buft-tracking', async (req, res) => {
  const checkedAt = new Date().toISOString();
  const busId = cleanText(req.body?.busId, 40);
  const trackingUrl = cleanText(req.body?.trackingUrl, 400);
  const rawPayloadJson = req.body?.payloadJson;

  // 1) Admin/tester pasted single-bus JSON telemetry (no outbound request)
  if (typeof rawPayloadJson === 'string' && rawPayloadJson.trim()) {
    try {
      const parsed = JSON.parse(rawPayloadJson.trim()) as Record<string, unknown>;
      const lat = Number(parsed?.lat ?? parsed?.latitude);
      const lng = Number(parsed?.lng ?? parsed?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(400).json({
          synced: false,
          source: 'none',
          message: 'JSON must include numeric lat and lng fields.',
          checkedAt,
        });
        return;
      }
      if (lat < 20 || lat > 27 || lng < 87 || lng > 93) {
        res.status(400).json({
          synced: false,
          source: 'none',
          message: 'Coordinates must be inside Bangladesh bounds (lat 20–27, lng 87–93).',
          checkedAt,
        });
        return;
      }
      const speedVal = Number(parsed?.speedKmh ?? parsed?.speed ?? 0);
      const speedKmh = Number.isFinite(speedVal) && speedVal >= 0 ? Math.round(speedVal) : 0;
      const angleVal = Number(parsed?.heading ?? parsed?.angle);
      const angle = Number.isFinite(angleVal) ? ((angleVal % 360) + 360) % 360 : null;
      const rawStatusStr = cleanText(parsed?.sts ?? parsed?.status, 24);
      const normStatus =
        /^(running|active|moving|online)$/i.test(rawStatusStr) || speedKmh > 1
          ? 'Active'
          : /^(stopped|idle|inactive|parked)$/i.test(rawStatusStr)
          ? 'Inactive'
          : 'Inactive';
      const tsRaw = parsed?.timestamp ?? parsed?.dataInsertedTimeMs ?? parsed?.data_inserted_time_mili;
      const tsNum =
        typeof tsRaw === 'number' && Number.isFinite(tsRaw)
          ? tsRaw > 1e12
            ? tsRaw
            : tsRaw * 1000
          : typeof tsRaw === 'string' && Number.isFinite(Date.parse(tsRaw))
          ? Date.parse(tsRaw)
          : Date.now();
      const targetId = busId || cleanText(parsed?.id ?? parsed?.fleetId, 40) || 'custom';
      const location = cleanText(parsed?.location ?? parsed?.liveLocationText, 140);

      res.json({
        synced: true,
        source: 'manual',
        checkedAt,
        syncedAt: new Date(tsNum).toISOString(),
        coordinatesUpdated: 1,
        vehicles: [
          {
            fleetId: targetId,
            linkId: 'manual',
            vehicleName: cleanText(parsed?.vehicleName ?? parsed?.name, 60) || targetId,
            sts: rawStatusStr || (normStatus === 'Active' ? 'Running' : 'Stopped'),
            status: normStatus,
            lat,
            lng,
            angle,
            speedKmh,
            location: location || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
            since: cleanText(parsed?.since, 20),
            dataInsertedTime: new Date(tsNum).toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
            dataInsertedTimeMs: tsNum,
            fetchedAtMs: Date.now(),
            sourceUrl: trackingUrl || BUFT_TRACKING_PORTAL_URL,
          },
        ],
        message: `Validated live coordinates for ${targetId} (${lat.toFixed(5)}, ${lng.toFixed(5)}).`,
      });
      return;
    } catch {
      res.status(400).json({
        synced: false,
        source: 'none',
        message: 'Invalid JSON syntax. Example: {"lat": 23.8848, "lng": 90.3608, "speedKmh": 0, "status": "Stopped"}',
        checkedAt,
      });
      return;
    }
  }

  // 2) Single BongoIoT quickview URL sync (strictly allowlisted HTTPS app.bongoiot.com/jsp/quickview.jsp)
  if (trackingUrl && isAllowedBongoIotQuickviewUrl(trackingUrl)) {
    try {
      const vehicle = await fetchSingleBongoIotLink(busId || 'custom', trackingUrl);
      if (!vehicle) {
        res.json({
          synced: false,
          source: 'none',
          checkedAt,
          message: 'BongoIoT quickview link did not return valid live GPS coordinates yet.',
        });
        return;
      }
      res.json({
        synced: true,
        source: 'bongoiot',
        checkedAt,
        syncedAt: new Date().toISOString(),
        coordinatesUpdated: 1,
        vehicles: [vehicle],
        message: `Synced ${vehicle.vehicleName}: ${vehicle.sts} (${vehicle.lat.toFixed(5)}, ${vehicle.lng.toFixed(5)}).`,
      });
      return;
    } catch {
      res.json({
        synced: false,
        source: 'none',
        checkedAt,
        message: 'Could not reach the BongoIoT quickview link right now.',
      });
      return;
    }
  }

  // 3) Reject non-allowlisted URLs to prevent SSRF
  if (trackingUrl && !validatePortalUrl(trackingUrl)) {
    res.status(400).json({
      synced: false,
      source: 'none',
      checkedAt,
      message: 'Only HTTPS links on app.bongoiot.com/jsp/quickview.jsp or sms.buft.ac.bd (*.buft.ac.bd) are allowed.',
    });
    return;
  }

  // 4) Default fleet sync across all allowlisted BongoIoT quickview feeds
  if (!trackingUrl) {
    try {
      const snapshot = await getBongoIotLiveSnapshot(true);
      res.json({
        synced: snapshot.vehicles.length > 0,
        source: 'bongoiot',
        checkedAt,
        coordinatesUpdated: snapshot.vehicles.length,
        ...snapshot,
        message: `Synced ${snapshot.vehicles.length}/${snapshot.totalConfigured} BongoIoT-linked BUFT vehicles.`,
      });
      return;
    } catch (err: unknown) {
      res.status(502).json({
        synced: false,
        source: 'none',
        checkedAt,
        vehicles: [],
        message: err instanceof Error ? err.message : 'Failed to refresh tracking feeds.',
      });
      return;
    }
  }

  // 5) Allowlisted sms.buft.ac.bd page/endpoint proxy check
  const portalUrl = validatePortalUrl(trackingUrl);
  if (!portalUrl) {
    res.status(400).json({ synced: false, source: 'none', checkedAt, message: 'Invalid portal URL.' });
    return;
  }
  const headers: Record<string, string> = {
    Accept: 'application/json, text/html;q=0.9',
    'User-Agent': 'BUFT-Bus-Tracker/1.0',
  };
  const serverCookie = process.env.BUFT_PORTAL_COOKIE?.trim();
  if (serverCookie) headers['Cookie'] = serverCookie;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);
  try {
    const upstream = await fetch(portalUrl, { method: 'GET', headers, redirect: 'manual', signal: controller.signal });
    if (upstream.status === 401 || upstream.status === 403 || upstream.status === 302) {
      res.json({
        synced: false,
        source: 'none',
        authRequired: true,
        checkedAt,
        message: `Portal responded HTTP ${upstream.status} (login required). Paste the vehicle's BongoIoT quickview link or JSON telemetry to plot it on the map.`,
      });
      return;
    }
    res.json({
      synced: false,
      source: 'none',
      checkedAt,
      message: `Portal responded HTTP ${upstream.status} without direct JSON GPS coordinates. Paste the vehicle's BongoIoT quickview link or JSON telemetry instead.`,
    });
  } catch {
    res.json({
      synced: false,
      source: 'none',
      checkedAt,
      message: 'Unable to reach sms.buft.ac.bd directly. Paste the vehicle BongoIoT quickview link or JSON telemetry.',
    });
  } finally {
    clearTimeout(timeout);
  }
});

// ---- BUFT Portal Coordinate Sync Proxy (SSRF-safe allowlist) ----
function validatePortalUrl(raw: unknown): string | null {
  const candidate =
    typeof raw === 'string' && raw.trim()
      ? raw.trim()
      : process.env.BUFT_PORTAL_URL || BUFT_TRACKING_PORTAL_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Strictly allow official BUFT portal host(s) only
    if (host !== 'sms.buft.ac.bd' && !host.endsWith('.buft.ac.bd')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

app.get('/api/fleet/sync-config', (_req, res) => {
  const portalUrl = validatePortalUrl(process.env.BUFT_PORTAL_URL) || BUFT_TRACKING_PORTAL_URL;
  res.json({
    portalUrl,
    allowedHostPattern: 'sms.buft.ac.bd (*.buft.ac.bd, HTTPS only)',
    cookieConfigured: Boolean(process.env.BUFT_PORTAL_COOKIE?.trim()),
    seedCount: REAL_BUFT_FLEET_SEED.length,
  });
});

app.post('/api/fleet/sync', async (req, res) => {
  const portalUrl = validatePortalUrl(req.body?.portalUrl);
  if (!portalUrl) {
    res.status(400).json({
      portalUrl: BUFT_TRACKING_PORTAL_URL,
      synced: false,
      source: 'seed',
      message: 'Only HTTPS URLs on sms.buft.ac.bd (*.buft.ac.bd) are allowed for proxy sync.',
      checkedAt: new Date().toISOString(),
    });
    return;
  }

  const headers: Record<string, string> = {
    Accept: 'application/json, text/html;q=0.9',
    'User-Agent': 'BUFT-Bus-Tracker/1.0',
  };
  const serverCookie = process.env.BUFT_PORTAL_COOKIE?.trim();
  if (serverCookie) {
    headers['Cookie'] = serverCookie;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);

  try {
    const upstream = await fetch(portalUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: controller.signal,
    });

    const checkedAt = new Date().toISOString();
    const contentType = upstream.headers.get('content-type') || '';

    if (upstream.status === 401 || upstream.status === 403 || upstream.status === 302) {
      res.json({
        portalUrl,
        synced: false,
        source: 'none',
        authRequired: true,
        message: `Portal responded HTTP ${upstream.status} (authentication required). All 26 buses remain Unverified / Offline Sync until live portal JSON telemetry is available.`,
        checkedAt,
      });
      return;
    }

    if (!upstream.ok) {
      res.json({
        portalUrl,
        synced: false,
        source: 'none',
        message: `Portal responded HTTP ${upstream.status}. All 26 buses remain Unverified / Offline Sync.`,
        checkedAt,
      });
      return;
    }

    if (contentType.includes('application/json')) {
      const json = (await upstream.json()) as unknown;
      const list = Array.isArray(json)
        ? json
        : json && typeof json === 'object' && Array.isArray((json as Record<string, unknown>).vehicles)
        ? ((json as Record<string, unknown>).vehicles as unknown[])
        : [];
      const coordinates = list
        .slice(0, 40)
        .map((item) => {
          const obj = item as Record<string, unknown>;
          const id = cleanText(obj?.id ?? obj?.vehicle ?? obj?.name, 40);
          const lat = Number(obj?.lat ?? obj?.latitude);
          const lng = Number(obj?.lng ?? obj?.longitude);
          if (!id || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          if (lat < 20 || lat > 27 || lng < 87 || lng > 93) return null;
          const speedVal = Number(obj?.speedKmh ?? obj?.speed);
          const headingVal = Number(obj?.heading);
          return {
            id,
            lat,
            lng,
            status: typeof obj?.status === 'string' ? cleanText(obj.status, 20) : undefined,
            speedKmh: Number.isFinite(speedVal) && speedVal >= 0 ? speedVal : undefined,
            heading: Number.isFinite(headingVal) ? headingVal : undefined,
            timestamp: obj?.timestamp ?? obj?.updatedAt ?? Date.now(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      res.json({
        portalUrl,
        synced: coordinates.length > 0,
        source: coordinates.length > 0 ? 'portal' : 'none',
        coordinatesUpdated: coordinates.length,
        coordinates,
        message:
          coordinates.length > 0
            ? `Synced ${coordinates.length} live vehicle coordinates from BUFT portal.`
            : 'Portal returned JSON without valid coordinate entries. All buses remain Unverified.',
        checkedAt,
      });
      return;
    }

    const html = await upstream.text();
    const looksLikeLogin = /login|sign\s*in|password|auth/i.test(html.slice(0, 4000));
    res.json({
      portalUrl,
      synced: false,
      source: 'none',
      authRequired: looksLikeLogin,
      message: looksLikeLogin
        ? 'Portal returned a login page (auth required). Configure BUFT_PORTAL_COOKIE on the server to enable direct coordinate sync. All buses remain Unverified / Offline Sync.'
        : 'Portal returned an HTML page instead of a JSON telemetry feed. All buses remain Unverified / Offline Sync.',
      checkedAt,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Connection timeout or network error';
    res.json({
      portalUrl,
      synced: false,
      source: 'none',
      message: `Unable to reach portal directly (${errMsg.slice(0, 80)}). All 26 buses remain Unverified / Offline Sync.`,
      checkedAt: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timeout);
  }
});

// ---- Real-Time Notice Board Routes ----
app.get('/api/notices', (_req, res) => {
  pruneExpiredImages();
  res.json({ notices, serverTime: new Date().toISOString() });
});

app.get('/api/notices/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ type: 'sync', notices })}\n\n`);
  sseClients.add(res);

  const keepAlive = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

app.post('/api/notices', (req, res) => {
  const title = cleanText(req.body?.title, 120);
  const content = cleanText(req.body?.content, 600);
  const author = cleanText(req.body?.author, 50) || 'BUFT Student';
  const authorEmail = cleanText(req.body?.authorEmail, 120).toLowerCase();
  const authorIdNumber = cleanText(req.body?.authorIdNumber, 20);
  const rawImage = req.body?.imageDataUrl;
  const imageDataUrl = sanitizeTempImage(rawImage);
  const category = sanitizeCategory(req.body?.category);
  const pinned = Boolean(req.body?.pinned);
  const isUserReport = Boolean(req.body?.isUserReport || category === 'Sighting');
  const busId = cleanText(req.body?.busId, 40) || undefined;
  const busLabel = cleanText(req.body?.busLabel, 80) || undefined;
  const reportLocation = cleanText(req.body?.reportLocation, 80) || undefined;

  if (!EMAIL_RE.test(authorEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!STUDENT_ID_RE.test(authorIdNumber)) {
    res.status(400).json({ error: 'Please enter a valid ID Number in 000-000-000 format.' });
    return;
  }
  if (typeof rawImage === 'string' && rawImage.trim() && !imageDataUrl) {
    res.status(400).json({ error: 'Image must be a valid PNG, JPG, WebP, or GIF under ~330 KB.' });
    return;
  }
  if (title.length < 3 || content.length < 3) {
    res.status(400).json({ error: 'Title and message must be at least 3 characters.' });
    return;
  }

  pruneExpiredImages();
  const now = new Date().toISOString();
  const newNotice: NoticeItem = {
    id: `notice-${crypto.randomBytes(6).toString('hex')}`,
    title,
    content,
    category,
    author,
    authorIdNumber,
    authorEmailMasked: maskEmail(authorEmail),
    imageDataUrl,
    imageExpiresAt: imageDataUrl ? new Date(Date.now() + TEMP_IMAGE_TTL_MS).toISOString() : undefined,
    pinned,
    isUserReport,
    busId,
    busLabel,
    reportLocation,
    createdAt: now,
    updatedAt: now,
  };

  notices = [newNotice, ...notices].slice(0, 40);
  persistNotices();
  broadcastNotices();
  res.status(201).json({ notice: newNotice, notices });
});

app.put('/api/notices/:id', (req, res) => {
  const id = cleanText(req.params.id, 64);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    res.status(400).json({ error: 'Invalid notice ID.' });
    return;
  }
  const idx = notices.findIndex((n) => n.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Notice not found.' });
    return;
  }

  const title = cleanText(req.body?.title, 120);
  const content = cleanText(req.body?.content, 600);
  const author = cleanText(req.body?.author, 50) || notices[idx].author;
  const authorEmail = cleanText(req.body?.authorEmail, 120).toLowerCase();
  const authorIdNumber = cleanText(req.body?.authorIdNumber, 20);
  const removeImage = Boolean(req.body?.removeImage);
  const rawImage = req.body?.imageDataUrl;
  const hasNewImage = typeof rawImage === 'string' && rawImage.trim().length > 0;
  const sanitizedImage = hasNewImage ? sanitizeTempImage(rawImage) : undefined;
  const category = req.body?.category ? sanitizeCategory(req.body.category) : notices[idx].category;
  const pinned = typeof req.body?.pinned === 'boolean' ? req.body.pinned : notices[idx].pinned;

  if (!EMAIL_RE.test(authorEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address to update this post.' });
    return;
  }
  if (!STUDENT_ID_RE.test(authorIdNumber)) {
    res.status(400).json({ error: 'Please enter a valid ID Number in 000-000-000 format.' });
    return;
  }
  if (hasNewImage && !sanitizedImage) {
    res.status(400).json({ error: 'Image must be a valid PNG, JPG, WebP, or GIF under ~330 KB.' });
    return;
  }
  if (title.length < 3 || content.length < 3) {
    res.status(400).json({ error: 'Title and message must be at least 3 characters.' });
    return;
  }

  notices[idx] = {
    ...notices[idx],
    title,
    content,
    author,
    authorIdNumber,
    authorEmailMasked: maskEmail(authorEmail),
    imageDataUrl: removeImage ? undefined : sanitizedImage || notices[idx].imageDataUrl,
    imageExpiresAt: removeImage
      ? undefined
      : sanitizedImage
      ? new Date(Date.now() + TEMP_IMAGE_TTL_MS).toISOString()
      : notices[idx].imageExpiresAt,
    category,
    pinned,
    updatedAt: new Date().toISOString(),
  };

  persistNotices();
  broadcastNotices();
  res.json({ notice: notices[idx], notices });
});

app.delete('/api/notices/:id', (req, res) => {
  const id = cleanText(req.params.id, 64);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    res.status(400).json({ error: 'Invalid notice ID.' });
    return;
  }
  const exists = notices.some((n) => n.id === id);
  if (!exists) {
    res.status(404).json({ error: 'Notice not found.' });
    return;
  }
  notices = notices.filter((n) => n.id !== id);
  persistNotices();
  broadcastNotices();
  res.json({ ok: true, notices });
});

// ---- AI Assistant Route (Gemini Interactions API) ----
app.get('/api/chat/quota', (req, res) => {
  const key = getClientKey(req);
  const used = dailyChatCounts.get(key) || 0;
  res.json({
    limit: DAILY_MESSAGE_LIMIT,
    used,
    remaining: Math.max(0, DAILY_MESSAGE_LIMIT - used),
    date: todayKey(),
  });
});

app.post('/api/chat', async (req, res) => {
  const clientKey = getClientKey(req);
  const usedSoFar = dailyChatCounts.get(clientKey) || 0;

  if (usedSoFar >= DAILY_MESSAGE_LIMIT) {
    res.status(429).json({
      error:
        'Daily Free Limit reached (10/10 messages used today). Please come back tomorrow! / আজকের ফ্রি সীমা (১০/১০ মেসেজ) শেষ হয়েছে। আগামীকাল আবার চেষ্টা করুন।',
      used: usedSoFar,
      remaining: 0,
      limit: DAILY_MESSAGE_LIMIT,
    });
    return;
  }

  const message = cleanText(req.body?.message, 800);
  if (!message) {
    res.status(400).json({ error: 'Please enter a message.' });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error:
        'Gemini API key is not configured on the server yet. Please check Settings > Secrets to enable the AI Assistant.',
    });
    return;
  }

  // Compact verified fleet summary for fastest possible model response
  const fleetRaw = Array.isArray(req.body?.fleetSnapshot) ? req.body.fleetSnapshot.slice(0, 26) : [];
  const fleetLines = fleetRaw
    .map((b: Record<string, unknown>) => {
      const name = cleanText(b?.vehicleName, 20) || `Bus ${cleanText(b?.label, 10)}`;
      const origin = cleanText(b?.originLabel, 28) || cleanText(b?.routeName, 36);
      const driver = cleanText(b?.driverName, 28);
      const phone = cleanText(b?.driverPhone, 18);
      const source = cleanText(b?.telemetrySource, 16);
      if (source === 'none') {
        return `${name} (${origin}) | ${driver} ${phone} | No live GPS`;
      }
      const sts = cleanText(b?.rawStatus, 14) || cleanText(b?.status, 12);
      const loc = cleanText(b?.liveLocationText, 50);
      const spd = typeof b?.speedKmh === 'number' ? `${b.speedKmh}km/h` : '0km/h';
      const dist = typeof b?.distanceCampusKm === 'number' ? `${b.distanceCampusKm.toFixed(1)}km` : '';
      const eta = typeof b?.etaCampusMin === 'number' ? `ETA ${b.etaCampusMin}m` : '';
      const distUser = typeof b?.distanceToUserKm === 'number' ? `you:${b.distanceToUserKm.toFixed(1)}km` : '';
      return `${name} (${origin}) | ${sts} ${spd} | ${loc || 'N/A'} | ${[dist, eta, distUser].filter(Boolean).join(' ')} | ${driver} ${phone}`;
    })
    .join('\n');

  const noticeLines = notices
    .slice(0, 5)
    .map((n) => {
      const tag = n.isUserReport || n.category === 'Sighting' ? 'User Report' : n.category;
      return `[${tag}] ${n.title}: ${cleanText(n.content, 120)}`;
    })
    .join('\n');

  // Keep only last 4 short messages for minimal latency
  const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-4) : [];
  const historyLines = rawHistory
    .filter((h: Record<string, unknown>) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
    .map((h: Record<string, unknown>) => `${h.role === 'user' ? 'S' : 'A'}: ${cleanText(h.text, 280)}`)
    .join('\n');

  const systemInstruction = `You are BUFT Ask AI for BGMEA University of Fashion & Technology (${BUFT_CAMPUS.address}, ${BUFT_CAMPUS.lat}, ${BUFT_CAMPUS.lng}).
Reply in the student's language (Bangla for Bangla/Banglish, English for English). Be super concise using short bullet lines (no markdown tables).
Rules:
1. NEVER invent live GPS, speeds, ETAs, schedules, rooms, or teachers.
2. If a bus has "No live GPS", say live GPS is unavailable right now and give its route, driver, phone, and ${BUFT_TRACKING_PORTAL_URL}.
3. Label Black Board sighting posts as "User Report (Unverified)".
4. For roll numbers: only answer if listed in SAMPLE ROUTINES below; otherwise reply "এই রোলের রুটিন এখনো ডাটাবেজে যুক্ত করা হয়নি / Routine for this roll is not added yet".

FLEET (26 vehicles):
${fleetLines || 'Loaded.'}

ROUTES:
${buildRouteSummary()}

BLACK BOARD:
${noticeLines || 'None.'}

SAMPLE ROUTINES:
${buildRoutineSummary()}`;

  const promptInput = historyLines
    ? `${historyLines}\nS: ${message}`
    : message;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: promptInput,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: 'minimal',
      },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({
        error: 'The AI Assistant returned an empty response. Please try again.',
      });
      return;
    }

    const updatedUsed = usedSoFar + 1;
    dailyChatCounts.set(clientKey, updatedUsed);

    res.json({
      reply,
      used: updatedUsed,
      limit: DAILY_MESSAGE_LIMIT,
      remaining: Math.max(0, DAILY_MESSAGE_LIMIT - updatedUsed),
    });
  } catch (err: unknown) {
    const errObj = err as { status?: number; message?: string };
    const status = typeof errObj?.status === 'number' ? errObj.status : 500;
    const msg = errObj?.message || 'Failed to contact Gemini API.';
    console.error('Gemini API error:', status, msg);

    if (status === 400 || status === 403) {
      res.status(status).json({
        error:
          'Unable to authorize Gemini API right now. Please verify your API key in Settings > Secrets.',
      });
      return;
    }
    if (status === 429) {
      res.status(429).json({
        error: 'Gemini API rate limit reached momentarily. Please wait a few seconds and retry.',
      });
      return;
    }
    res.status(502).json({
      error: `AI service error: ${msg.slice(0, 180)}`,
    });
  }
});

// ---- Persistent Visitors Counter ----
function loadVisitorCount(): number {
  try {
    if (fs.existsSync(VISITORS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VISITORS_FILE, 'utf-8'));
      if (typeof parsed?.count === 'number' && Number.isFinite(parsed.count) && parsed.count >= 0) {
        return Math.floor(parsed.count);
      }
    }
  } catch (err) {
    console.warn('Could not read visitors.json:', err);
  }
  return 0;
}

let visitorCount = loadVisitorCount();

function persistVisitorCount(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(VISITORS_FILE, JSON.stringify({ count: visitorCount }, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist visitors.json:', err);
  }
}

app.get('/api/visitors', (_req, res) => {
  res.json({ count: visitorCount });
});

app.post('/api/visitors', (_req, res) => {
  visitorCount += 1;
  persistVisitorCount();
  res.json({ count: visitorCount });
});

// ---- Vite Middleware (dev) or Static Dist (prod) ----
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // Vite 8 injects /@vite/client and unconditionally attempts a WebSocket
    // connection even when hmr/ws are false in middlewareMode. Strip only the
    // auto-connect call while preserving updateStyle/removeStyle/createHotContext.
    app.use((req, res, next) => {
      if (req.path !== '/@vite/client') return next();
      delete req.headers['if-none-match'];
      const chunks: Buffer[] = [];
      const origWrite = res.write.bind(res);
      const origEnd = res.end.bind(res);
      res.write = ((chunk: unknown) => {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        return true;
      }) as typeof res.write;
      res.end = ((chunk?: unknown) => {
        if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const original = Buffer.concat(chunks).toString('utf8');
        const patched = original
          .replace(
            /transport\.connect\(createHMRHandler\(handleMessage\)\);/g,
            '/* HMR WebSocket disabled in Express middleware mode */'
          )
          .replace(/await\s+wsTransport\.disconnect\(\);/g, '/* no-op */')
          .replace(/wsTransport\.send\(data\);/g, '/* no-op */')
          .replace(/throw new SendBeforeConnectError\([^)]*\)/g, 'return');
        res.write = origWrite;
        res.end = origEnd;
        res.removeHeader('etag');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Length', Buffer.byteLength(patched, 'utf8'));
        return origEnd(patched);
      }) as typeof res.end;
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BUFT Bus Tracker server listening on http://localhost:${PORT}`);
    // Pre-warm real BongoIoT telemetry cache in background (non-blocking)
    getBongoIotLiveSnapshot(false).catch(() => undefined);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
