import { BONGOIOT_FEEDS, type BongoIotFeedSpec } from '../data/bongoiotFeeds.ts';
import type { BusStatus, BusSyncDiagnostic, LiveTelemetryPayload } from '../types/app.ts';

interface CachedSession {
  cookies: string;
  sLinkId: string;
  sImeiNo: string;
  sVehicleName: string;
  userId: string;
  projectId: string;
  vehicleType: string;
  createdAtMs: number;
}

const SESSION_TTL_MS = 25 * 60 * 1000;
const SNAPSHOT_TTL_MS = 8 * 1000;
const CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 6500;
const USER_AGENT = 'Mozilla/5.0';

const sessionCache = new Map<string, CachedSession>();
let lastSnapshot: LiveTelemetryPayload[] = [];
let lastDiagnostics: BusSyncDiagnostic[] = [];
let lastSnapshotAtMs = 0;
let inFlightRefresh: Promise<{ vehicles: LiveTelemetryPayload[]; diagnostics: BusSyncDiagnostic[] }> | null = null;

function mapBongoStatus(sts: string, speedKmh: number): BusStatus {
  const s = sts.trim().toLowerCase();
  if (s === 'running' || speedKmh > 1) return 'Active';
  if (s === 'stopped' || s === 'idle') return 'Inactive';
  return 'Unknown'; // InActive / offline / empty
}

function pickField(raw: string, key: string): string {
  const re = new RegExp(`\\b${key}\\s*:\\s*'([^']*)'`);
  return raw.match(re)?.[1]?.trim() || '';
}

function parseStatusPayload(
  spec: BongoIotFeedSpec,
  session: CachedSession,
  raw: string
): LiveTelemetryPayload | null {
  if (!raw || raw.includes('APIResponse@') || !raw.includes('latitude')) {
    return null;
  }

  const lat = Number(pickField(raw, 'latitude'));
  const lng = Number(pickField(raw, 'longitude'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < 20 || lat > 27 || lng < 87 || lng > 93) return null;

  const sts = pickField(raw, 'sts') || 'Unknown';
  const speedRaw = Number(pickField(raw, 'speed'));
  const speedKmh = Number.isFinite(speedRaw) && speedRaw >= 0 ? Math.round(speedRaw) : 0;
  const angleRaw = Number(pickField(raw, 'angle'));
  const angle = Number.isFinite(angleRaw) ? ((angleRaw % 360) + 360) % 360 : null;
  const timeMsRaw = Number(pickField(raw, 'data_inserted_time_mili'));
  const dataInsertedTimeMs =
    Number.isFinite(timeMsRaw) && timeMsRaw > 1_600_000_000_000 ? timeMsRaw : 0;
  const dataInsertedTime = pickField(raw, 'data_inserted_time');
  const location = pickField(raw, 'location');
  const since = pickField(raw, 'since');
  const vehicleName = pickField(raw, 'vehicle_name') || session.sVehicleName || spec.plateHint;

  const driverNameRaw = raw.match(/"name"\s*:\s*'([^']*)'/)?.[1]?.trim() || '';
  const driverPhoneRaw = raw.match(/"mobile_no"\s*:\s*'([^']*)'/)?.[1]?.trim() || '';
  const cleanedDriverName =
    driverNameRaw && driverNameRaw !== '--'
      ? driverNameRaw.replace(/^Tracking\s+/i, '').trim()
      : undefined;
  const cleanedPhone =
    driverPhoneRaw && driverPhoneRaw !== '--' && driverPhoneRaw !== '0' && driverPhoneRaw.length >= 7
      ? driverPhoneRaw
      : undefined;

  const updatedAtIso = dataInsertedTimeMs > 0 ? new Date(dataInsertedTimeMs).toISOString() : new Date().toISOString();

  return {
    id: spec.fleetId,
    fleetId: spec.fleetId,
    linkId: spec.linkId,
    vehicleName,
    sts,
    status: mapBongoStatus(sts, speedKmh),
    lat,
    lng,
    angle,
    speed: speedKmh,
    speedKmh,
    location,
    since,
    driverName: cleanedDriverName,
    driverPhone: cleanedPhone,
    updatedAt: updatedAtIso,
    dataInsertedTime,
    dataInsertedTimeMs,
    fetchedAtMs: Date.now(),
    sourceUrl: spec.url,
  };
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function bootstrapSession(spec: BongoIotFeedSpec): Promise<CachedSession | null> {
  const res = await fetchWithTimeout(spec.url, {
    method: 'GET',
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return null;

  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];
  const cookies = setCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  if (!cookies) return null;

  const html = await res.text();
  const sLinkId = html.match(/var sLinkId = "([^"]+)"/)?.[1] || spec.linkId;
  const sImeiNo = html.match(/var sImeiNo = "([^"]+)"/)?.[1] || '';
  const sVehicleName = html.match(/var sVehicleName = "([^"]+)"/)?.[1] || spec.plateHint;
  const userId = html.match(/var userId = "([^"]+)"/)?.[1] || '';
  const projectId = html.match(/var projectId = "([^"]+)"/)?.[1] || '';
  if (!sImeiNo || !userId || !projectId) return null;

  const session: CachedSession = {
    cookies,
    sLinkId,
    sImeiNo,
    sVehicleName,
    userId,
    projectId,
    vehicleType: spec.vehicleType,
    createdAtMs: Date.now(),
  };
  sessionCache.set(spec.fleetId, session);
  return session;
}

