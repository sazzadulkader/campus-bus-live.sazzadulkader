import {
  BUS_LIST,
  getBusDisplayMeta,
  type BusConfig,
  type BusStatus,
} from '../src/config/busConfig.ts';

export interface BusLocationRecord {
  id: string;
  busId: number;
  name: string;
  trackerId: string;
  url: string;
  trackingUrl: string;
  routeCode: string;
  routeName: string;
  routeColor: string;
  schedule: string;
  configuredActive: boolean;
  vehicleNo: string;
  imeiNo: string;
  status: string;
  availability: BusStatus;
  ignition: boolean | null;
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
  parseStatus: 'live' | 'fallback';
  fetchedAt: number;
  error: string | null;
}

export interface BusLocationsPayload {
  buses: BusLocationRecord[];
  counts: {
    total: number;
    active: number;
    inactive: number;
    unknown: number;
    withCoordinates: number;
  };
  fetchedAt: number;
  cached: boolean;
  cacheTtlSeconds: number;
}

interface QuickviewSessionMeta {
  linkId: string;
  imeiNo: string;
  vehicleType: string;
  inactiveTolerance: string;
  flag: string;
  userId: string;
  projectId: string;
  userDateFormat: string;
  fallbackVehicleNo: string;
  fallbackLat: number | null;
  fallbackLng: number | null;
  cookie: string;
  fetchedAt: number;
}

const ALLOWED_BONGO_HOST = 'app.bongoiot.com';
const BONGO_STATUS_ENDPOINT =
  'https://app.bongoiot.com/GenerateJSON?method=getVehicleStatus';

const SESSION_TTL_MS = 15 * 60 * 1000;
const SNAPSHOT_TTL_MS = 12 * 1000; // 12s cache (within 10-15s target)
const QUICKVIEW_TIMEOUT_MS = 5500;
const STATUS_TIMEOUT_MS = 5500;
const MAX_CONCURRENCY = 8;

const ACTIVE_STATUS_TOKENS = new Set([
  'running',
  'moving',
  'active',
  'online',
  'driving',
]);

const INACTIVE_STATUS_TOKENS = new Set([
  'inactive',
  'offline',
  'stopped',
  'stop',
  'parked',
  'parking',
  'idle',
  'unavailable',
  'no data',
  'ignition off',
]);

const sessionCache: Record<string, QuickviewSessionMeta> = {};
const telemetryCache: Record<string, BusLocationRecord> = {};
let lastFullFetchAt = 0;
let inflightFullFetch: Promise<BusLocationsPayload> | null = null;

function isAllowedBongoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.hostname === ALLOWED_BONGO_HOST;
  } catch {
    return false;
  }
}

function isValidCoordinatePair(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return false;
  }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return false;
  }
  if (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001) {
    return false;
  }
  // Ignore Bongo IoT's hardcoded default placeholder (21.0000, 78.0000 in India)
  if (Math.abs(lat - 21.0) < 0.0005 && Math.abs(lng - 78.0) < 0.0005) {
    return false;
  }
  return true;
}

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
  const getSetCookie = (headers as unknown as { getSetCookie?: () => string[] })
    .getSetCookie;
  const rawCookies =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(headers)
      : headers.get('set-cookie')
      ? [headers.get('set-cookie') as string]
      : [];

  return rawCookies
    .map((c) => c.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

function classifyIgnition(row: Record<string, unknown>): boolean | null {
  const raw =
    row.ignition ?? row.ign ?? row.ignition_status ?? row.ignitionStatus ?? row.ac;
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'number') {
    return raw > 0;
  }
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'on' || normalized === '1' || normalized === 'true' || normalized === 'yes') {
    return true;
  }
  if (normalized === 'off' || normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false;
  }
  return null;
}

