import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import path from 'path';

export type BoardRouteSource = 'sheet' | 'admin' | 'local' | 'default';

export interface BusBoardOverride {
  busId: number;
  destination: string;
  note?: string;
  routePath?: string;
  pickupPoints?: string[];
  driverName?: string;
  driverPhone?: string;
  conductorName?: string;
  conductorPhone?: string;
  lat?: number | null;
  lng?: number | null;
  updatedAt: number;
  source: BoardRouteSource;
}

export interface BoardRoutesPayload {
  entries: BusBoardOverride[];
  status: 'synced' | 'fallback' | 'sheet_error';
  sheetConfigured: boolean;
  sheetStatus: 'none' | 'live' | 'cached' | 'error';
  sheetFetchedAt: number | null;
  sheetError: string | null;
  lastUpdatedAt: number | null;
  storageMode: 'file' | 'memory';
  cacheTtlSeconds: number;
  fetchedAt: number;
}

export interface BoardAdminStatus {
  pinConfigured: boolean;
  pinSource: 'env' | 'claimed' | 'unset';
  sheetConfigured: boolean;
  storageMode: 'file' | 'memory';
}

interface AuthRecord {
  salt: string;
  hash: string;
  claimedAt: number;
}

interface StoredBusFields {
  destination: string;
  note?: string;
  routePath?: string;
  pickupPoints?: string[];
  driverName?: string;
  driverPhone?: string;
  conductorName?: string;
  conductorPhone?: string;
  lat?: number | null;
  lng?: number | null;
  updatedAt: number;
}

interface StoredAdminBoard {
  entries: Record<string, StoredBusFields>;
  updatedAt: number | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BOARD_FILE = path.resolve(DATA_DIR, 'board-routes.json');
const AUTH_FILE = path.resolve(DATA_DIR, 'board-auth.json');

const MIN_BUS_ID = 1;
const MAX_BUS_ID = 25;
const MAX_DESTINATION_LEN = 80;
const MAX_NOTE_LEN = 120;
const SHEET_CACHE_TTL_MS = 60 * 1000; // 60 seconds
const SHEET_FETCH_TIMEOUT_MS = 7000;
const MAX_SHEET_BYTES = 512 * 1024;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 8;

let memoryBoard: StoredAdminBoard = { entries: {}, updatedAt: null };
let boardLoaded = false;
let boardStorageMode: 'file' | 'memory' = 'file';

let memoryAuth: AuthRecord | null = null;
let authLoaded = false;

let sheetCache: {
  entries: BusBoardOverride[];
  fetchedAt: number;
  urlHash: string;
} | null = null;
let lastSheetError: string | null = null;
let inflightSheetFetch: Promise<{
  entries: BusBoardOverride[];
  status: 'none' | 'live' | 'cached' | 'error';
  fetchedAt: number | null;
  error: string | null;
}> | null = null;

const activeSessions = new Map<string, number>();
const loginFailures = new Map<string, { count: number; resetAt: number }>();

function isConfinedPath(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanPhone(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return '';
  }
  const str = String(raw).trim();
  if (!str) {
    return '';
  }
  const sanitized = str.replace(/[^\d+\-\s()]/g, '').trim().slice(0, 24);
  const digits = sanitized.replace(/\D/g, '');
  return digits.length >= 5 ? sanitized : '';
}

function cleanPickupPoints(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((item) => cleanText(item, 40))
    : typeof raw === 'string'
    ? raw.split(/[,;|>→/]+/).map((item) => cleanText(item, 40))
    : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    if (!p) {
      continue;
    }
    const key = p.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
    if (out.length >= 16) {
      break;
    }
  }
  return out;
}

function parseCoord(raw: unknown, min: number, max: number): number | null {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n) || n < min || n > max) {
    return null;
  }
  return n;
}

function parseBusId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return raw >= MIN_BUS_ID && raw <= MAX_BUS_ID ? raw : null;
  }
  if (typeof raw === 'string') {
    const match = raw.trim().match(/\d+/);
    if (!match) {
      return null;
    }
    const n = Number(match[0]);
    if (Number.isInteger(n) && n >= MIN_BUS_ID && n <= MAX_BUS_ID) {
      return n;
    }
  }
  return null;
}

