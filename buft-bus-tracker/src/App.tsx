import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bus,
  ClipboardList,
  ExternalLink,
  Map as MapIcon,
  Moon,
  Route as RouteIcon,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BUFT_CAMPUS,
  BUFT_TRACKING_PORTAL_URL,
  BUS_ROUTES,
  createInitialFleet,
  getStatusColor,
  getStatusLabel,
  hasFreshTelemetry,
  hasPlottableTelemetry,
  haversineKm,
  INITIAL_NOTICES,
  TELEMETRY_FRESH_MS,
} from './data/campusData';
import type {
  AppTab,
  BusStatus,
  BusSyncDiagnostic,
  BusVehicle,
  ChatMessage,
  LiveTelemetryPayload,
  NoticeCategory,
  NoticeItem,
  PortalSyncStatus,
  ProximityAlertItem,
  SyncState,
  UserGpsLocation,
} from './types/app';
import { CampusMap } from './components/CampusMap';
import { BusBottomSheet } from './components/BusBottomSheet';
import { ProximityAlertBanner } from './components/ProximityAlertBanner';
import { FleetView } from './components/FleetView';
import { RoutesView } from './components/RoutesView';
import { NoticeBoardView } from './components/NoticeBoardView';
import { AIAssistantSheet } from './components/AIAssistantSheet';
import { BongoIotModal } from './components/BongoIotModal';
import { SyncStatusDrawer } from './components/SyncStatusDrawer';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { playProximityChime, triggerVibration } from './utils/sound';

const DAILY_LIMIT = 10;
const NOTICES_STORAGE_KEY = 'buft_bus_notices_v1';
const THEME_STORAGE_KEY = 'buft_theme_v1';
const CLIENT_ID_KEY = 'buft_client_id_v1';
const SOUND_STORAGE_KEY = 'buft_alert_sound_v1';
const BONGOIOT_CACHE_KEY = 'buft_bongoiot_cache_v1';

const DEFAULT_TELEMETRY_URL =
  (import.meta.env.VITE_BUS_TELEMETRY_URL as string | undefined)?.trim() ||
  BUFT_TRACKING_PORTAL_URL;
const TRACKING_PROXY_URL =
  (import.meta.env.VITE_TRACKING_PROXY_URL as string | undefined)?.trim() ||
  '/api/sync-buft-tracking';
const BONGOIOT_PROXY_URL =
  (import.meta.env.VITE_BONGOIOT_PROXY_URL as string | undefined)?.trim() ||
  '/api/bongoiot-sync';

interface CachedBongoIotSnapshot {
  syncedAt: string;
  vehicles: LiveTelemetryPayload[];
}