function classifyAvailability(
  rawStatus: string,
  speed: number,
  ignition: boolean | null,
  hasValidCoords: boolean
): BusStatus {
  const normalized = rawStatus.trim().toLowerCase();
  if (ACTIVE_STATUS_TOKENS.has(normalized)) {
    return 'active';
  }
  if (INACTIVE_STATUS_TOKENS.has(normalized)) {
    return 'inactive';
  }
  if (hasValidCoords && speed > 0.5) {
    return 'active';
  }
  if (ignition === true) {
    return 'active';
  }
  if (ignition === false && hasValidCoords) {
    return 'inactive';
  }
  return 'unknown';
}

function buildFallbackRecord(
  bus: BusConfig,
  error: string | null = null,
  fallbackLat: number | null = null,
  fallbackLng: number | null = null
): BusLocationRecord {
  const displayMeta = getBusDisplayMeta(bus);
  const validCoords =
    fallbackLat !== null &&
    fallbackLng !== null &&
    isValidCoordinatePair(fallbackLat, fallbackLng);

  return {
    id: String(bus.id),
    busId: bus.id,
    name: bus.name,
    trackerId: bus.trackerId,
    url: bus.url,
    trackingUrl: bus.url,
    routeCode: displayMeta.routeCode,
    routeName: `Tracker ${bus.trackerId}`,
    routeColor: displayMeta.routeColor,
    schedule: displayMeta.schedule,
    configuredActive: bus.initialStatus === 'active',
    vehicleNo: bus.name,
    imeiNo: '',
    status: 'Unknown',
    availability: bus.initialStatus ?? 'unknown',
    ignition: null,
    since: '',
    speed: 0,
    speedUnit: 'km/h',
    latitude: validCoords ? fallbackLat : null,
    longitude: validCoords ? fallbackLng : null,
    angle: 0,
    location: 'Open See for live Bongo IoT view',
    lastUpdated: '',
    driverName: '--',
    driverMobile: '--',
    parseStatus: validCoords ? 'live' : 'fallback',
    fetchedAt: Date.now(),
    error,
  };
}

function computeCounts(buses: BusLocationRecord[]): BusLocationsPayload['counts'] {
  let active = 0;
  let inactive = 0;
  let unknown = 0;
  let withCoordinates = 0;

  for (const b of buses) {
    if (b.availability === 'active') {
      active++;
    } else if (b.availability === 'inactive') {
      inactive++;
    } else {
      unknown++;
    }
    if (b.latitude !== null && b.longitude !== null) {
      withCoordinates++;
    }
  }

  return {
    total: buses.length,
    active,
    inactive,
    unknown,
    withCoordinates,
  };
}