function parseTimestamp(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      return trimmed.length <= 10 ? n * 1000 : n;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function loadBoardFromDisk(): StoredAdminBoard {
  if (boardLoaded) {
    return memoryBoard;
  }
  boardLoaded = true;
  if (!isConfinedPath(BOARD_FILE, DATA_DIR)) {
    boardStorageMode = 'memory';
    return memoryBoard;
  }
  try {
    if (fs.existsSync(BOARD_FILE)) {
      const raw = fs.readFileSync(BOARD_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredAdminBoard>;
      const cleanEntries: StoredAdminBoard['entries'] = {};
      if (parsed && typeof parsed.entries === 'object' && parsed.entries) {
        for (const [key, val] of Object.entries(parsed.entries)) {
          const busId = parseBusId(key);
          if (!busId || !val || typeof val !== 'object') {
            continue;
          }
          const destination = cleanText(val.destination, MAX_DESTINATION_LEN);
          const routePath = cleanText(val.routePath, 220);
          const pickupPoints = cleanPickupPoints(val.pickupPoints);
          const driverName = cleanText(val.driverName, 60);
          const driverPhone = cleanPhone(val.driverPhone);
          const conductorName = cleanText(val.conductorName, 60);
          const conductorPhone = cleanPhone(val.conductorPhone);
          const lat = parseCoord(val.lat, -90, 90);
          const lng = parseCoord(val.lng, -180, 180);
          const note = cleanText(val.note, MAX_NOTE_LEN);
          if (
            !destination &&
            !routePath &&
            pickupPoints.length === 0 &&
            !driverName &&
            !driverPhone &&
            !conductorName &&
            !conductorPhone &&
            (lat === null || lng === null)
          ) {
            continue;
          }
          const updatedAt = parseTimestamp(val.updatedAt) ?? Date.now();
          cleanEntries[String(busId)] = {
            destination,
            ...(note ? { note } : {}),
            ...(routePath ? { routePath } : {}),
            ...(pickupPoints.length > 0 ? { pickupPoints } : {}),
            ...(driverName ? { driverName } : {}),
            ...(driverPhone ? { driverPhone } : {}),
            ...(conductorName ? { conductorName } : {}),
            ...(conductorPhone ? { conductorPhone } : {}),
            ...(lat !== null && lng !== null ? { lat, lng } : {}),
            updatedAt,
          };
        }
      }
      memoryBoard = {
        entries: cleanEntries,
        updatedAt: parseTimestamp(parsed?.updatedAt),
      };
    }
  } catch {
    boardStorageMode = 'memory';
  }
  return memoryBoard;
}

function persistBoardToDisk(board: StoredAdminBoard): 'file' | 'memory' {
  if (!isConfinedPath(BOARD_FILE, DATA_DIR)) {
    boardStorageMode = 'memory';
    return 'memory';
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = path.resolve(
      DATA_DIR,
      `board-routes.${process.pid}.${Date.now()}.tmp`
    );
    if (!isConfinedPath(tmpFile, DATA_DIR)) {
      boardStorageMode = 'memory';
      return 'memory';
    }
    fs.writeFileSync(tmpFile, JSON.stringify(board, null, 2), 'utf8');
    fs.renameSync(tmpFile, BOARD_FILE);
    boardStorageMode = 'file';
    return 'file';
  } catch {
    boardStorageMode = 'memory';
    return 'memory';
  }
}

function loadAuthFromDisk(): AuthRecord | null {
  if (authLoaded) {
    return memoryAuth;
  }
  authLoaded = true;
  if (!isConfinedPath(AUTH_FILE, DATA_DIR)) {
    return memoryAuth;
  }
  try {
    if (fs.existsSync(AUTH_FILE)) {
      const raw = fs.readFileSync(AUTH_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AuthRecord>;
      if (
        typeof parsed?.salt === 'string' &&
        parsed.salt.length >= 16 &&
        typeof parsed?.hash === 'string' &&
        parsed.hash.length >= 64
      ) {
        memoryAuth = {
          salt: parsed.salt,
          hash: parsed.hash,
          claimedAt: parseTimestamp(parsed.claimedAt) ?? Date.now(),
        };
      }
    }
  } catch {
    memoryAuth = null;
  }
  return memoryAuth;
}

function persistAuthToDisk(record: AuthRecord): void {
  if (!isConfinedPath(AUTH_FILE, DATA_DIR)) {
    return;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = path.resolve(
      DATA_DIR,
      `board-auth.${process.pid}.${Date.now()}.tmp`
    );
    if (!isConfinedPath(tmpFile, DATA_DIR)) {
      return;
    }
    fs.writeFileSync(tmpFile, JSON.stringify(record), 'utf8');
    fs.renameSync(tmpFile, AUTH_FILE);
  } catch {
    // Keep in-memory fallback on read-only filesystems
  }
}

function getEnvPin(): string {
  return (process.env.BOARD_EDITOR_PIN || '').trim();
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function verifyPinAgainstRecord(pin: string, record: AuthRecord): boolean {
  try {
    const expected = Buffer.from(record.hash, 'hex');
    const actual = crypto.scryptSync(pin, record.salt, expected.length);
    if (expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipType = net.isIP(lower);
  if (ipType === 4) {
    const parts = lower.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) {
      return true;
    }
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  } else if (ipType === 6) {
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:169.254.') ||
      lower.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

function resolveSheetUrl(): string | null {
  const raw = (process.env.BOARD_SHEET_URL || '').trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function fetchSafeTextWithRedirects(url: string): Promise<string> {
  let currentUrl = url;
  for (let hop = 0; hop < 4; hop++) {
    const parsed = new URL(currentUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      isPrivateOrBlockedHost(parsed.hostname)
    ) {
      throw new Error('Blocked sheet URL target');
    }

    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'text/csv, application/json, text/plain;q=0.9',
      },
      signal: AbortSignal.timeout(SHEET_FETCH_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('Redirect without location');
      }
      currentUrl = new URL(location, parsed.toString()).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`Sheet HTTP ${res.status}`);
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_SHEET_BYTES) {
      throw new Error('Sheet response too large');
    }

    const reader = res.body?.getReader();
    if (!reader) {
      return await res.text();
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        total += value.byteLength;
        if (total > MAX_SHEET_BYTES) {
          await reader.cancel();
          throw new Error('Sheet response too large');
        }
        chunks.push(value);
      }
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  }

  throw new Error('Too many redirects fetching sheet');
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractEntriesFromObjects(
  objects: Array<Record<string, unknown>>,
  fallbackTimestamp: number
): BusBoardOverride[] {
  const map = new Map<number, BusBoardOverride>();

  for (const obj of objects) {
    const normalized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      normalized[normalizeHeader(k)] = v;
    }

    const busId = parseBusId(
      normalized.busid ??
        normalized.id ??
        normalized.bus ??
        normalized.busno ??
        normalized.busnumber ??
        normalized.busname
    );
    if (!busId) {
      continue;
    }

    const destination = cleanText(
      normalized.destination ??
        normalized.route ??
        normalized.boardroute ??
        normalized.todaysroute ??
        normalized.board ??
        normalized.to ??
        normalized.area,
      MAX_DESTINATION_LEN
    );
    const routePath = cleanText(
      normalized.routepath ??
        normalized.road ??
        normalized.path ??
        normalized.corridor ??
        normalized.roadused,
      220
    );
    const pickupPoints = cleanPickupPoints(
      normalized.pickuppoints ?? normalized.pickups ?? normalized.stops ?? routePath
    );
    const driverName = cleanText(normalized.drivername ?? normalized.driver, 60);
    const driverPhone = cleanPhone(normalized.driverphone ?? normalized.drivercontact ?? normalized.drivermobile);
    const conductorName = cleanText(normalized.conductorname ?? normalized.conductor ?? normalized.helper, 60);
    const conductorPhone = cleanPhone(normalized.conductorphone ?? normalized.conductorcontact ?? normalized.helperphone);
    const lat = parseCoord(normalized.lat ?? normalized.latitude, -90, 90);
    const lng = parseCoord(normalized.lng ?? normalized.lon ?? normalized.longitude, -180, 180);

    if (
      !destination &&
      !routePath &&
      pickupPoints.length === 0 &&
      !driverName &&
      !driverPhone &&
      !conductorName &&
      !conductorPhone &&
      (lat === null || lng === null)
    ) {
      continue;
    }

    const note = cleanText(
      normalized.note ?? normalized.notes ?? normalized.remarks ?? normalized.comment,
      MAX_NOTE_LEN
    );
    const updatedAt =
      parseTimestamp(
        normalized.updatedat ??
          normalized.updated ??
          normalized.timestamp ??
          normalized.time ??
          normalized.date
      ) ?? fallbackTimestamp;

    map.set(busId, {
      busId,
      destination,
      ...(note ? { note } : {}),
      ...(routePath ? { routePath } : {}),
      ...(pickupPoints.length > 0 ? { pickupPoints } : {}),
      ...(driverName ? { driverName } : {}),
      ...(driverPhone ? { driverPhone } : {}),
      ...(conductorName ? { conductorName } : {}),
      ...(conductorPhone ? { conductorPhone } : {}),
      ...(lat !== null && lng !== null ? { lat, lng } : {}),
      updatedAt,
      source: 'sheet',
    });
  }

  return Array.from(map.values()).sort((a, b) => a.busId - b.busId);
}

function parseSheetPayload(rawText: string, fetchedAt: number): BusBoardOverride[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return [];
  }

  // Google Visualization JSON wrapper: /*O_o*/ google.visualization.Query.setResponse({...});
  const gvizMarker = 'google.visualization.Query.setResponse(';
  if (trimmed.includes(gvizMarker)) {
    const start = trimmed.indexOf(gvizMarker) + gvizMarker.length;
    const end = trimmed.lastIndexOf(')');
    if (end > start) {
      const jsonStr = trimmed.slice(start, end);
      const parsed = JSON.parse(jsonStr) as {
        table?: {
          cols?: Array<{ label?: string }>;
          rows?: Array<{ c?: Array<{ v?: unknown; f?: string } | null> }>;
        };
      };
      const cols = parsed.table?.cols ?? [];
      const rows = parsed.table?.rows ?? [];
      const objects: Array<Record<string, unknown>> = [];
      for (const r of rows) {
        const obj: Record<string, unknown> = {};
        cols.forEach((col, idx) => {
          const label = col.label || `col${idx}`;
          const cell = r.c?.[idx];
          obj[label] = cell?.f ?? cell?.v ?? '';
        });
        objects.push(obj);
      }
      return extractEntriesFromObjects(objects, fetchedAt);
    }
  }

  // Standard JSON array or object wrapper
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return extractEntriesFromObjects(
        parsed.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'),
        fetchedAt
      );
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const listCandidate = obj.routes ?? obj.entries ?? obj.buses ?? obj.data;
      if (Array.isArray(listCandidate)) {
        return extractEntriesFromObjects(
          listCandidate.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'),
          fetchedAt
        );
      }
      // Map of { "1": "Kuril", "2": { destination: "Uttara", updatedAt: ... } }
      const converted: Array<Record<string, unknown>> = [];
      for (const [k, v] of Object.entries(obj)) {
        const id = parseBusId(k);
        if (!id) {
          continue;
        }
        if (typeof v === 'string') {
          converted.push({ busId: id, destination: v });
        } else if (v && typeof v === 'object') {
          converted.push({ busId: id, ...(v as Record<string, unknown>) });
        }
      }
      return extractEntriesFromObjects(converted, fetchedAt);
    }
  }

  // CSV format
  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) {
    return [];
  }
  const headers = rows[0].map((h) => h.trim());
  const objects: Array<Record<string, unknown>> = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.every((c) => !c.trim())) {
      continue;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      if (h) {
        obj[h] = cols[idx] ?? '';
      }
    });
    objects.push(obj);
  }
  return extractEntriesFromObjects(objects, fetchedAt);
}

