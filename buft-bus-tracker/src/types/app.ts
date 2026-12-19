export type AppTab = 'map' | 'fleet' | 'routes' | 'board';

// Strict status color coding: Active (Green #16A34A), Inactive (Red #DC2626), Unknown (Ash #6B7280)
export type BusStatus = 'Active' | 'Inactive' | 'Unknown';

export type MapLayerType = 'google' | 'satellite' | 'osm';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface UserGpsLocation {
  lat: number;
  lng: number;
  label: string;
  isRealGps: true;
  capturedAt: number;
}

export interface BusRoute {
  id: string;
  name: string; // Real official BUFT portal route name
  areaGroup: string;
  color: string;
  origin: string;
  destination: string;
  distanceKm: number;
  stops: Array<{
    name: string;
    lat: number;
    lng: number;
  }>;
  waypoints: LatLngPoint[];
}

export type SyncState = 'Synced' | 'CORS/Frame Blocked' | 'Timeout' | 'Manual/Cached';

export interface BusSyncDiagnostic {
  fleetId: string;
  linkId?: string;
  state: SyncState;
  reason: string;
  latencyMs?: number;
  checkedAt: string;
  httpStatus?: number;
}

export interface LiveTelemetryPayload {
  id?: string;
  fleetId: string;
  linkId: string;
  vehicleName: string;
  sts: string; // Raw BongoIoT status: Running | Stopped | Idle | InActive
  status: BusStatus;
  lat: number;
  lng: number;
  angle: number | null;
  speed?: number;
  speedKmh: number;
  location: string;
  since: string;
  driverName?: string;
  driverPhone?: string;
  updatedAt?: string;
  dataInsertedTime: string;
  dataInsertedTimeMs: number;
  fetchedAtMs: number;
  sourceUrl: string;
}

export interface BusVehicle {
  id: string;
  label: string;
  vehicleName: string;
  originLabel: string;
  trackingUrl: string; // Direct BongoIoT quickview URL when available, otherwise official portal
  sourceUrl: string; // Alias of trackingUrl for official portal reference
  bongoIotLinkId?: string;
  plateLabel?: string; // Exact vehicle plate/name from BongoIoT feed
  routeId: string;
  routeName: string;
  routeOriginLat: number;
  routeOriginLng: number;
  // Verified live coordinates ONLY (null when no live telemetry has arrived yet)
  lat: number | null;
  lng: number | null;
  heading: number | null;
  speedKmh: number | null;
  status: BusStatus;
  rawStatus?: string; // Running | Stopped | Idle | InActive
  statusLabel: string;
  liveLocationText?: string;
  sinceDuration?: string;
  direction: 'To Campus' | 'From Campus' | null;
  driverName: string;
  driverPhone: string;
  telemetrySource: 'bongoiot' | 'portal' | 'manual' | 'none';
  telemetryTimestamp: number | null; // Real GPS timestamp from device (data_inserted_time_mili)
  lastUpdated: string;
  isCached?: boolean; // True when showing localStorage fallback instead of fresh live sync
  syncState?: SyncState;
  syncDetail?: string;
  syncCheckedAt?: string;
  nextStop: string | null;
  distanceCampusKm: number | null;
  etaCampusMin: number | null;
}

export interface PortalSyncStatus {
  portalUrl: string;
  synced: boolean;
  source: 'bongoiot' | 'portal' | 'webhook' | 'manual' | 'none';
  message: string;
  checkedAt: string;
  lastSyncedAt: string | null;
  authRequired?: boolean;
  corsBlocked?: boolean;
  coordinatesUpdated?: number;
}

export interface ClassScheduleItem {
  time: string;
  courseCode: string;
  courseTitle: string;
  room: string;
  building: string;
  teacher: string;
  type: 'Lecture' | 'Lab' | 'Studio';
}

export interface StudentRoutineRecord {
  roll: string;
  studentName: string;
  department: string;
  departmentBn: string;
  batch: string;
  section: string;
  recommendedBus: string;
  classes: ClassScheduleItem[];
}

export type NoticeCategory = 'Sighting' | 'Bus' | 'Academic' | 'Exam' | 'Urgent';

export interface NoticeItem {
  id: string;
  title: string;
  content: string;
  category: NoticeCategory;
  author: string;
  authorIdNumber?: string;
  authorEmailMasked?: string;
  imageDataUrl?: string;
  imageExpiresAt?: string;
  pinned?: boolean;
  isUserReport?: boolean;
  busId?: string;
  busLabel?: string;
  reportLocation?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  error?: boolean;
}

export interface ProximityAlertItem {
  busId: string;
  busLabel: string;
  vehicleName: string;
  routeName: string;
  distanceKm: number;
  etaMin: number;
  triggeredAt: number;
}