async function ensureSessionMeta(
  bus: BusConfig,
  force = false
): Promise<QuickviewSessionMeta> {
  const cacheKey = String(bus.id);
  const cached = sessionCache[cacheKey];
  if (!force && cached && Date.now() - cached.fetchedAt < SESSION_TTL_MS) {
    return cached;
  }

  if (!isAllowedBongoUrl(bus.url)) {
    throw new Error('Blocked non-allowlisted tracker URL');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), QUICKVIEW_TIMEOUT_MS);
  try {
    const res = await fetch(bus.url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; CampusBusLiveTracker/1.0; +https://app.bongoiot.com)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) {
      throw new Error(`Quickview HTTP ${res.status}`);
    }
    const html = await res.text();
    const cookie = extractCookies(res.headers);

    const rawVehicleNo = extractJsVar(html, 'sVehicleNo');
    const cleanedVehicleNo =
      rawVehicleNo && rawVehicleNo !== 'Vehicle No.' ? rawVehicleNo : '';

    const rawLat = Number(extractJsVar(html, 'sLat'));
    const rawLng = Number(extractJsVar(html, 'sLng'));
    const hasRealHtmlCoords = isValidCoordinatePair(rawLat, rawLng);

    const meta: QuickviewSessionMeta = {
      linkId: extractJsVar(html, 'sLinkId') || bus.trackerId,
      imeiNo: extractJsVar(html, 'sImeiNo').trim(),
      vehicleType: extractJsVar(html, 'VehicleType') || 'Bus',
      inactiveTolerance: extractJsVar(html, 'lInActiveTolrance') || '0',
      flag: extractJsVar(html, 'Flag'),
      userId: extractJsVar(html, 'userId'),
      projectId: extractJsVar(html, 'projectId'),
      userDateFormat: extractJsVar(html, 'sUserDateFormat') || 'dd-MM-yyyy hh:mm:ss a',
      fallbackVehicleNo: cleanedVehicleNo,
      fallbackLat: hasRealHtmlCoords ? rawLat : null,
      fallbackLng: hasRealHtmlCoords ? rawLng : null,
      cookie,
      fetchedAt: Date.now(),
    };

    sessionCache[cacheKey] = meta;
    return meta;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchSingleBusLocation(
  bus: BusConfig,
  retryOnSession = true
): Promise<BusLocationRecord> {
  const cacheKey = String(bus.id);
  try {
    const meta = await ensureSessionMeta(bus, false);

    // Build exact parameter payload used by Bongo IoT quickview.jsp
    const params = [
      `javaclassmethodname=getVehicleStatus`,
      `javaclassname=com.uffizio.tools.projectmanager.GenerateJSONAjax`,
      `link_id=${encodeURIComponent(meta.linkId)}`,
      `userDateTimeFormat=${encodeURIComponent(meta.userDateFormat)}`,
      `timezone=-360`,
      `vehicleType=${encodeURIComponent(meta.vehicleType)}`,
      `sImeiNo=${encodeURIComponent(meta.imeiNo)}`,
      `lInActiveTolrance=${encodeURIComponent(meta.inactiveTolerance)}`,
      `Flag=${encodeURIComponent(meta.flag)}`,
      `user_id=${encodeURIComponent(meta.userId)}`,
      `project_id=${encodeURIComponent(meta.projectId)}`,
    ].join('&');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS);
    let rawText = '';
    try {
      const res = await fetch(BONGO_STATUS_ENDPOINT, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: bus.url,
          Origin: 'https://app.bongoiot.com',
          ...(meta.cookie ? { Cookie: meta.cookie } : {}),
          'User-Agent': 'Mozilla/5.0 (compatible; CampusBusLiveTracker/1.0)',
        },
        body: params,
      });

      if (res.status === 401 && retryOnSession) {
        delete sessionCache[cacheKey];
        return fetchSingleBusLocation(bus, false);
      }

      if (!res.ok) {
        throw new Error(`Status endpoint HTTP ${res.status}`);
      }

      rawText = await res.text();
    } finally {
      clearTimeout(timeout);
    }

    const trimmed = rawText.trim();
    if (!trimmed) {
      // Bongo IoT quickview returns empty payload without an active browser/push session
      const fallback = buildFallbackRecord(
        bus,
        null,
        meta.fallbackLat,
        meta.fallbackLng
      );
      telemetryCache[cacheKey] = fallback;
      return fallback;
    }

    const parsed = parseBongoLooseJson(trimmed) as {
      root?: Array<Array<Record<string, unknown>>>;
    };

    const row = parsed?.root?.[0]?.[0];
    if (!row || row.error === 'errors' || row.error === 'nodata') {
      const fallback = buildFallbackRecord(
        bus,
        row?.error ? String(row.error) : null,
        meta.fallbackLat,
        meta.fallbackLng
      );
      telemetryCache[cacheKey] = fallback;
      return fallback;
    }

    const latNum = Number(row.latitude ?? row.lat);
    const lngNum = Number(row.longitude ?? row.lng ?? row.lon);
    const validLatLng = isValidCoordinatePair(latNum, lngNum);

    const driverObj = (row.driver_json || {}) as Record<string, unknown>;
    const speedNum = Number(row.speed);
    const safeSpeed = Number.isFinite(speedNum) ? speedNum : 0;
    const angleNum = Number(row.angle ?? row.heading ?? 0);
    const ignition = classifyIgnition(row);
    const rawStatus = String(row.sts ?? row.status ?? (row.error ? 'Unavailable' : 'Unknown'));
    const availability = classifyAvailability(rawStatus, safeSpeed, ignition, validLatLng);

    const displayMeta = getBusDisplayMeta(bus);
    const vehicleNoRaw = String(
      row.vehicle_no || row.vehicle_name || meta.fallbackVehicleNo || bus.name
    );

    const result: BusLocationRecord = {
      id: cacheKey,
      busId: bus.id,
      name: bus.name,
      trackerId: bus.trackerId,
      url: bus.url,
      trackingUrl: bus.url,
      routeCode: displayMeta.routeCode,
      routeName: vehicleNoRaw || `Tracker ${bus.trackerId}`,
      routeColor: displayMeta.routeColor,
      schedule: displayMeta.schedule,
      configuredActive: availability === 'active',
      vehicleNo: vehicleNoRaw,
      imeiNo: String(row.imeino || meta.imeiNo || ''),
      status: rawStatus,
      availability,
      ignition,
      since: String(row.since || ''),
      speed: safeSpeed,
      speedUnit: String(row.speed_unit || 'km/h'),
      latitude: validLatLng ? latNum : meta.fallbackLat,
      longitude: validLatLng ? lngNum : meta.fallbackLng,
      angle: Number.isFinite(angleNum) ? angleNum : 0,
      location: String(row.location || 'Location unavailable'),
      lastUpdated: String(row.data_inserted_time || row.last_updated || ''),
      driverName: String(driverObj.name || '--'),
      driverMobile: String(driverObj.mobile_no || '--'),
      parseStatus: validLatLng ? 'live' : 'fallback',
      fetchedAt: Date.now(),
      error: row.error ? String(row.error) : null,
    };

    telemetryCache[cacheKey] = result;
    return result;
  } catch (err) {
    const existing = telemetryCache[cacheKey];
    const msg = err instanceof Error ? err.message : 'Feed unavailable';
    if (existing && existing.parseStatus === 'live' && Date.now() - existing.fetchedAt < 60_000) {
      return { ...existing, error: msg };
    }
    const fallback = buildFallbackRecord(bus, msg);
    telemetryCache[cacheKey] = fallback;
    return fallback;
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

  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    runWorker()
  );
  await Promise.all(workers);
  return results;
}