async function fetchSheetEntries(forceRefresh: boolean): Promise<{
  entries: BusBoardOverride[];
  status: 'none' | 'live' | 'cached' | 'error';
  fetchedAt: number | null;
  error: string | null;
}> {
  const sheetUrl = resolveSheetUrl();
  if (!sheetUrl) {
    return { entries: [], status: 'none', fetchedAt: null, error: null };
  }

  const urlHash = crypto.createHash('sha256').update(sheetUrl).digest('hex').slice(0, 12);
  const now = Date.now();
  if (
    !forceRefresh &&
    sheetCache &&
    sheetCache.urlHash === urlHash &&
    now - sheetCache.fetchedAt < SHEET_CACHE_TTL_MS
  ) {
    return {
      entries: sheetCache.entries,
      status: 'cached',
      fetchedAt: sheetCache.fetchedAt,
      error: null,
    };
  }

  if (inflightSheetFetch) {
    return inflightSheetFetch;
  }

  inflightSheetFetch = (async () => {
    try {
      const text = await fetchSafeTextWithRedirects(sheetUrl);
      const fetchedAt = Date.now();
      const entries = parseSheetPayload(text, fetchedAt);
      sheetCache = { entries, fetchedAt, urlHash };
      lastSheetError = null;
      return {
        entries,
        status: 'live' as const,
        fetchedAt,
        error: null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Google Sheet';
      lastSheetError = message;
      if (sheetCache && sheetCache.urlHash === urlHash) {
        return {
          entries: sheetCache.entries,
          status: 'cached' as const,
          fetchedAt: sheetCache.fetchedAt,
          error: message,
        };
      }
      return {
        entries: [],
        status: 'error' as const,
        fetchedAt: null,
        error: message,
      };
    } finally {
      inflightSheetFetch = null;
    }
  })();

  return inflightSheetFetch;
}

export async function getBoardRoutes(forceRefresh = false): Promise<BoardRoutesPayload> {
  const board = loadBoardFromDisk();
  const sheetResult = await fetchSheetEntries(forceRefresh);

  const merged = new Map<number, BusBoardOverride>();
  for (const item of sheetResult.entries) {
    merged.set(item.busId, item);
  }

  for (const [key, val] of Object.entries(board.entries)) {
    const busId = parseBusId(key);
    if (!busId) {
      continue;
    }
    const existing = merged.get(busId);
    // Newer timestamp wins; admin overrides preserve sheet fields they don't replace
    if (!existing || val.updatedAt >= existing.updatedAt) {
      merged.set(busId, {
        busId,
        destination: val.destination || existing?.destination || '',
        ...((val.note ?? existing?.note) ? { note: val.note ?? existing?.note } : {}),
        ...((val.routePath ?? existing?.routePath) ? { routePath: val.routePath ?? existing?.routePath } : {}),
        ...((val.pickupPoints?.length ? val.pickupPoints : existing?.pickupPoints)
          ? { pickupPoints: val.pickupPoints?.length ? val.pickupPoints : existing?.pickupPoints }
          : {}),
        ...((val.driverName ?? existing?.driverName) ? { driverName: val.driverName ?? existing?.driverName } : {}),
        ...((val.driverPhone ?? existing?.driverPhone) ? { driverPhone: val.driverPhone ?? existing?.driverPhone } : {}),
        ...((val.conductorName ?? existing?.conductorName)
          ? { conductorName: val.conductorName ?? existing?.conductorName }
          : {}),
        ...((val.conductorPhone ?? existing?.conductorPhone)
          ? { conductorPhone: val.conductorPhone ?? existing?.conductorPhone }
          : {}),
        ...(val.lat !== undefined && val.lat !== null && val.lng !== undefined && val.lng !== null
          ? { lat: val.lat, lng: val.lng }
          : existing?.lat !== undefined && existing?.lat !== null && existing?.lng !== undefined && existing?.lng !== null
          ? { lat: existing.lat, lng: existing.lng }
          : {}),
        updatedAt: val.updatedAt,
        source: 'admin',
      });
    }
  }

  const entries = Array.from(merged.values()).sort((a, b) => a.busId - b.busId);
  let lastUpdatedAt: number | null = sheetResult.fetchedAt;
  for (const item of entries) {
    if (lastUpdatedAt === null || item.updatedAt > lastUpdatedAt) {
      lastUpdatedAt = item.updatedAt;
    }
  }

  const status: BoardRoutesPayload['status'] =
    sheetResult.status === 'error' && entries.length === 0
      ? 'sheet_error'
      : entries.length > 0 || sheetResult.status === 'live' || sheetResult.status === 'cached'
      ? 'synced'
      : 'fallback';

  return {
    entries,
    status,
    sheetConfigured: Boolean(resolveSheetUrl()),
    sheetStatus: sheetResult.status,
    sheetFetchedAt: sheetResult.fetchedAt,
    sheetError: sheetResult.error ?? lastSheetError,
    lastUpdatedAt,
    storageMode: boardStorageMode,
    cacheTtlSeconds: Math.round(SHEET_CACHE_TTL_MS / 1000),
    fetchedAt: Date.now(),
  };
}

export function getBoardAdminStatus(): BoardAdminStatus {
  const envPin = getEnvPin();
  const authRecord = loadAuthFromDisk();
  const pinSource: BoardAdminStatus['pinSource'] = envPin
    ? 'env'
    : authRecord
    ? 'claimed'
    : 'unset';

  return {
    pinConfigured: pinSource !== 'unset',
    pinSource,
    sheetConfigured: Boolean(resolveSheetUrl()),
    storageMode: boardStorageMode,
  };
}

function purgeExpiredSessions(): void {
  const now = Date.now();
  for (const [token, expiresAt] of activeSessions.entries()) {
    if (expiresAt <= now) {
      activeSessions.delete(token);
    }
  }
}

function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const rec = loginFailures.get(clientKey);
  if (!rec || rec.resetAt <= now) {
    return true;
  }
  return rec.count < RATE_LIMIT_MAX_FAILURES;
}

