import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { BUS_LIST, getBusDisplayMeta, type BusConfig } from './src/config/busConfig.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

interface QuickviewSessionMeta {
  linkId: string;
  imeiNo: string;
  vehicleType: string;
  inactiveTolerance: string;
  flag: string;
  userId: string;
  projectId: string;
  fallbackVehicleNo: string;
  cookie: string;
  fetchedAt: number;
}

export interface LiveBusTelemetry {
  id: string;
  name: string;
  routeCode: string;
  routeName: string;
  routeColor: string;
  trackingUrl: string;
  schedule: string;
  configuredActive: boolean;
  vehicleNo: string;
  imeiNo: string;
  status: string;
  since: string;
  speed: number;
  speedUnit: string;
  latitude: number | null;
  longitude: number | null;
  angle: number;
  location: string;
  lastUpdated: string;
  driverName: string;
  driverMobile: string;
  fetchedAt: number;
  error: string | null;
}

const sessionCache: Record<string, QuickviewSessionMeta> = {};
const telemetryCache: Record<string, LiveBusTelemetry> = {};
let lastFullFetchAt = 0;

const SESSION_TTL_MS = 20 * 60 * 1000;
const SNAPSHOT_TTL_MS = 8 * 1000;

/**
 * Safely converts Bongo IoT's loose JS-object response (unquoted keys,
 * single-quoted strings) into strict JSON without using eval() or vm.
 */
function parseBongoLooseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Empty response from Bongo IoT');
  }

  let out = '';
  let i = 0;
  const len = trimmed.length;

  const isIdentStart = (ch: string) => /[a-zA-Z_$]/.test(ch);
  const isIdentChar = (ch: string) => /[a-zA-Z0-9_$]/.test(ch);

  while (i < len) {
    const ch = trimmed[i];

    // Double-quoted string: copy verbatim
    if (ch === '"') {
      out += '"';
      i++;
      while (i < len) {
        const c = trimmed[i];
        if (c === '\\' && i + 1 < len) {
          out += c + trimmed[i + 1];
          i += 2;
          continue;
        }
        if (c === '"') {
          out += '"';
          i++;
          break;
        }
        if (c === '\n') {
          out += '\\n';
        } else if (c === '\r') {
          out += '\\r';
        } else if (c === '\t') {
          out += '\\t';
        } else {
          out += c;
        }
        i++;
      }
      continue;
    }

    // Single-quoted string: convert to valid JSON double-quoted string
    if (ch === "'") {
      out += '"';
      i++;
      while (i < len) {
        const c = trimmed[i];
        if (c === '\\' && i + 1 < len) {
          const next = trimmed[i + 1];
          if (next === "'") {
            out += "'";
          } else if (next === '"') {
            out += '\\"';
          } else {
            out += '\\' + next;
          }
          i += 2;
          continue;
        }
        if (c === "'") {
          out += '"';
          i++;
          break;
        }
        if (c === '"') {
          out += '\\"';
        } else if (c === '\n') {
          out += '\\n';
        } else if (c === '\r') {
          out += '\\r';
        } else if (c === '\t') {
          out += '\\t';
        } else {
          out += c;
        }
        i++;
      }
      continue;
    }

    // Potential unquoted object key or keyword (true, false, null)
    if (isIdentStart(ch)) {
      let j = i;
      while (j < len && isIdentChar(trimmed[j])) {
        j++;
      }
      const word = trimmed.slice(i, j);
      let k = j;
      while (k < len && /\s/.test(trimmed[k])) {
        k++;
      }
      if (trimmed[k] === ':') {
        out += `"${word}"`;
        i = j;
        continue;
      }
      out += word;
      i = j;
      continue;
    }

    out += ch;
    i++;
  }

  return JSON.parse(out);
}

function extractJsVar(html: string, varName: string): string {
  const regex = new RegExp(`var\\s+${varName}\\s*=\\s*["']([^"']*)["']`);
  const match = html.match(regex);
  return match ? match[1] : '';
}