async function queryStatus(
  spec: BongoIotFeedSpec,
  session: CachedSession
): Promise<LiveTelemetryPayload | null> {
  const params = new URLSearchParams({
    javaclassmethodname: 'getVehicleStatus',
    javaclassname: 'com.uffizio.tools.projectmanager.GenerateJSONAjax',
    link_id: session.sLinkId,
    userDateTimeFormat: 'dd-MM-yyyy hh:mm:ss a',
    timezone: '-360',
    vehicleType: session.vehicleType,
    sImeiNo: session.sImeiNo,
    lInActiveTolrance: '0',
    Flag: '',
    user_id: session.userId,
    project_id: session.projectId,
  });

  const res = await fetchWithTimeout(
    'https://app.bongoiot.com/GenerateJSON?method=getVehicleStatus',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT,
        Cookie: session.cookies,
        Referer: spec.url,
      },
      body: params.toString(),
    }
  );
  if (!res.ok) return null;
  const raw = await res.text();
  return parseStatusPayload(spec, session, raw);
}

async function fetchOneVehicleWithDiag(
  spec: BongoIotFeedSpec
): Promise<{ vehicle: LiveTelemetryPayload | null; diagnostic: BusSyncDiagnostic }> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    const cached = sessionCache.get(spec.fleetId);
    const session =
      cached && Date.now() - cached.createdAtMs < SESSION_TTL_MS
        ? cached
        : await bootstrapSession(spec);
    if (!session) {
      return {
        vehicle: null,
        diagnostic: {
          fleetId: spec.fleetId,
          linkId: spec.linkId,
          state: 'CORS/Frame Blocked',
          reason: 'Could not initialize BongoIoT session (cookies or quickview HTML blocked).',
          latencyMs: Date.now() - started,
          checkedAt,
        },
      };
    }

    const firstTry = await queryStatus(spec, session);
    if (firstTry) {
      return {
        vehicle: firstTry,
        diagnostic: {
          fleetId: spec.fleetId,
          linkId: spec.linkId,
          state: 'Synced',
          reason: `${firstTry.sts}${firstTry.speedKmh ? ` · ${firstTry.speedKmh} km/h` : ''} (${firstTry.dataInsertedTime || 'live'})`,
          latencyMs: Date.now() - started,
          checkedAt,
          httpStatus: 200,
        },
      };
    }

    // Session may have expired on BongoIoT — refresh once transparently
    sessionCache.delete(spec.fleetId);
    const refreshed = await bootstrapSession(spec);
    if (!refreshed) {
      return {
        vehicle: null,
        diagnostic: {
          fleetId: spec.fleetId,
          linkId: spec.linkId,
          state: 'CORS/Frame Blocked',
          reason: 'Session expired and re-bootstrap returned no cookies/token.',
          latencyMs: Date.now() - started,
          checkedAt,
        },
      };
    }
    const secondTry = await queryStatus(spec, refreshed);
    if (secondTry) {
      return {
        vehicle: secondTry,
        diagnostic: {
          fleetId: spec.fleetId,
          linkId: spec.linkId,
          state: 'Synced',
          reason: `${secondTry.sts}${secondTry.speedKmh ? ` · ${secondTry.speedKmh} km/h` : ''} (session refreshed)`,
          latencyMs: Date.now() - started,
          checkedAt,
          httpStatus: 200,
        },
      };
    }

    return {
      vehicle: null,
      diagnostic: {
        fleetId: spec.fleetId,
        linkId: spec.linkId,
        state: 'CORS/Frame Blocked',
        reason: 'Upstream returned no parsable GPS coordinates for this device.',
        latencyMs: Date.now() - started,
        checkedAt,
      },
    };
  } catch (err: unknown) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || /abort|timeout/i.test(err.message));
    return {
      vehicle: null,
      diagnostic: {
        fleetId: spec.fleetId,
        linkId: spec.linkId,
        state: isAbort ? 'Timeout' : 'CORS/Frame Blocked',
        reason: isAbort
          ? `Request timed out after ${REQUEST_TIMEOUT_MS}ms.`
          : err instanceof Error
          ? err.message.slice(0, 110)
          : 'Network failure fetching BongoIoT status.',
        latencyMs: Date.now() - started,
        checkedAt,
      },
    };
  }
}