function recordLoginFailure(clientKey: string): void {
  const now = Date.now();
  const rec = loginFailures.get(clientKey);
  if (!rec || rec.resetAt <= now) {
    loginFailures.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    rec.count++;
  }
}

function clearLoginFailures(clientKey: string): void {
  loginFailures.delete(clientKey);
}

function issueSessionToken(): { token: string; expiresAt: number } {
  purgeExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  activeSessions.set(token, expiresAt);
  return { token, expiresAt };
}

export function claimInitialBoardPin(
  rawPin: unknown
): { ok: true; token: string; expiresAt: number } | { ok: false; status: number; error: string } {
  if (getEnvPin()) {
    return {
      ok: false,
      status: 409,
      error: 'A board passcode is already configured in environment settings.',
    };
  }
  if (loadAuthFromDisk()) {
    return {
      ok: false,
      status: 409,
      error: 'Board passcode has already been set up. Please enter it to unlock.',
    };
  }

  const pin = typeof rawPin === 'string' ? rawPin.trim() : '';
  if (pin.length < 4 || pin.length > 64) {
    return {
      ok: false,
      status: 400,
      error: 'Passcode must be between 4 and 64 characters.',
    };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  const record: AuthRecord = { salt, hash, claimedAt: Date.now() };
  memoryAuth = record;
  authLoaded = true;
  persistAuthToDisk(record);

  const session = issueSessionToken();
  return { ok: true, ...session };
}

export function loginBoardAdmin(
  rawPin: unknown,
  clientKey: string
): { ok: true; token: string; expiresAt: number } | { ok: false; status: number; error: string } {
  if (!checkRateLimit(clientKey)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many failed attempts. Please wait 5 minutes and try again.',
    };
  }

  const pin = typeof rawPin === 'string' ? rawPin.trim() : '';
  if (!pin) {
    return { ok: false, status: 400, error: 'Please enter the board passcode.' };
  }

  const envPin = getEnvPin();
  let valid = false;

  if (envPin) {
    valid = crypto.timingSafeEqual(sha256Digest(pin), sha256Digest(envPin));
  } else {
    const authRecord = loadAuthFromDisk();
    if (!authRecord) {
      return {
        ok: false,
        status: 409,
        error: 'No passcode has been set yet. Create one first to unlock the editor.',
      };
    }
    valid = verifyPinAgainstRecord(pin, authRecord);
  }

  if (!valid) {
    recordLoginFailure(clientKey);
    return { ok: false, status: 401, error: 'Incorrect passcode.' };
  }

  clearLoginFailures(clientKey);
  const session = issueSessionToken();
  return { ok: true, ...session };
}