export async function getAllBusLocations(
  forceRefresh = false
): Promise<BusLocationsPayload> {
  const now = Date.now();
  if (
    !forceRefresh &&
    lastFullFetchAt > 0 &&
    now - lastFullFetchAt < SNAPSHOT_TTL_MS &&
    Object.keys(telemetryCache).length === BUS_LIST.length
  ) {
    const cachedList = BUS_LIST.map(
      (b) => telemetryCache[String(b.id)] ?? buildFallbackRecord(b)
    );
    return {
      buses: cachedList,
      counts: computeCounts(cachedList),
      fetchedAt: lastFullFetchAt,
      cached: true,
      cacheTtlSeconds: Math.round(SNAPSHOT_TTL_MS / 1000),
    };
  }

  // Deduplicate concurrent full-fleet refreshes so parallel tabs don't spam Bongo IoT
  if (inflightFullFetch && !forceRefresh) {
    return inflightFullFetch;
  }

  const promise = (async () => {
    try {
      const buses = await mapWithConcurrency(BUS_LIST, MAX_CONCURRENCY, (bus) =>
        fetchSingleBusLocation(bus)
      );
      lastFullFetchAt = Date.now();
      return {
        buses,
        counts: computeCounts(buses),
        fetchedAt: lastFullFetchAt,
        cached: false,
        cacheTtlSeconds: Math.round(SNAPSHOT_TTL_MS / 1000),
      };
    } finally {
      inflightFullFetch = null;
    }
  })();

  inflightFullFetch = promise;
  return promise;
}

export async function getBusLocationById(
  busId: string,
  forceRefresh = false
): Promise<BusLocationRecord | null> {
  const target = BUS_LIST.find((b) => String(b.id) === busId);
  if (!target) {
    return null;
  }
  const cached = telemetryCache[String(target.id)];
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SNAPSHOT_TTL_MS) {
    return cached;
  }
  return fetchSingleBusLocation(target);
}