async function refreshAllFeeds(): Promise<{
  vehicles: LiveTelemetryPayload[];
  diagnostics: BusSyncDiagnostic[];
}> {
  const results: LiveTelemetryPayload[] = [];
  const diagnostics: BusSyncDiagnostic[] = [];
  for (let i = 0; i < BONGOIOT_FEEDS.length; i += CONCURRENCY) {
    const chunk = BONGOIOT_FEEDS.slice(i, i + CONCURRENCY);
    const batch = await Promise.all(chunk.map(fetchOneVehicleWithDiag));
    for (const item of batch) {
      if (item.vehicle) results.push(item.vehicle);
      diagnostics.push(item.diagnostic);
    }
  }
  if (results.length > 0) {
    lastSnapshot = results;
    lastSnapshotAtMs = Date.now();
  }
  lastDiagnostics = diagnostics;
  return { vehicles: lastSnapshot, diagnostics: lastDiagnostics };
}

export async function getBongoIotLiveSnapshot(forceRefresh = false): Promise<{
  vehicles: LiveTelemetryPayload[];
  diagnostics: BusSyncDiagnostic[];
  totalConfigured: number;
  syncedAt: string | null;
  fromCache: boolean;
}> {
  const now = Date.now();
  const isFresh = lastSnapshot.length > 0 && now - lastSnapshotAtMs < SNAPSHOT_TTL_MS;

  if (!forceRefresh && isFresh) {
    return {
      vehicles: lastSnapshot,
      diagnostics: lastDiagnostics,
      totalConfigured: BONGOIOT_FEEDS.length,
      syncedAt: lastSnapshotAtMs > 0 ? new Date(lastSnapshotAtMs).toISOString() : null,
      fromCache: true,
    };
  }

  if (!inFlightRefresh) {
    inFlightRefresh = refreshAllFeeds().finally(() => {
      inFlightRefresh = null;
    });
  }

  const out = await inFlightRefresh;
  return {
    vehicles: out.vehicles,
    diagnostics: out.diagnostics,
    totalConfigured: BONGOIOT_FEEDS.length,
    syncedAt: lastSnapshotAtMs > 0 ? new Date(lastSnapshotAtMs).toISOString() : null,
    fromCache: false,
  };
}

export function isAllowedBongoIotQuickviewUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname.toLowerCase() !== 'app.bongoiot.com') return false;
    if (parsed.pathname !== '/jsp/quickview.jsp') return false;
    const param = parsed.searchParams.get('param');
    return Boolean(param && /^[A-Za-z0-9+/=_-]{8,256}$/.test(param));
  } catch {
    return false;
  }
}

export async function fetchSingleBongoIotLinkWithDiag(
  fleetId: string,
  rawUrl: string
): Promise<{ vehicle: LiveTelemetryPayload | null; diagnostic: BusSyncDiagnostic }> {
  if (!isAllowedBongoIotQuickviewUrl(rawUrl)) {
    return {
      vehicle: null,
      diagnostic: {
        fleetId,
        state: 'CORS/Frame Blocked',
        reason: 'URL is not an allowlisted HTTPS app.bongoiot.com/jsp/quickview.jsp link.',
        checkedAt: new Date().toISOString(),
      },
    };
  }
  const known = BONGOIOT_FEEDS.find((f) => f.fleetId === fleetId || f.url === rawUrl);
  let decodedLinkId = known?.linkId || '';
  let decodedType: 'Bus' | 'Default' = known?.vehicleType || 'Bus';
  if (!known) {
    try {
      const param = new URL(rawUrl).searchParams.get('param') || '';
      const decoded = Buffer.from(param, 'base64').toString('utf8');
      const parts = decoded.split('&');
      if (/^\d{4,12}$/.test(parts[0] || '')) decodedLinkId = parts[0];
      if (parts[1] === 'Bus' || parts[1] === 'Default') decodedType = parts[1];
    } catch {
      // ignore decode error
    }
  }
  const spec: BongoIotFeedSpec = known
    ? { ...known, fleetId: fleetId || known.fleetId, url: rawUrl }
    : {
        fleetId,
        linkId: decodedLinkId || 'custom',
        vehicleType: decodedType,
        plateHint: fleetId,
        url: rawUrl,
      };
  return fetchOneVehicleWithDiag(spec);
}

export async function fetchSingleBongoIotLink(
  fleetId: string,
  rawUrl: string
): Promise<LiveTelemetryPayload | null> {
  const { vehicle } = await fetchSingleBongoIotLinkWithDiag(fleetId, rawUrl);
  return vehicle;
}