export function verifyBearerToken(authHeader?: string): boolean {
  if (!authHeader || typeof authHeader !== 'string') {
    return false;
  }
  const match = authHeader.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!match) {
    return false;
  }
  purgeExpiredSessions();
  const token = match[1];
  const expiresAt = activeSessions.get(token);
  return typeof expiresAt === 'number' && expiresAt > Date.now();
}

export function revokeBearerToken(authHeader?: string): void {
  if (!authHeader || typeof authHeader !== 'string') {
    return;
  }
  const match = authHeader.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (match) {
    activeSessions.delete(match[1]);
  }
}

export function updateBoardRouteEntry(input: {
  busId: unknown;
  destination?: unknown;
  note?: unknown;
  routePath?: unknown;
  pickupPoints?: unknown;
  driverName?: unknown;
  driverPhone?: unknown;
  conductorName?: unknown;
  conductorPhone?: unknown;
  lat?: unknown;
  lng?: unknown;
  clear?: unknown;
}):
  | { ok: true; entry: BusBoardOverride | null; storageMode: 'file' | 'memory'; updatedAt: number }
  | { ok: false; status: number; error: string } {
  const busId = parseBusId(input.busId);
  if (!busId) {
    return { ok: false, status: 400, error: 'Invalid bus ID (must be 1 to 25).' };
  }

  const board = loadBoardFromDisk();
  const now = Date.now();

  if (input.clear === true) {
    delete board.entries[String(busId)];
    board.updatedAt = now;
    const storageMode = persistBoardToDisk(board);
    return { ok: true, entry: null, storageMode, updatedAt: now };
  }

  const destination = cleanText(input.destination, MAX_DESTINATION_LEN);
  const note = cleanText(input.note, MAX_NOTE_LEN);
  const routePath = cleanText(input.routePath, 220);
  const pickupPoints = cleanPickupPoints(input.pickupPoints);
  const driverName = cleanText(input.driverName, 60);
  const driverPhone = cleanPhone(input.driverPhone);
  const conductorName = cleanText(input.conductorName, 60);
  const conductorPhone = cleanPhone(input.conductorPhone);
  const lat = parseCoord(input.lat, -90, 90);
  const lng = parseCoord(input.lng, -180, 180);

  if (
    !destination &&
    !routePath &&
    pickupPoints.length === 0 &&
    !driverName &&
    !driverPhone &&
    !conductorName &&
    !conductorPhone &&
    (lat === null || lng === null)
  ) {
    return { ok: false, status: 400, error: 'Please enter a destination, route path, or staff info.' };
  }

  const stored: StoredBusFields = {
    destination,
    ...(note ? { note } : {}),
    ...(routePath ? { routePath } : {}),
    ...(pickupPoints.length > 0 ? { pickupPoints } : {}),
    ...(driverName ? { driverName } : {}),
    ...(driverPhone ? { driverPhone } : {}),
    ...(conductorName ? { conductorName } : {}),
    ...(conductorPhone ? { conductorPhone } : {}),
    ...(lat !== null && lng !== null ? { lat, lng } : {}),
    updatedAt: now,
  };

  board.entries[String(busId)] = stored;
  board.updatedAt = now;

  const storageMode = persistBoardToDisk(board);
  return {
    ok: true,
    entry: {
      busId,
      ...stored,
      source: 'admin',
    },
    storageMode,
    updatedAt: now,
  };
}