function extractCookies(headers: Headers): string {
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawCookies = typeof getSetCookie === 'function'
    ? getSetCookie.call(headers)
    : headers.get('set-cookie')
    ? [headers.get('set-cookie') as string]
    : [];

  return rawCookies
    .map((c) => c.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

async function ensureSessionMeta(bus: BusConfig, force = false): Promise<QuickviewSessionMeta> {
  const cacheKey = String(bus.id);
  const cached = sessionCache[cacheKey];
  if (!force && cached && Date.now() - cached.fetchedAt < SESSION_TTL_MS) {
    return cached;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(bus.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CampusBusTracker/1.0)',
      },
    });
    if (!res.ok) {
      throw new Error(`Quickview HTTP ${res.status}`);
    }
    const html = await res.text();
    const cookie = extractCookies(res.headers);

    const meta: QuickviewSessionMeta = {
      linkId: extractJsVar(html, 'sLinkId'),
      imeiNo: extractJsVar(html, 'sImeiNo'),
      vehicleType: extractJsVar(html, 'VehicleType') || 'Bus',
      inactiveTolerance: extractJsVar(html, 'lInActiveTolrance') || '0',
      flag: extractJsVar(html, 'Flag'),
      userId: extractJsVar(html, 'userId'),
      projectId: extractJsVar(html, 'projectId'),
      fallbackVehicleNo: extractJsVar(html, 'sVehicleNo'),
      cookie,
      fetchedAt: Date.now(),
    };

    if (!meta.linkId || !meta.imeiNo) {
      throw new Error('Could not extract vehicle link/IMEI metadata from quickview page');
    }

    sessionCache[cacheKey] = meta;
    return meta;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchBusLiveStatus(bus: BusConfig, retryOnSession = true): Promise<LiveBusTelemetry> {
  try {
    const meta = await ensureSessionMeta(bus, false);
    const body = new URLSearchParams({
      javaclassmethodname: 'getVehicleStatus',
      javaclassname: 'com.uffizio.tools.projectmanager.GenerateJSONAjax',
      link_id: meta.linkId,
      userDateTimeFormat: 'dd-MM-yyyy hh:mm:ss a',
      timezone: '-360',
      vehicleType: meta.vehicleType,
      sImeiNo: meta.imeiNo.trim(),
      lInActiveTolrance: meta.inactiveTolerance,
      Flag: meta.flag,
      user_id: meta.userId,
      project_id: meta.projectId,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let rawText = '';
    try {
      const res = await fetch(
        'https://app.bongoiot.com/GenerateJSON?method=getVehicleStatus',
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(meta.cookie ? { Cookie: meta.cookie } : {}),
            'User-Agent': 'Mozilla/5.0 (compatible; CampusBusTracker/1.0)',
          },
          body: body.toString(),
        }
      );

      if (res.status === 401 && retryOnSession) {
        delete sessionCache[String(bus.id)];
        return fetchBusLiveStatus(bus, false);
      }

      if (!res.ok) {
        throw new Error(`Status endpoint HTTP ${res.status}`);
      }

      rawText = await res.text();
    } finally {
      clearTimeout(timeout);
    }

    const parsed = parseBongoLooseJson(rawText) as {
      root?: Array<Array<Record<string, unknown>>>;
    };

    const row = parsed?.root?.[0]?.[0];
    if (!row) {
      throw new Error('No vehicle telemetry returned');
    }

    const latNum = Number(row.latitude);
    const lngNum = Number(row.longitude);
    const validLatLng =
      Number.isFinite(latNum) &&
      Number.isFinite(lngNum) &&
      Math.abs(latNum) > 0.001 &&
      Math.abs(lngNum) > 0.001;

    const driverObj = (row.driver_json || {}) as Record<string, unknown>;
    const speedNum = Number(row.speed);
    const angleNum = Number(row.angle);

    const displayMeta = getBusDisplayMeta(bus);
    const cacheKey = String(bus.id);

    const result: LiveBusTelemetry = {
      id: cacheKey,
      name: bus.name,
      routeCode: displayMeta.routeCode,
      routeName: String(row.vehicle_no || row.vehicle_name || `Tracker ${bus.trackerId}`),
      routeColor: displayMeta.routeColor,
      trackingUrl: bus.url,
      schedule: displayMeta.schedule,
      configuredActive: bus.initialStatus === 'active',
      vehicleNo: String(row.vehicle_no || row.vehicle_name || meta.fallbackVehicleNo || bus.name),
      imeiNo: String(row.imeino || meta.imeiNo),
      status: String(row.sts || (row.error ? 'Unavailable' : 'Unknown')),
      since: String(row.since || ''),
      speed: Number.isFinite(speedNum) ? speedNum : 0,
      speedUnit: String(row.speed_unit || 'km/h'),
      latitude: validLatLng ? latNum : null,
      longitude: validLatLng ? lngNum : null,
      angle: Number.isFinite(angleNum) ? angleNum : 0,
      location: String(row.location || 'Location unavailable'),
      lastUpdated: String(row.data_inserted_time || ''),
      driverName: String(driverObj.name || '--'),
      driverMobile: String(driverObj.mobile_no || '--'),
      fetchedAt: Date.now(),
      error: row.error ? String(row.error) : null,
    };

    telemetryCache[cacheKey] = result;
    return result;
  } catch (err) {
    const cacheKey = String(bus.id);
    const displayMeta = getBusDisplayMeta(bus);
    const existing = telemetryCache[cacheKey];
    const msg = err instanceof Error ? err.message : 'Failed to fetch bus telemetry';
    if (existing) {
      return { ...existing, error: msg };
    }
    return {
      id: cacheKey,
      name: bus.name,
      routeCode: displayMeta.routeCode,
      routeName: `Tracker ${bus.trackerId}`,
      routeColor: displayMeta.routeColor,
      trackingUrl: bus.url,
      schedule: displayMeta.schedule,
      configuredActive: bus.initialStatus === 'active',
      vehicleNo: bus.name,
      imeiNo: '',
      status: 'Unknown',
      since: '',
      speed: 0,
      speedUnit: 'km/h',
      latitude: null,
      longitude: null,
      angle: 0,
      location: 'Feed temporarily unreachable',
      lastUpdated: '',
      driverName: '--',
      driverMobile: '--',
      fetchedAt: Date.now(),
      error: msg,
    };
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Live Bongo IoT telemetry API (single bus or full fleet)
  app.get('/api/buses/live', async (req, res) => {
    const busId = typeof req.query.busId === 'string' ? req.query.busId : '';
    const forceRefresh = req.query.refresh === '1';

    if (busId) {
      const target = BUS_LIST.find((b) => String(b.id) === busId);
      if (!target) {
        res.status(404).json({ error: 'Bus not found' });
        return;
      }
      const cached = telemetryCache[String(target.id)];
      if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SNAPSHOT_TTL_MS) {
        res.json({ bus: cached });
        return;
      }
      const bus = await fetchBusLiveStatus(target);
      res.json({ bus });
      return;
    }

    if (
      !forceRefresh &&
      lastFullFetchAt > 0 &&
      Date.now() - lastFullFetchAt < SNAPSHOT_TTL_MS &&
      Object.keys(telemetryCache).length === BUS_LIST.length
    ) {
      res.json({
        buses: BUS_LIST.map((b) => telemetryCache[String(b.id)]),
        fetchedAt: lastFullFetchAt,
      });
      return;
    }

    const buses = await mapWithConcurrency(BUS_LIST, 8, (bus) => fetchBusLiveStatus(bus));
    lastFullFetchAt = Date.now();
    res.json({ buses, fetchedAt: lastFullFetchAt });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Campus Bus Live Tracker server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