function loadCachedBongoIotSnapshot(): CachedBongoIotSnapshot | null {
  try {
    const raw = localStorage.getItem(BONGOIOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedBongoIotSnapshot;
    if (parsed && Array.isArray(parsed.vehicles) && parsed.vehicles.length > 0 && typeof parsed.syncedAt === 'string') {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedBongoIotSnapshot(syncedAt: string, vehicles: LiveTelemetryPayload[]): void {
  try {
    if (vehicles.length === 0) return;
    localStorage.setItem(BONGOIOT_CACHE_KEY, JSON.stringify({ syncedAt, vehicles }));
  } catch {
    // ignore storage quota errors
  }
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getOrCreateClientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_ID_KEY);
    if (!id || !/^[a-zA-Z0-9_-]{8,64}$/.test(id)) {
      id = `buft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch {
    return `buft_mem_${Date.now().toString(36)}`;
  }
}

function loadLocalChatCount(): number {
  try {
    const raw = localStorage.getItem(`buft_ai_quota_${getTodayKey()}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? Math.min(DAILY_LIMIT, parsed) : 0;
  } catch {
    return 0;
  }
}

function saveLocalChatCount(count: number): void {
  try {
    localStorage.setItem(`buft_ai_quota_${getTodayKey()}`, String(Math.min(DAILY_LIMIT, count)));
  } catch {
    // ignore storage errors
  }
}

function loadLocalNotices(): NoticeItem[] {
  try {
    const raw = localStorage.getItem(NOTICES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return INITIAL_NOTICES;
}

function isOfficialBuftHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'sms.buft.ac.bd' || host.endsWith('.buft.ac.bd');
  } catch {
    return false;
  }
}

interface RawTelemetryEntry {
  id?: string;
  lat?: number;
  lng?: number;
  status?: string;
  speedKmh?: number;
  speed?: number;
  heading?: number;
  timestamp?: number | string;
}

function parseEntryTimestamp(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 1e12 ? val : val * 1000;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function normalizeTelemetryStatus(raw: unknown, speed: number | null): BusStatus {
  if (typeof raw === 'string') {
    const s = raw.toLowerCase();
    if (s === 'active' || s === 'moving' || s === 'running' || s === 'online') return 'Active';
    if (s === 'inactive' || s === 'parked' || s === 'stopped' || s === 'off' || s === 'offline') {
      return 'Inactive';
    }
  }
  if (speed !== null) return speed > 2 ? 'Active' : 'Inactive';
  return 'Unknown';
}

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome-msg',
  role: 'assistant',
  text:
    'আসসালামু আলাইকুম! আমি BUFT Ask AI।\n\n• ২৫টি BUFT বাসের রিয়েল-টাইম BongoIoT লাইভ GPS অবস্থান, গতি, স্ট্যাটাস (Running / Stopped / Idle / Offline), ড্রাইভারের নাম ও ফোন নম্বর জানুন।\n• Bus 10-এর ইউনিক BongoIoT লিংক এখনো যুক্ত হয়নি (তালিকায় 415635 দুইবার ছিল)।',
  timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('map');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const [dedicatedMode, setDedicatedMode] = useState(false);

  // Fleet state: strictly defaults to Unknown / Unverified / Offline Sync with null live GPS
  const [buses, setBuses] = useState<BusVehicle[]>(() => createInitialFleet());
  const [selectedBusId, setSelectedBusId] = useState<string | null>(null);
  const [activeRouteFilter, setActiveRouteFilter] = useState<string | null>(null);
  const [openSyncPanelSignal, setOpenSyncPanelSignal] = useState(0);

  // Real Portal / Webhook telemetry sync state
  const [portalSyncUrl, setPortalSyncUrl] = useState<string>(DEFAULT_TELEMETRY_URL);
  const [portalCookieConfigured, setPortalCookieConfigured] = useState(false);
  const [portalSyncStatus, setPortalSyncStatus] = useState<PortalSyncStatus | null>(null);
  const [lastLiveSyncedAt, setLastLiveSyncedAt] = useState<string | null>(null);
  const lastLiveSyncedAtRef = useRef<string | null>(null);
  const [isSyncingPortal, setIsSyncingPortal] = useState(false);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [syncLastError, setSyncLastError] = useState<string | null>(null);

  useEffect(() => {
    lastLiveSyncedAtRef.current = lastLiveSyncedAt;
  }, [lastLiveSyncedAt]);

  // Real device GPS ONLY (null until browser geolocation permission is explicitly granted)
  const [userLocation, setUserLocation] = useState<UserGpsLocation | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_STORAGE_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [proximityAlert, setProximityAlert] = useState<ProximityAlertItem | null>(null);
  const [dismissedBusAlerts, setDismissedBusAlerts] = useState<Record<string, number>>({});
  const alertedRecentlyRef = useRef<Record<string, number>>({});

  // Notices & crowd sightings state (real-time SSE + localStorage backup)
  const [notices, setNotices] = useState<NoticeItem[]>(() => loadLocalNotices());
  const [preselectedReportBus, setPreselectedReportBus] = useState<BusVehicle | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() =>
    new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
  );

  // AI Assistant & Live BongoIoT iframe modal state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | null>(null);
  const [liveModalBus, setLiveModalBus] = useState<BusVehicle | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [chatUsedCount, setChatUsedCount] = useState<number>(() => loadLocalChatCount());
  const [chatSending, setChatSending] = useState(false);
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const [visitorCount, setVisitorCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const key = 'buft_visitor_counted_v1';
    let alreadyCounted = false;
    try {
      alreadyCounted = sessionStorage.getItem(key) === '1';
    } catch {
      alreadyCounted = false;
    }

    fetch('/api/visitors', { method: alreadyCounted ? 'GET' : 'POST' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || typeof data.count !== 'number') return;
        setVisitorCount(data.count);
        if (!alreadyCounted) {
          try {
            sessionStorage.setItem(key, '1');
          } catch {
            // ignore storage restrictions
          }
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  // Apply Tailwind v4 dark class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', darkMode ? '#0f172a' : '#00875A');
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, soundEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  // If browser geolocation permission was already granted, read real GPS automatically
  useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((res) => {
        if (res.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              setUserLocation({
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                label: 'Live Device GPS',
                isRealGps: true,
                capturedAt: Date.now(),
              });
            },
            () => undefined,
            { enableHighAccuracy: true, timeout: 6000 }
          );
        }
      })
      .catch(() => undefined);
  }, []);

  // Load server-side portal sync config on mount
  useEffect(() => {
    fetch('/api/fleet/sync-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (
          !(import.meta.env.VITE_BUS_TELEMETRY_URL as string | undefined)?.trim() &&
          data?.portalUrl
        ) {
          setPortalSyncUrl(data.portalUrl);
        }
        if (typeof data?.cookieConfigured === 'boolean') {
          setPortalCookieConfigured(data.cookieConfigured);
        }
      })
      .catch(() => undefined);
  }, []);

  // Sync chat quota from server on mount
  useEffect(() => {
    fetch('/api/chat/quota', {
      headers: { 'X-Client-Id': clientIdRef.current },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.used === 'number') {
          const synced = Math.max(loadLocalChatCount(), data.used);
          setChatUsedCount(Math.min(DAILY_LIMIT, synced));
          saveLocalChatCount(synced);
        }
      })
      .catch(() => undefined);
  }, []);

  const applyBongoIotSnapshot = useCallback(
    (
      liveList: LiveTelemetryPayload[],
      sourceOverride?: 'bongoiot' | 'manual',
      options?: { isCached?: boolean; diagnostics?: BusSyncDiagnostic[] }
    ) => {
      const diagById = new Map<string, BusSyncDiagnostic>(
        (options?.diagnostics || []).map((d) => [d.fleetId, d])
      );
      if ((!Array.isArray(liveList) || liveList.length === 0) && diagById.size === 0) return 0;

      const byFleetId = new Map<string, LiveTelemetryPayload>(
        (Array.isArray(liveList) ? liveList : []).map((v) => [v.fleetId || v.id || '', v])
      );
      const isCached = Boolean(options?.isCached);
      const checkedAtNow = new Date().toISOString();
      let applied = 0;

      setBuses((prev) =>
        prev.map((bus) => {
          const live = byFleetId.get(bus.id);
          const diag = diagById.get(bus.id);

          if (!live) {
            if (!diag) return bus;
            return {
              ...bus,
              isCached: hasPlottableTelemetry(bus) ? true : bus.isCached,
              syncState:
                hasPlottableTelemetry(bus) && diag.state !== 'Synced'
                  ? 'Manual/Cached'
                  : diag.state,
              syncDetail: diag.reason,
              syncCheckedAt: diag.checkedAt,
            };
          }

          // Do not overwrite a manually verified recent pin during background BongoIoT polling
          if (!sourceOverride && bus.telemetrySource === 'manual' && hasPlottableTelemetry(bus)) {
            return bus;
          }
          applied += 1;
          const speedVal = Number.isFinite(live.speedKmh)
            ? live.speedKmh
            : Number.isFinite(live.speed)
            ? Number(live.speed)
            : 0;
          const distCampus = Number(
            haversineKm(live.lat, live.lng, BUFT_CAMPUS.lat, BUFT_CAMPUS.lng).toFixed(1)
          );
          const etaCampusMin =
            live.status === 'Active' && speedVal > 0
              ? Math.max(1, Math.round((distCampus / speedVal) * 60))
              : null;
          const nextUrl = live.sourceUrl || bus.trackingUrl;
          const nextSyncState: SyncState = isCached
            ? 'Manual/Cached'
            : sourceOverride === 'manual'
            ? 'Manual/Cached'
            : diag?.state || 'Synced';
          const nextSyncDetail = isCached
            ? 'Cached / Not Live — showing last saved snapshot while proxy sync recovers'
            : diag?.reason ||
              `Synced via ${BONGOIOT_PROXY_URL}${live.dataInsertedTime ? ` · GPS ${live.dataInsertedTime}` : ''}`;

          return {
            ...bus,
            lat: live.lat,
            lng: live.lng,
            heading: live.angle,
            speedKmh: speedVal,
            status: live.status,
            rawStatus: live.sts,
            statusLabel:
              live.sts === 'Running'
                ? isCached
                  ? 'Running (Cached)'
                  : 'Running (Live)'
                : live.sts === 'Stopped'
                ? isCached
                  ? 'Stopped (Cached)'
                  : 'Stopped (Live)'
                : live.sts === 'Idle'
                ? isCached
                  ? 'Idle (Cached)'
                  : 'Idle (Live)'
                : 'Pending Link Sync',
            plateLabel: live.vehicleName || bus.plateLabel,
            liveLocationText: live.location || undefined,
            sinceDuration: live.since || undefined,
            driverName: live.driverName || bus.driverName,
            driverPhone: live.driverPhone || bus.driverPhone,
            telemetrySource: sourceOverride || 'bongoiot',
            telemetryTimestamp: live.dataInsertedTimeMs || null,
            lastUpdated: live.dataInsertedTime || live.updatedAt || 'Just updated',
            isCached,
            syncState: nextSyncState,
            syncDetail: nextSyncDetail,
            syncCheckedAt: diag?.checkedAt || checkedAtNow,
            distanceCampusKm: distCampus,
            etaCampusMin,
            trackingUrl: nextUrl,
            sourceUrl: nextUrl,
          };
        })
      );
      return applied;
    },
    []
  );

  const handleSyncSingleBus = useCallback(
    async (
      busId: string,
      input: { trackingUrl?: string; payloadJson?: string }
    ): Promise<{ ok: boolean; message: string }> => {
      try {
        const res = await fetch(TRACKING_PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ busId, ...input }),
        });
        const data = await res.json();
        const vehicles: LiveTelemetryPayload[] = Array.isArray(data?.vehicles) ? data.vehicles : [];
        if (data?.synced && vehicles.length > 0) {
          const override = data.source === 'manual' ? 'manual' : 'bongoiot';
          applyBongoIotSnapshot(
            vehicles.map((v) => ({ ...v, fleetId: busId })),
            override
          );
          setLastLiveSyncedAt(new Date().toISOString());
          return {
            ok: true,
            message: data.message || `Synced live coordinates for ${busId}.`,
          };
        }
        return {
          ok: false,
          message: data?.message || 'No live GPS coordinates returned for this link yet.',
        };
      } catch (err: unknown) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Network error calling sync endpoint.',
        };
      }
    },
    [applyBongoIotSnapshot]
  );

  const fetchBongoIotLive = useCallback(
    async (force = false) => {
      if (force) setIsSyncingPortal(true);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const checkedAt = new Date().toISOString();

      try {
        const res = await fetch(BONGOIOT_PROXY_URL, {
          method: force ? 'POST' : 'GET',
          signal: controller.signal,
          headers: force ? { 'Content-Type': 'application/json' } : undefined,
        });
        if (!res.ok) {
          throw new Error(`Proxy HTTP ${res.status}`);
        }
        const data = await res.json();
        const list: LiveTelemetryPayload[] = Array.isArray(data?.vehicles) ? data.vehicles : [];
        const diagnostics: BusSyncDiagnostic[] = Array.isArray(data?.diagnostics) ? data.diagnostics : [];
        const applied = applyBongoIotSnapshot(list, undefined, { isCached: false, diagnostics });
        const syncedAt = typeof data?.syncedAt === 'string' ? data.syncedAt : checkedAt;

        if (applied > 0) {
          setSyncLastError(null);
          setLastLiveSyncedAt(syncedAt);
          saveCachedBongoIotSnapshot(syncedAt, list);
          if (force) {
            setPortalSyncStatus({
              portalUrl: BONGOIOT_PROXY_URL,
              synced: true,
              source: 'bongoiot',
              message: `Synced live GPS & status for ${applied}/25 BongoIoT-linked BUFT vehicles via ${BONGOIOT_PROXY_URL}. (Bus 10 needs its unique BongoIoT link.)`,
              checkedAt,
              lastSyncedAt: syncedAt,
              coordinatesUpdated: applied,
            });
          }
        } else {
          setSyncLastError(
            data?.error ||
              `Proxy ${BONGOIOT_PROXY_URL} returned 0 live vehicles. Showing cached coordinates if available.`
          );
          setBuses((prev) =>
            prev.map((bus) => {
              const hasPrev = hasPlottableTelemetry(bus);
              return {
                ...bus,
                isCached: hasPrev ? true : bus.isCached,
                syncState: hasPrev ? 'Manual/Cached' : 'CORS/Frame Blocked',
                syncDetail: hasPrev
                  ? 'Cached / Not Live — proxy returned no fresh GPS data'
                  : 'Proxy returned no live telemetry; open link in new tab or retry.',
                syncCheckedAt: checkedAt,
              };
            })
          );
        }
        return applied;
      } catch (err: unknown) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const failState: SyncState = isAbort ? 'Timeout' : 'CORS/Frame Blocked';
        const failMsg = isAbort
          ? `Sync timed out after 12s calling ${BONGOIOT_PROXY_URL}. Keeping last cached positions if available.`
          : `Could not reach ${BONGOIOT_PROXY_URL} (${err instanceof Error ? err.message : 'CORS/network error'}). Keeping last cached positions if available.`;

        setSyncLastError(failMsg);
        setBuses((prev) =>
          prev.map((bus) => {
            const hasPrev = hasPlottableTelemetry(bus);
            return {
              ...bus,
              isCached: hasPrev ? true : bus.isCached,
              syncState: hasPrev ? 'Manual/Cached' : failState,
              syncDetail: hasPrev
                ? `Cached / Not Live — ${isAbort ? 'fresh sync timed out' : 'proxy unreachable'}`
                : failMsg,
              syncCheckedAt: checkedAt,
            };
          })
        );
        if (force) {
          setPortalSyncStatus({
            portalUrl: BONGOIOT_PROXY_URL,
            synced: false,
            source: 'none',
            corsBlocked: !isAbort,
            message: failMsg,
            checkedAt,
            lastSyncedAt: lastLiveSyncedAtRef.current,
          });
        }
        return 0;
      } finally {
        clearTimeout(timeoutId);
        if (force) setIsSyncingPortal(false);
      }
    },
    [applyBongoIotSnapshot]
  );

  const handleRetrySingleBus = useCallback(
    async (bus: BusVehicle): Promise<void> => {
      const checkedAt = new Date().toISOString();
      if (!bus.trackingUrl || !bus.trackingUrl.includes('app.bongoiot.com/jsp/quickview.jsp')) {
        setBuses((prev) =>
          prev.map((b) =>
            b.id === bus.id
              ? {
                  ...b,
                  syncState: 'CORS/Frame Blocked',
                  syncDetail: 'No unique BongoIoT quickview URL configured for this bus yet.',
                  syncCheckedAt: checkedAt,
                }
              : b
          )
        );
        return;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(BONGOIOT_PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ busId: bus.id, trackingUrl: bus.trackingUrl }),
        });
        if (!res.ok) throw new Error(`Proxy HTTP ${res.status}`);
        const data = await res.json();
        const vehicles: LiveTelemetryPayload[] = Array.isArray(data?.vehicles) ? data.vehicles : [];
        const diagnostics: BusSyncDiagnostic[] = Array.isArray(data?.diagnostics) ? data.diagnostics : [];
        if (vehicles.length > 0) {
          applyBongoIotSnapshot(
            vehicles.map((v) => ({ ...v, fleetId: bus.id })),
            'bongoiot',
            { isCached: false, diagnostics }
          );
          setLastLiveSyncedAt(checkedAt);
        } else {
          const diag = diagnostics[0];
          setBuses((prev) =>
            prev.map((b) => {
              if (b.id !== bus.id) return b;
              const hasPrev = hasPlottableTelemetry(b);
              return {
                ...b,
                isCached: hasPrev ? true : b.isCached,
                syncState: hasPrev ? 'Manual/Cached' : diag?.state || 'CORS/Frame Blocked',
                syncDetail: diag?.reason || 'Single-bus sync did not return live coordinates.',
                syncCheckedAt: checkedAt,
              };
            })
          );
        }
      } catch (err: unknown) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const failState: SyncState = isAbort ? 'Timeout' : 'CORS/Frame Blocked';
        const detail = isAbort
          ? 'Single-bus proxy request timed out after 8s.'
          : `Single-bus proxy error: ${err instanceof Error ? err.message : 'CORS/network blocked'}`;
        setBuses((prev) =>
          prev.map((b) => {
            if (b.id !== bus.id) return b;
            const hasPrev = hasPlottableTelemetry(b);
            return {
              ...b,
              isCached: hasPrev ? true : b.isCached,
              syncState: hasPrev ? 'Manual/Cached' : failState,
              syncDetail: hasPrev ? `Cached / Not Live — ${detail}` : detail,
              syncCheckedAt: checkedAt,
            };
          })
        );
      } finally {
        clearTimeout(timeoutId);
      }
    },
    [applyBongoIotSnapshot]
  );

  // Restore last-known good BongoIoT coordinates from localStorage immediately as Cached / Not Live,
  // then poll live proxy on mount + every 15 seconds while visible
  useEffect(() => {
    const cached = loadCachedBongoIotSnapshot();
    if (cached) {
      applyBongoIotSnapshot(cached.vehicles, 'bongoiot', { isCached: true });
      setLastLiveSyncedAt(cached.syncedAt);
    }
    fetchBongoIotLive(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchBongoIotLive(false);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [applyBongoIotSnapshot, fetchBongoIotLive]);

  // Subscribe to real-time Notice Board SSE + BroadcastChannel cross-tab sync
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('buft_notices_channel');
      channel.onmessage = (event) => {
        if (Array.isArray(event.data)) {
          setNotices(event.data);
          setLastSyncedAt(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
        }
      };
    } catch {
      // BroadcastChannel unavailable
    }

    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/notices/stream');
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === 'sync' && Array.isArray(payload.notices)) {
            setNotices(payload.notices);
            setLastSyncedAt(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
            localStorage.setItem(NOTICES_STORAGE_KEY, JSON.stringify(payload.notices));
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
    } catch {
      // SSE fallback to localStorage
    }

    return () => {
      es?.close();
      channel?.close();
    };
  }, []);

  // Strict proximity alert engine:
  // ONLY runs when BOTH real browser GPS permission is granted AND bus has fresh (< 2 min) real portal coordinates
  const nearbyBuses = useMemo(() => {
    if (!userLocation) return [];
    const now = Date.now();
    return buses
      .filter((bus) => hasFreshTelemetry(bus, now) && bus.status === 'Active')
      .map((bus) => {
        const distanceKm = haversineKm(bus.lat!, bus.lng!, userLocation.lat, userLocation.lng);
        const speed = bus.speedKmh && bus.speedKmh > 0 ? bus.speedKmh : 20;
        const etaMin = Math.max(1, Math.round((distanceKm / speed) * 60));
        return { bus, distanceKm, etaMin };
      })
      .filter((item) => item.distanceKm <= 2.0)
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [buses, userLocation]);

  useEffect(() => {
    if (nearbyBuses.length === 0) {
      if (proximityAlert) setProximityAlert(null);
      return;
    }
    const closest = nearbyBuses[0];
    const now = Date.now();
    const lastAlertForBus = alertedRecentlyRef.current[closest.bus.id] || 0;
    const lastDismissed = dismissedBusAlerts[closest.bus.id] || 0;

    if (now - lastDismissed < 120000) return;
    if (proximityAlert?.busId === closest.bus.id) {
      if (Math.abs(proximityAlert.distanceKm - closest.distanceKm) >= 0.1) {
        setProximityAlert({
          ...proximityAlert,
          distanceKm: closest.distanceKm,
          etaMin: closest.etaMin,
        });
      }
      return;
    }

    if (now - lastAlertForBus > 180000) {
      alertedRecentlyRef.current[closest.bus.id] = now;
      setProximityAlert({
        busId: closest.bus.id,
        busLabel: closest.bus.label,
        vehicleName: closest.bus.vehicleName,
        routeName: closest.bus.originLabel,
        distanceKm: closest.distanceKm,
        etaMin: closest.etaMin,
        triggeredAt: now,
      });

      if (soundEnabled) {
        playProximityChime();
        triggerVibration();
      }

      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(`BUFT ${closest.bus.vehicleName} is nearby!`, {
            body: `বাস ${closest.bus.label} আপনার থেকে ${closest.distanceKm.toFixed(1)} কি.মি. দূরে (~${closest.etaMin} মিনিট)।`,
            icon: '/pwa-192x192.png',
            tag: `buft-proximity-${closest.bus.id}`,
          });
        } catch {
          // Notification API unavailable
        }
      }
    }
  }, [nearbyBuses, dismissedBusAlerts, proximityAlert, soundEnabled]);

  const handleRequestNotifPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      // ignore
    }
  }, []);

  const handleLocateUser = useCallback(() => {
    if (!navigator.geolocation) return;
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Live Device GPS',
          isRealGps: true,
          capturedAt: Date.now(),
        });
        setIsLocating(false);
      },
      () => {
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }, []);

  const applyTelemetryEntries = useCallback((entries: RawTelemetryEntry[]): number => {
    const now = Date.now();
    let updatedCount = 0;

    setBuses((prev) =>
      prev.map((bus) => {
        const match = entries.find((c) => {
          if (typeof c.id !== 'string') return false;
          const cid = c.id.toLowerCase().trim();
          return (
            cid === bus.id.toLowerCase() ||
            cid === bus.vehicleName.toLowerCase() ||
            (bus.label !== 'Hire' && cid === bus.label.toLowerCase())
          );
        });
        if (!match) return bus;

        const lat = Number(match.lat);
        const lng = Number(match.lng);
        const ts = parseEntryTimestamp(match.timestamp);
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < 20 ||
          lat > 27 ||
          lng < 87 ||
          lng > 93 ||
          now - ts >= TELEMETRY_FRESH_MS
        ) {
          return bus;
        }

        const rawSpeed = Number(match.speedKmh ?? match.speed);
        const speedKmh = Number.isFinite(rawSpeed) && rawSpeed >= 0 ? Math.round(rawSpeed) : null;
        const status = normalizeTelemetryStatus(match.status, speedKmh);
        const heading =
          typeof match.heading === 'number' && Number.isFinite(match.heading)
            ? ((match.heading % 360) + 360) % 360
            : null;
        const distCampus = Number(haversineKm(lat, lng, BUFT_CAMPUS.lat, BUFT_CAMPUS.lng).toFixed(1));
        const etaCampusMin =
          status === 'Active' && speedKmh !== null && speedKmh > 0
            ? Math.max(1, Math.round((distCampus / speedKmh) * 60))
            : null;

        updatedCount += 1;
        return {
          ...bus,
          lat,
          lng,
          speedKmh,
          heading,
          status,
          statusLabel: status === 'Active' ? 'Verified Active' : status === 'Inactive' ? 'Verified Inactive' : 'Unverified / Offline Sync',
          telemetrySource: 'portal',
          telemetryTimestamp: ts,
          lastUpdated: new Date(ts).toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          distanceCampusKm: distCampus,
          etaCampusMin,
        };
      })
    );
    return updatedCount;
  }, []);

  const handleSyncPortal = useCallback(async () => {
    const targetUrl = portalSyncUrl.trim() || BUFT_TRACKING_PORTAL_URL;
    if (targetUrl === BUFT_TRACKING_PORTAL_URL || targetUrl.includes('bongoiot.com')) {
      await fetchBongoIotLive(true);
      return;
    }
    setIsSyncingPortal(true);
    const checkedAt = new Date().toISOString();

    try {
      // Official BUFT domain goes through our SSRF-safe server-side proxy
      if (isOfficialBuftHost(targetUrl)) {
        const res = await fetch('/api/fleet/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ portalUrl: targetUrl }),
        });
        const data = await res.json();
        const coords: RawTelemetryEntry[] = Array.isArray(data?.coordinates) ? data.coordinates : [];
        const updated = coords.length > 0 ? applyTelemetryEntries(coords) : 0;

        if (updated > 0) {
          setLastLiveSyncedAt(checkedAt);
        }

        setPortalSyncStatus({
          portalUrl: data?.portalUrl || targetUrl,
          synced: updated > 0,
          source: updated > 0 ? 'portal' : 'none',
          message:
            updated > 0
              ? `Synced ${updated} fresh live vehicle coordinates from BUFT portal.`
              : data?.message || 'Portal returned no live GPS coordinates. All buses remain Unverified.',
          checkedAt: data?.checkedAt || checkedAt,
          lastSyncedAt: updated > 0 ? checkedAt : lastLiveSyncedAt,
          authRequired: Boolean(data?.authRequired),
          coordinatesUpdated: updated,
        });
        return;
      }

      // Custom webhook URL (e.g., VITE_BUS_TELEMETRY_URL): client-side HTTPS fetch with CORS/auth error handling
      if (!targetUrl.startsWith('https://')) {
        setPortalSyncStatus({
          portalUrl: targetUrl,
          synced: false,
          source: 'none',
          message: 'Telemetry endpoint must use HTTPS.',
          checkedAt,
          lastSyncedAt: lastLiveSyncedAt,
        });
        return;
      }

      const res = await fetch(targetUrl, { method: 'GET', mode: 'cors' });
      if (res.status === 401 || res.status === 403) {
        setPortalSyncStatus({
          portalUrl: targetUrl,
          synced: false,
          source: 'none',
          authRequired: true,
          message: `Webhook returned HTTP ${res.status} (authentication required). All buses remain Unverified.`,
          checkedAt,
          lastSyncedAt: lastLiveSyncedAt,
        });
        return;
      }
      if (!res.ok) {
        setPortalSyncStatus({
          portalUrl: targetUrl,
          synced: false,
          source: 'none',
          message: `Webhook returned HTTP ${res.status}. All buses remain Unverified.`,
          checkedAt,
          lastSyncedAt: lastLiveSyncedAt,
        });
        return;
      }

      const json = (await res.json()) as unknown;
      const list = Array.isArray(json)
        ? json
        : json && typeof json === 'object' && Array.isArray((json as Record<string, unknown>).vehicles)
        ? ((json as Record<string, unknown>).vehicles as unknown[])
        : [];
      const updated = applyTelemetryEntries(list as RawTelemetryEntry[]);

      if (updated > 0) {
        setLastLiveSyncedAt(checkedAt);
      }

      setPortalSyncStatus({
        portalUrl: targetUrl,
        synced: updated > 0,
        source: updated > 0 ? 'webhook' : 'none',
        message:
          updated > 0
            ? `Synced ${updated} fresh live vehicle coordinates from telemetry webhook.`
            : 'Webhook JSON returned no fresh (< 2 min) vehicle coordinates matching the 26 BUFT vehicles.',
        checkedAt,
        lastSyncedAt: updated > 0 ? checkedAt : lastLiveSyncedAt,
        coordinatesUpdated: updated,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'CORS or network failure';
      setPortalSyncStatus({
        portalUrl: targetUrl,
        synced: false,
        source: 'none',
        corsBlocked: true,
        message: `Could not reach telemetry endpoint (CORS/network blocked: ${msg.slice(0, 80)}). All buses remain Unverified.`,
        checkedAt,
        lastSyncedAt: lastLiveSyncedAt,
      });
    } finally {
      setIsSyncingPortal(false);
    }
  }, [portalSyncUrl, applyTelemetryEntries, lastLiveSyncedAt, fetchBongoIotLive]);

  const handleOpenPortalSync = useCallback(() => {
    setSelectedBusId(null);
    setActiveTab('fleet');
    setOpenSyncPanelSignal((s) => s + 1);
  }, []);

  const handleSelectBus = useCallback((bus: BusVehicle) => {
    setSelectedBusId(bus.id);
    setActiveTab('map');
  }, []);

  const handleReportSighting = useCallback((bus: BusVehicle) => {
    setSelectedBusId(null);
    setPreselectedReportBus(bus);
    setActiveTab('board');
  }, []);

  const handleAskAIWithPrompt = useCallback((prompt: string) => {
    setSelectedBusId(null);
    setAiInitialPrompt(prompt);
    setAiOpen(true);
  }, []);

  const handleSendChatMessage = useCallback(
    async (text: string) => {
      if (chatUsedCount >= DAILY_LIMIT || chatSending) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      };

      setChatMessages((prev) => [...prev, userMsg]);
      setChatSending(true);

      const now = Date.now();
      const fleetSnapshot = buses.map((b) => {
        const isReal = hasPlottableTelemetry(b, now);
        const distUser =
          isReal && userLocation && b.lat !== null && b.lng !== null
            ? haversineKm(b.lat, b.lng, userLocation.lat, userLocation.lng)
            : null;
        return {
          label: b.label,
          vehicleName: b.vehicleName,
          originLabel: b.originLabel,
          plateLabel: b.plateLabel,
          driverName: b.driverName,
          driverPhone: b.driverPhone,
          routeName: b.routeName,
          telemetrySource: b.telemetrySource,
          rawStatus: b.rawStatus,
          status: isReal ? b.status : 'Unknown',
          statusLabel: getStatusLabel(b, now),
          liveLocationText: b.liveLocationText,
          lastUpdated: b.lastUpdated,
          speedKmh: isReal ? b.speedKmh : null,
          distanceCampusKm: isReal ? b.distanceCampusKm : null,
          etaCampusMin: isReal ? b.etaCampusMin : null,
          distanceToUserKm: distUser,
        };
      });

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': clientIdRef.current,
          },
          body: JSON.stringify({
            message: text,
            fleetSnapshot,
            history: chatMessages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          }),
        });

        const data = await res.json();

        if (!res.ok) {
          if (typeof data?.used === 'number') {
            setChatUsedCount(Math.min(DAILY_LIMIT, data.used));
            saveLocalChatCount(data.used);
          }
          setChatMessages((prev) => [
            ...prev,
            {
              id: `e-${Date.now()}`,
              role: 'assistant',
              text: data?.error || 'Could not reach the AI Assistant. Please try again.',
              timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
              error: true,
            },
          ]);
          return;
        }

        const nextUsed = typeof data.used === 'number' ? data.used : chatUsedCount + 1;
        setChatUsedCount(Math.min(DAILY_LIMIT, nextUsed));
        saveLocalChatCount(nextUsed);

        setChatMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.reply,
            timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } catch {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: 'Network error while connecting to the AI Assistant. Please check your connection and try again.',
            timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
            error: true,
          },
        ]);
      } finally {
        setChatSending(false);
      }
    },
    [buses, userLocation, chatMessages, chatUsedCount, chatSending]
  );

  // Notice Board CRUD synced with server + localStorage + BroadcastChannel
  const syncNoticesLocally = (next: NoticeItem[]) => {
    setNotices(next);
    setLastSyncedAt(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
    try {
      localStorage.setItem(NOTICES_STORAGE_KEY, JSON.stringify(next));
      const ch = new BroadcastChannel('buft_notices_channel');
      ch.postMessage(next);
      ch.close();
    } catch {
      // ignore
    }
  };

  const handleAddNotice = async (payload: {
    title: string;
    content: string;
    category: NoticeCategory;
    author: string;
    authorEmail: string;
    authorIdNumber: string;
    imageDataUrl?: string;
    pinned?: boolean;
    isUserReport?: boolean;
    busId?: string;
    busLabel?: string;
    reportLocation?: string;
  }) => {
    const res = await fetch('/api/notices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not publish update.');
    if (Array.isArray(data.notices)) {
      syncNoticesLocally(data.notices);
    }
  };

  const handleUpdateNotice = async (
    id: string,
    payload: {
      title: string;
      content: string;
      category: NoticeCategory;
      author: string;
      authorEmail: string;
      authorIdNumber: string;
      imageDataUrl?: string;
      removeImage?: boolean;
      pinned?: boolean;
    }
  ) => {
    const res = await fetch(`/api/notices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not update notice.');
    if (Array.isArray(data.notices)) {
      syncNoticesLocally(data.notices);
    }
  };

  const handleDeleteNotice = async (id: string) => {
    const res = await fetch(`/api/notices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (res.ok && Array.isArray(data.notices)) {
      syncNoticesLocally(data.notices);
    }
  };

  const selectedBus = useMemo(
    () => buses.find((b) => b.id === selectedBusId) || null,
    [buses, selectedBusId]
  );

  const runningLiveCount = useMemo(
    () => buses.filter((b) => hasFreshTelemetry(b) && b.status === 'Active').length,
    [buses]
  );
  const connectedLiveCount = useMemo(
    () => buses.filter((b) => hasPlottableTelemetry(b)).length,
    [buses]
  );

  const navItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
    { id: 'map', label: 'Map', icon: <MapIcon className="w-5 h-5" /> },
    { id: 'fleet', label: 'Fleet', icon: <Bus className="w-5 h-5" /> },
    { id: 'routes', label: 'Routes', icon: <RouteIcon className="w-5 h-5" /> },
    { id: 'board', label: 'Black Board', icon: <ClipboardList className="w-5 h-5" /> },
  ];

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Top App Header */}
      {!dedicatedMode && (
        <header className="shrink-0 z-40 h-14 px-3.5 lg:px-6 bg-[#00875A] dark:bg-slate-900 text-white border-b border-emerald-700/30 dark:border-slate-800 flex items-center justify-between gap-4 pt-safe">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Bus className="w-5 h-5 text-white" />
            </div>
            <span className="text-[16px] font-extrabold tracking-tight whitespace-nowrap truncate">
              BUFT Bus Tracker
            </span>
          </div>

          <nav className="hidden lg:flex items-center gap-1" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[40px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-white/20 text-white'
                    : 'text-emerald-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="w-10 h-10 rounded-xl hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
              aria-label={soundEnabled ? 'Mute proximity alert chime' : 'Enable proximity alert chime'}
              title={soundEnabled ? 'Proximity alerts: Sound & Vibrate ON' : 'Proximity alerts muted'}
            >
              {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 opacity-75" />}
            </button>
            {activeTab !== 'map' && (
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="w-10 h-10 rounded-xl hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
                aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              >
                {darkMode ? <Sun className="w-5 h-5 text-amber-300" /> : <Moon className="w-5 h-5" />}
              </button>
            )}
          </div>
        </header>
      )}


      <main className="relative flex-1 min-h-0 flex overflow-hidden">
        {activeTab === 'map' && (
          <div className="flex-1 min-w-0 flex h-full">
            {!dedicatedMode && (
              <aside className="hidden lg:flex w-[340px] shrink-0 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 overflow-hidden">
                {/* Route Quick Filter */}
                <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Filter Reference Route
                    </span>
                    {activeRouteFilter && (
                      <button
                        type="button"
                        onClick={() => setActiveRouteFilter(null)}
                        className="text-[11px] font-semibold text-[#00875A] dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <X className="w-3 h-3" /> Clear
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto custom-scrollbar">
                    {BUS_ROUTES.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() =>
                          setActiveRouteFilter((prev) => (prev === r.id ? null : r.id))
                        }
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                          activeRouteFilter === r.id
                            ? 'bg-[#00875A] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {r.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Truthful Proximity / Telemetry Status */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5 space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-[#6B7280]" />
                        Nearby Live Buses ({nearbyBuses.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleOpenPortalSync}
                        className="text-[11px] font-semibold text-[#00875A] dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Portal Sync
                      </button>
                    </div>

                    {connectedLiveCount === 0 ? (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          Connecting BongoIoT live feed...
                        </p>
                      </div>
                    ) : runningLiveCount === 0 ? (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          {connectedLiveCount}/25 BongoIoT buses connected
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          No buses are actively running within the last 3 minutes right now.
                        </p>
                      </div>
                    ) : !userLocation ? (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 space-y-2">
                        <p>Enable device GPS to compute distance to live buses.</p>
                        <button
                          type="button"
                          onClick={handleLocateUser}
                          className="px-3 py-1.5 rounded-lg bg-[#00875A] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Enable Device GPS
                        </button>
                      </div>
                    ) : nearbyBuses.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
                        No verified active buses within 2 km of your GPS location.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {nearbyBuses.slice(0, 4).map(({ bus, distanceKm, etaMin }) => (
                          <button
                            key={bus.id}
                            type="button"
                            onClick={() => setSelectedBusId(bus.id)}
                            className={`w-full text-left p-2.5 rounded-xl border transition flex items-center gap-2.5 cursor-pointer ${
                              selectedBusId === bus.id
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-[#16A34A]'
                                : 'bg-slate-50 dark:bg-slate-800/60 border-transparent hover:border-slate-200 dark:hover:border-slate-700'
                            }`}
                          >
                            <span
                              className="w-9 h-9 rounded-lg text-white font-mono-num font-bold text-xs flex items-center justify-center shrink-0"
                              style={{ backgroundColor: getStatusColor(bus.status) }}
                            >
                              {bus.label}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {bus.vehicleName} · {bus.originLabel}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                {distanceKm.toFixed(1)} km · ~{etaMin} min away
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Portal Directory (Off-Map Buses) */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Track Live (Portal Links)
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('fleet')}
                        className="text-[11px] font-semibold text-[#00875A] dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        All {buses.length}
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                      {buses
                        .filter((b) => !hasPlottableTelemetry(b) || b.status !== 'Active')
                        .filter((b) => !activeRouteFilter || b.routeId === activeRouteFilter)
                        .slice(0, 8)
                        .map((b) => {
                          const isLiveStopped = hasPlottableTelemetry(b) && b.status === 'Inactive';
                          const colorHex = getStatusColor(isLiveStopped ? 'Inactive' : 'Unknown');
                          return (
                            <div
                              key={b.id}
                              className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: colorHex }}
                                />
                                <div className="min-w-0">
                                  <div className="text-[11.5px] font-bold text-slate-900 dark:text-white truncate">
                                    {b.vehicleName} · {b.originLabel}
                                  </div>
                                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                    {b.driverName} · {isLiveStopped ? 'Stopped (Live)' : 'Pending Link Sync'}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setLiveModalBus(b)}
                                className="shrink-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-[#00875A] dark:text-emerald-400 inline-flex items-center gap-1 hover:border-[#00875A] transition cursor-pointer"
                                title={`Open Live BongoIoT — ${b.vehicleName}`}
                              >
                                <ExternalLink className="w-2.5 h-2.5" />
                                Live Map
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  {/* Quick Updates & Crowd Reports Widget */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Black Board
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('board')}
                        className="text-[11px] font-semibold text-[#EA580C] hover:underline cursor-pointer"
                      >
                        Report Sighting
                      </button>
                    </div>
                    <div className="space-y-2">
                      {notices.slice(0, 3).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => setActiveTab('board')}
                          className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-orange-50 dark:hover:bg-orange-950/30 transition cursor-pointer"
                        >
                          <div className="text-[10.5px] font-semibold text-[#EA580C]">
                            {n.isUserReport || n.category === 'Sighting'
                              ? 'User Report (Unverified)'
                              : n.category}
                          </div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white line-clamp-1">
                            {n.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bangla line-clamp-2 mt-0.5">
                            {n.content}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </aside>
            )}

            <div className="relative flex-1 min-w-0 h-full">
              <CampusMap
                buses={buses}
                selectedBusId={selectedBusId}
                onSelectBus={(bus) => setSelectedBusId(bus.id)}
                userLocation={userLocation}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((d) => !d)}
                onRefresh={() => fetchBongoIotLive(true)}
                onOpenPortalSync={handleOpenPortalSync}
                onOpenSyncStatus={() => setSyncDrawerOpen(true)}
                onLocateUser={handleLocateUser}
                isLocating={isLocating}
                isRefreshing={isSyncingPortal}
                lastLiveSyncedAt={lastLiveSyncedAt}
                dedicatedMode={dedicatedMode}
                onToggleDedicatedMode={() => setDedicatedMode((m) => !m)}
                activeRouteFilter={activeRouteFilter}
                showProximityRing
              />

              {activeRouteFilter && !dedicatedMode && (
                <button
                  type="button"
                  onClick={() => setActiveRouteFilter(null)}
                  className="lg:hidden absolute top-[72px] left-3 z-[450] min-h-[36px] px-3 rounded-full bg-white/95 dark:bg-slate-900/95 shadow-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#00875A] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Filtered Route</span>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'fleet' && (
          <div className="flex-1 min-w-0 h-full">
            <FleetView
              buses={buses}
              userLocation={userLocation}
              onTrackBus={handleSelectBus}
              onAskAI={handleAskAIWithPrompt}
              onReportSighting={handleReportSighting}
              portalSyncUrl={portalSyncUrl}
              onChangePortalSyncUrl={setPortalSyncUrl}
              portalSyncStatus={portalSyncStatus}
              lastLiveSyncedAt={lastLiveSyncedAt}
              portalCookieConfigured={portalCookieConfigured}
              isSyncingPortal={isSyncingPortal}
              onSyncPortal={handleSyncPortal}
              onSyncSingleBus={handleSyncSingleBus}
              onOpenLiveModal={(bus) => setLiveModalBus(bus)}
              openSyncPanelSignal={openSyncPanelSignal}
            />
          </div>
        )}

        {activeTab === 'routes' && (
          <div className="flex-1 min-w-0 h-full">
            <RoutesView
              buses={buses}
              onShowRouteOnMap={(routeId) => {
                setActiveRouteFilter(routeId);
                setSelectedBusId(null);
                setActiveTab('map');
              }}
            />
          </div>
        )}

        {activeTab === 'board' && (
          <div className="flex-1 min-w-0 h-full">
            <NoticeBoardView
              notices={notices}
              buses={buses}
              lastSyncedAt={lastSyncedAt}
              preselectedReportBus={preselectedReportBus}
              onClearPreselectedBus={() => setPreselectedReportBus(null)}
              onAddNotice={handleAddNotice}
              onUpdateNotice={handleUpdateNotice}
              onDeleteNotice={handleDeleteNotice}
            />
          </div>
        )}
      </main>

      <ProximityAlertBanner
        alert={proximityAlert}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        notifPermission={notifPermission}
        onRequestNotifPermission={handleRequestNotifPermission}
        onDismiss={() => {
          if (proximityAlert) {
            setDismissedBusAlerts((prev) => ({ ...prev, [proximityAlert.busId]: Date.now() }));
          }
          setProximityAlert(null);
        }}
        onViewBus={(busId) => {
          setSelectedBusId(busId);
          setActiveTab('map');
          setProximityAlert(null);
        }}
      />

      {activeTab === 'map' && (
        <BusBottomSheet
          bus={selectedBus}
          userLocation={userLocation}
          onClose={() => setSelectedBusId(null)}
          onAskAI={handleAskAIWithPrompt}
          onReportSighting={handleReportSighting}
          onOpenLiveModal={(bus) => setLiveModalBus(bus)}
        />
      )}

      {!aiOpen && !selectedBus && (
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          className={`fixed z-[620] right-3 lg:right-6 ${
            dedicatedMode ? 'bottom-5' : 'bottom-[78px] lg:bottom-6'
          } ai-fab-glow min-h-[50px] px-4 rounded-full bg-[#00875A] hover:bg-[#006B47] text-white font-bold text-[13px] flex items-center gap-2 active:scale-95 transition cursor-pointer border-2 border-white/80 dark:border-slate-800`}
          aria-label="Open Ask AI"
        >
          <Sparkles className="w-4 h-4 text-orange-200 shrink-0" />
          <span className="whitespace-nowrap">Ask AI</span>
        </button>
      )}

      {!dedicatedMode && (
        <footer className="hidden lg:flex shrink-0 py-1 px-3 bg-white/95 dark:bg-slate-900/95 border-t border-slate-200/60 dark:border-slate-800/80 items-center justify-center">
          <p className="text-[11px] leading-none text-slate-500 dark:text-slate-400 whitespace-nowrap">
            By Sazzadul Kader • Visitors:{' '}
            <span className="font-mono-num">
              {visitorCount !== null ? visitorCount.toLocaleString() : '—'}
            </span>
          </p>
        </footer>
      )}

      {!dedicatedMode && (
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-[600] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
          aria-label="Bottom navigation"
        >
          <div className="grid grid-cols-4 h-14 items-center">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id !== 'map') setSelectedBusId(null);
                  }}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                    active
                      ? 'text-[#00875A] dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`px-4 py-0.5 rounded-full transition-colors ${
                      active ? 'bg-emerald-100 dark:bg-emerald-950/60' : ''
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="text-[10.5px] font-semibold tracking-tight leading-none">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="px-2 pb-1 pt-0.5 flex items-center justify-center">
            <p className="text-[11px] leading-none text-slate-500 dark:text-slate-400 whitespace-nowrap">
              By Sazzadul Kader • Visitors:{' '}
              <span className="font-mono-num">
                {visitorCount !== null ? visitorCount.toLocaleString() : '—'}
              </span>
            </p>
          </div>
        </nav>
      )}

      <AIAssistantSheet
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        messages={chatMessages}
        usedCount={chatUsedCount}
        sending={chatSending}
        onSendMessage={handleSendChatMessage}
        initialPrompt={aiInitialPrompt}
        onClearInitialPrompt={() => setAiInitialPrompt(null)}
      />

      <BongoIotModal
        bus={liveModalBus ? buses.find((b) => b.id === liveModalBus.id) || liveModalBus : null}
        onClose={() => setLiveModalBus(null)}
        onRetrySync={handleRetrySingleBus}
      />

      <SyncStatusDrawer
        open={syncDrawerOpen}
        onClose={() => setSyncDrawerOpen(false)}
        buses={buses}
        proxyEndpoint={BONGOIOT_PROXY_URL}
        lastLiveSyncedAt={lastLiveSyncedAt}
        lastError={syncLastError}
        isSyncing={isSyncingPortal}
        onRetryAll={() => {
          fetchBongoIotLive(true);
        }}
        onRetryOne={handleRetrySingleBus}
        onOpenLiveModal={(bus) => {
          setSyncDrawerOpen(false);
          setLiveModalBus(bus);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
