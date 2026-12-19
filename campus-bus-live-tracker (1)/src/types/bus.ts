import type { BusConfig, BusStatus } from '../config/busConfig';

export interface LiveBusTelemetry {
  id: string;
  busId?: number;
  name: string;
  trackerId?: string;
  url?: string;
  routeCode: string;
  routeName: string;
  routeColor: string;
  trackingUrl: string;
  schedule: string;
  configuredActive: boolean;
  vehicleNo: string;
  imeiNo: string;
  status: string;
  availability?: BusStatus;
  ignition?: boolean | null;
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
  parseStatus?: 'live' | 'fallback';
  fetchedAt: number;
  error: string | null;
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceLabel(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m away`;
  }
  return `${km.toFixed(1)} km away`;
}

export type BusAvailabilityState = 'active' | 'inactive' | 'unknown';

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

export function getBusAvailabilityState(
  bus: Pick<BusConfig, 'initialStatus'>,
  manualStatus?: BusStatus | null,
  telemetry?: LiveBusTelemetry | null
): BusAvailabilityState {
  if (manualStatus === 'active' || manualStatus === 'inactive' || manualStatus === 'unknown') {
    return manualStatus;
  }

  if (telemetry && !telemetry.error) {
    if (
      telemetry.availability === 'active' ||
      telemetry.availability === 'inactive' ||
      telemetry.availability === 'unknown'
    ) {
      if (telemetry.availability !== 'unknown' || telemetry.parseStatus === 'live') {
        return telemetry.availability;
      }
    }

    const normalizedStatus = telemetry.status.trim().toLowerCase();
    if (ACTIVE_STATUS_TOKENS.has(normalizedStatus)) {
      return 'active';
    }
    if (INACTIVE_STATUS_TOKENS.has(normalizedStatus)) {
      return 'inactive';
    }
    if (normalizedStatus === 'unknown') {
      return 'unknown';
    }
  }

  return bus.initialStatus ?? 'unknown';
}

const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function getCompassDirection(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): string {
  const phi1 = (fromLat * Math.PI) / 180;
  const phi2 = (toLat * Math.PI) / 180;
  const dLambda = ((toLng - fromLng) * Math.PI) / 180;

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const theta = Math.atan2(y, x);
  const bearing = ((theta * 180) / Math.PI + 360) % 360;
  const idx = Math.round(bearing / 45) % 8;
  return COMPASS_POINTS[idx];
}

export interface RecentlySeenEntry {
  busId: number;
  lastSeenAt: number;
  source: 'device' | 'preset';
}

export function formatRelativeTime(
  timestampMs: number,
  nowMs = Date.now()
): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 45) {
    return 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr}h ago`;
  }
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export type BoardRouteSource = 'sheet' | 'admin' | 'local' | 'default';

export interface BusBoardEntry {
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
  entries: BusBoardEntry[];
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

export interface BlackboardPhotoPayload {
  imageUrl: string | null;
  caption: string;
  uploadedAt: number | null;
  source: 'upload' | 'url' | 'env' | 'none';
  storageMode: 'file' | 'memory';
}

export function toTelHref(phone?: string | null): string | null {
  if (!phone) {
    return null;
  }
  const cleaned = phone.replace(/[^\d+]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 5) {
    return null;
  }
  return `tel:${cleaned}`;
}


