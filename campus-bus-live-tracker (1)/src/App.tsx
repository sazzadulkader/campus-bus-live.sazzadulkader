import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BusFront,
  Clock,
  ExternalLink,
  History,
  Map as MapIcon,
  MapPin,
  MessageSquareHeart,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { BlackboardPhotoCard } from './components/BlackboardPhotoCard';
import { BuftAnnouncementTicker } from './components/BuftAnnouncementTicker';
import { BusCard } from './components/BusCard';
import { CombinedFleetMap } from './components/CombinedFleetMap';
import { FeedbackModal } from './components/FeedbackModal';
import { FullScreenBusModal } from './components/FullScreenBusModal';
import { LocateBusModal } from './components/LocateBusModal';
import { ReportIssueModal } from './components/ReportIssueModal';
import { StatusEmojiAnimated } from './components/StatusEmojiAnimated';
import { TodayBoardBanner } from './components/TodayBoardBanner';
import { UpdateBoardModal } from './components/UpdateBoardModal';
import {
  APP_CONFIG,
  BUS_LIST,
  type BusConfig,
  type BusStatus,
} from './config/busConfig';
import { PICKUP_LANDMARKS } from './config/pickupPoints';
import { useGeolocation } from './hooks/useGeolocation';
import {
  calculateDistanceKm,
  formatDistanceLabel,
  formatRelativeTime,
  getBusAvailabilityState,
  type BlackboardPhotoPayload,
  type BusAvailabilityState,
  type BoardRoutesPayload,
  type BusBoardEntry,
  type LiveBusTelemetry,
  type RecentlySeenEntry,
} from './types/bus';

type ThemeMode = 'light' | 'dark';
type AnimationMode = 'high' | 'subtle' | 'off';
type StatusFilter = 'all' | 'active' | 'inactive' | 'unknown' | 'recent';
type ActiveTab = 'buses' | 'map';
type ManualStatusMap = Record<number, BusStatus>;

const THEME_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_theme`;
const ANIMATION_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_animation_mode`;
const MANUAL_STATUS_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_manual_statuses`;
const RECENTLY_SEEN_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_recently_seen`;
const VISIT_COUNTED_SESSION_KEY = `${APP_CONFIG.storageKeyPrefix}_visit_counted`;
const BOARD_LOCAL_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_board_local_v1`;
const MAX_RECENTLY_SEEN = 10;

function getInitialLocalBoardOverrides(): Record<number, BusBoardEntry> {
  try {
    const raw = window.localStorage.getItem(BOARD_LOCAL_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, Partial<BusBoardEntry>>;
    const clean: Record<number, BusBoardEntry> = {};
    for (const [key, item] of Object.entries(parsed)) {
      const id = Number(key);
      if (
        Number.isInteger(id) &&
        id >= 1 &&
        id <= 25 &&
        typeof item?.destination === 'string' &&
        item.destination.trim().length > 0 &&
        typeof item?.updatedAt === 'number' &&
        Number.isFinite(item.updatedAt)
      ) {
        clean[id] = {
          busId: id,
          destination: item.destination.trim(),
          ...(typeof item.note === 'string' && item.note.trim()
            ? { note: item.note.trim() }
            : {}),
          updatedAt: item.updatedAt,
          source: 'local',
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

const STATUS_SORT_PRIORITY: Record<BusAvailabilityState, number> = {
  active: 0,
  unknown: 1,
  inactive: 2,
};

function getInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
  return APP_CONFIG.defaultTheme;
}

function getInitialAnimationMode(): AnimationMode {
  try {
    const saved = window.localStorage.getItem(ANIMATION_STORAGE_KEY);
    if (saved === 'high' || saved === 'subtle' || saved === 'off') {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
  return 'high';
}

function getInitialManualStatuses(): ManualStatusMap {
  try {
    const raw = window.localStorage.getItem(MANUAL_STATUS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: ManualStatusMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const idNum = Number(k);
      if (
        Number.isInteger(idNum) &&
        (v === 'active' || v === 'inactive' || v === 'unknown')
      ) {
        clean[idNum] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function getInitialRecentlySeen(): RecentlySeenEntry[] {
  const validIds = new Set(BUS_LIST.map((b) => b.id));
  const entries: RecentlySeenEntry[] = [];
  let hasStoredKey = false;

  try {
    const raw = window.localStorage.getItem(RECENTLY_SEEN_STORAGE_KEY);
    if (raw !== null) {
      hasStoredKey = true;
      const parsed = JSON.parse(raw) as Array<Partial<RecentlySeenEntry>>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            typeof item?.busId === 'number' &&
            validIds.has(item.busId) &&
            typeof item?.lastSeenAt === 'number' &&
            Number.isFinite(item.lastSeenAt)
          ) {
            entries.push({
              busId: item.busId,
              lastSeenAt: item.lastSeenAt,
              source: item.source === 'preset' ? 'preset' : 'device',
            });
          }
        }
      }
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }

  // Merge any optional pre-seeded lastSeenAt metadata in BUS_LIST on first load
  if (!hasStoredKey) {
    for (const bus of BUS_LIST) {
      if (typeof bus.lastSeenAt === 'number' && Number.isFinite(bus.lastSeenAt)) {
        entries.push({
          busId: bus.id,
          lastSeenAt: bus.lastSeenAt,
          source: 'preset',
        });
      }
    }
  }

  const deduped = new Map<number, RecentlySeenEntry>();
  for (const entry of entries) {
    const prev = deduped.get(entry.busId);
    if (!prev || entry.lastSeenAt > prev.lastSeenAt) {
      deduped.set(entry.busId, entry);
    }
  }

  return Array.from(deduped.values())
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
    .slice(0, MAX_RECENTLY_SEEN);
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [animationMode, setAnimationMode] = useState<AnimationMode>(
    getInitialAnimationMode
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [globalRefreshTick, setGlobalRefreshTick] = useState(0);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [expandedBus, setExpandedBus] = useState<BusConfig | null>(null);
  const [locatingBus, setLocatingBus] = useState<BusConfig | null>(null);
  const [manualStatuses, setManualStatuses] = useState<ManualStatusMap>(getInitialManualStatuses);
  const [isEditStatusMode, setIsEditStatusMode] = useState(false);
  const [recentlySeen, setRecentlySeen] = useState<RecentlySeenEntry[]>(getInitialRecentlySeen);
  const [highlightedBusId, setHighlightedBusId] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [visitorCount, setVisitorCount] = useState<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const visitSentRef = useRef(false);

  // Verified live feed status map fetched from /api/bus-locations
  const [telemetryMap, setTelemetryMap] = useState<Record<string, LiveBusTelemetry>>({});
  const [isCheckingStatus, setIsCheckingStatus] = useState(true);
  const [statusCheckedOnce, setStatusCheckedOnce] = useState(false);

  // Shared "Today's Board Route" state (Google Sheets + PIN-protected backend + local-only fallback)
  const [boardPayload, setBoardPayload] = useState<BoardRoutesPayload | null>(null);
  const [isBoardRefreshing, setIsBoardRefreshing] = useState(false);
  const [isBoardModalOpen, setIsBoardModalOpen] = useState(false);
  const [localBoardOverrides, setLocalBoardOverrides] = useState<Record<number, BusBoardEntry>>(
    getInitialLocalBoardOverrides
  );

  // Student features state: tabs, pickup point filter, blackboard photo, reports & feedback
  const [activeTab, setActiveTab] = useState<ActiveTab>('buses');
  const [selectedPickup, setSelectedPickup] = useState<string>('all');
  const [blackboardPhoto, setBlackboardPhoto] = useState<BlackboardPhotoPayload | null>(null);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportBusId, setReportBusId] = useState<number | null>(null);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  const geolocation = useGeolocation(true);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ANIMATION_STORAGE_KEY, animationMode);
    } catch {
      // Ignore storage errors
    }
  }, [animationMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        MANUAL_STATUS_STORAGE_KEY,
        JSON.stringify(manualStatuses)
      );
    } catch {
      // Ignore storage errors
    }
  }, [manualStatuses]);

  const handleSetManualStatus = useCallback(
    (busId: number, status: BusStatus | null) => {
      setManualStatuses((prev) => {
        const next = { ...prev };
        if (status === null) {
          delete next[busId];
        } else {
          next[busId] = status;
        }
        return next;
      });
    },
    []
  );

  const handleResetAllManualStatuses = useCallback(() => {
    setManualStatuses({});
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        RECENTLY_SEEN_STORAGE_KEY,
        JSON.stringify(recentlySeen)
      );
    } catch {
      // Ignore storage errors
    }
  }, [recentlySeen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        BOARD_LOCAL_STORAGE_KEY,
        JSON.stringify(localBoardOverrides)
      );
    } catch {
      // Ignore storage errors
    }
  }, [localBoardOverrides]);

  const fetchBoardRoutes = useCallback(async (forceRefresh = false) => {
    setIsBoardRefreshing(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);
    try {
      const endpoint = forceRefresh
        ? '/api/board-routes?refresh=1'
        : '/api/board-routes';
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) {
        return;
      }
      const data = (await res.json()) as BoardRoutesPayload;
      if (data && Array.isArray(data.entries)) {
        setBoardPayload(data);
      }
    } catch {
      // Keep previous board state or static fallback when unreachable
    } finally {
      window.clearTimeout(timeoutId);
      setIsBoardRefreshing(false);
    }
  }, []);

  const fetchBlackboardPhoto = useCallback(async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch('/api/blackboard', { signal: controller.signal });
      if (!res.ok) {
        return;
      }
      const data = (await res.json()) as BlackboardPhotoPayload;
      if (data && typeof data === 'object') {
        setBlackboardPhoto(data);
      }
    } catch {
      // Keep previous blackboard state if unreachable
    } finally {
      window.clearTimeout(timeoutId);
    }
  }, []);

  useEffect(() => {
    void fetchBoardRoutes(false);
    void fetchBlackboardPhoto();
    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchBoardRoutes(false);
      }
    }, 60000);
    return () => window.clearInterval(intervalId);
  }, [fetchBoardRoutes, fetchBlackboardPhoto]);

  const handleSaveLocalBoardOverride = useCallback(
    (entry: { busId: number; destination: string; note?: string }) => {
      const now = Date.now();
      setNowTick(now);
      setLocalBoardOverrides((prev) => ({
        ...prev,
        [entry.busId]: {
          busId: entry.busId,
          destination: entry.destination,
          ...(entry.note ? { note: entry.note } : {}),
          updatedAt: now,
          source: 'local',
        },
      }));
    },
    []
  );

  const handleClearLocalBoardOverride = useCallback((busId: number) => {
    setLocalBoardOverrides((prev) => {
      if (!prev[busId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[busId];
      return next;
    });
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleRecordSeen = useCallback((busId: number) => {
    const now = Date.now();
    setNowTick(now);
    setRecentlySeen((prev) => {
      const next: RecentlySeenEntry[] = [
        { busId, lastSeenAt: now, source: 'device' },
        ...prev.filter((entry) => entry.busId !== busId),
      ];
      return next.slice(0, MAX_RECENTLY_SEEN);
    });
  }, []);

  const handleClearRecentlySeen = useCallback(() => {
    setRecentlySeen([]);
    setStatusFilter((prev) => (prev === 'recent' ? 'all' : prev));
  }, []);

  const handleSelectRecentChip = useCallback((busId: number) => {
    setActiveTab('buses');
    setStatusFilter((prev) => (prev === 'recent' || prev === 'all' ? prev : 'all'));
    setSearchQuery('');
    setHighlightedBusId(busId);

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedBusId((curr) => (curr === busId ? null : curr));
    }, 2400);

    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = document.getElementById(`bus-card-${busId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    });
  }, []);

  const fetchLiveStatuses = useCallback(async (forceRefresh = false) => {
    setIsCheckingStatus(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 14000);

    try {
      const endpoint = forceRefresh
        ? '/api/bus-locations?refresh=1'
        : '/api/bus-locations';
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Status check failed (${res.status})`);
      }
      const data = (await res.json()) as {
        buses?: LiveBusTelemetry[];
        fetchedAt?: number;
      };
      if (Array.isArray(data.buses)) {
        const nextMap: Record<string, LiveBusTelemetry> = {};
        for (const item of data.buses) {
          nextMap[item.id] = item;
        }
        setTelemetryMap(nextMap);
      }
      setStatusCheckedOnce(true);
    } catch {
      // Leave unverified state when backend status check is unreachable
    } finally {
      window.clearTimeout(timeoutId);
      setIsCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchLiveStatuses(false);
    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void fetchLiveStatuses(false);
      }
    }, 18000);
    return () => window.clearInterval(intervalId);
  }, [fetchLiveStatuses]);

  useEffect(() => {
    if (visitSentRef.current) {
      return;
    }
    visitSentRef.current = true;

    let alreadyCounted = false;
    try {
      alreadyCounted = window.sessionStorage.getItem(VISIT_COUNTED_SESSION_KEY) === '1';
    } catch {
      // Ignore storage errors in restricted WebViews
    }

    const method = alreadyCounted ? 'GET' : 'POST';
    fetch('/api/visitors', { method })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { count?: unknown } | null) => {
        if (typeof data?.count === 'number' && Number.isFinite(data.count)) {
          setVisitorCount(data.count);
          if (!alreadyCounted) {
            try {
              window.sessionStorage.setItem(VISIT_COUNTED_SESSION_KEY, '1');
            } catch {
              // Ignore storage errors
            }
          }
        }
      })
      .catch(() => {
        // Leave hidden if visitor counter endpoint is unreachable
      });
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleCycleAnimationMode = useCallback(() => {
    setAnimationMode((prev) =>
      prev === 'high' ? 'subtle' : prev === 'subtle' ? 'off' : 'high'
    );
  }, []);

  const handleRefreshAll = useCallback(() => {
    setGlobalRefreshTick((tick) => tick + 1);
    setIsRefreshingAll(true);
    void fetchLiveStatuses(true).finally(() => {
      window.setTimeout(() => {
        setIsRefreshingAll(false);
      }, 300);
    });
  }, [fetchLiveStatuses]);

  const summaryCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let unknown = 0;

    for (const bus of BUS_LIST) {
      const state = getBusAvailabilityState(
        bus,
        manualStatuses[bus.id] ?? null,
        telemetryMap[String(bus.id)]
      );
      if (state === 'active') {
        active++;
      } else if (state === 'inactive') {
        inactive++;
      } else {
        unknown++;
      }
    }

    return {
      total: BUS_LIST.length,
      active,
      inactive,
      unknown,
    };
  }, [manualStatuses, telemetryMap]);

  const manualOverrideCount = Object.keys(manualStatuses).length;

  const recentlySeenMap = useMemo(() => {
    const map: Record<number, RecentlySeenEntry> = {};
    for (const entry of recentlySeen) {
      map[entry.busId] = entry;
    }
    return map;
  }, [recentlySeen]);

  const busById = useMemo(() => {
    const map: Record<number, BusConfig> = {};
    for (const bus of BUS_LIST) {
      map[bus.id] = bus;
    }
    return map;
  }, []);

  const boardMap = useMemo(() => {
    const map: Record<number, BusBoardEntry> = {};

    // 1. Static BUS_LIST default route fallback
    for (const bus of BUS_LIST) {
      if (bus.defaultRoute && bus.defaultRoute.trim()) {
        map[bus.id] = {
          busId: bus.id,
          destination: bus.defaultRoute.trim(),
          updatedAt: 0,
          source: 'default',
        };
      }
    }

    // 2. Shared server entries (Google Sheets + PIN-protected backend overrides)
    if (boardPayload?.entries) {
      for (const entry of boardPayload.entries) {
        if (entry.destination && entry.destination.trim()) {
          map[entry.busId] = entry;
        }
      }
    }

    // 3. Explicit device-local fallback edits
    for (const entry of Object.values(localBoardOverrides)) {
      if (entry.destination && entry.destination.trim()) {
        map[entry.busId] = entry;
      }
    }

    return map;
  }, [boardPayload, localBoardOverrides]);

  const boardSummary = useMemo(() => {
    let postedCount = 0;
    let lastUpdatedAt: number | null = boardPayload?.lastUpdatedAt ?? null;
    for (const entry of Object.values(boardMap)) {
      if (entry.source !== 'default' && entry.destination.trim()) {
        postedCount++;
        if (lastUpdatedAt === null || entry.updatedAt > lastUpdatedAt) {
          lastUpdatedAt = entry.updatedAt;
        }
      }
    }
    return {
      postedCount,
      lastUpdatedAt,
      hasLocalOverrides: Object.keys(localBoardOverrides).length > 0,
    };
  }, [boardMap, boardPayload, localBoardOverrides]);

  const pickupOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string }> = [];

    for (const landmark of PICKUP_LANDMARKS) {
      const key = landmark.label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        options.push({ value: landmark.label, label: landmark.label });
      }
    }

    const addCustom = (rawList: string[] | undefined) => {
      if (!rawList) {
        return;
      }
      for (const item of rawList) {
        const clean = item.trim();
        if (!clean) {
          continue;
        }
        const key = clean.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          options.push({ value: clean, label: clean });
        }
      }
    };

    for (const bus of BUS_LIST) {
      addCustom(bus.pickupPoints);
      addCustom(boardMap[bus.id]?.pickupPoints);
    }

    return options;
  }, [boardMap]);

  const nearestBusInfo = useMemo(() => {
    const coords = geolocation.coords;
    if (!coords) {
      return null;
    }
    let bestBusId: number | null = null;
    let bestDistanceKm = Infinity;

    for (const bus of BUS_LIST) {
      const telemetry = telemetryMap[String(bus.id)];
      const boardEntry = boardMap[bus.id];
      const lat = telemetry?.latitude ?? boardEntry?.lat ?? bus.lat ?? null;
      const lng = telemetry?.longitude ?? boardEntry?.lng ?? bus.lng ?? null;

      if (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
        const distKm = calculateDistanceKm(
          coords.latitude,
          coords.longitude,
          lat,
          lng
        );
        if (distKm < bestDistanceKm) {
          bestDistanceKm = distKm;
          bestBusId = bus.id;
        }
      }
    }

    if (bestBusId === null || !Number.isFinite(bestDistanceKm)) {
      return null;
    }

    return {
      busId: bestBusId,
      distanceLabel: formatDistanceLabel(bestDistanceKm),
    };
  }, [boardMap, geolocation.coords, telemetryMap]);

  const filteredBuses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const pickupTerm = selectedPickup !== 'all' ? selectedPickup.trim().toLowerCase() : '';
    const selectedLandmark = pickupTerm
      ? PICKUP_LANDMARKS.find(
          (l) =>
            l.label.toLowerCase() === pickupTerm ||
            l.id.toLowerCase() === pickupTerm ||
            l.aliases.some((a) => a.toLowerCase() === pickupTerm)
        )
      : undefined;
    const pickupNeedles = pickupTerm
      ? selectedLandmark
        ? [selectedLandmark.label.toLowerCase(), ...selectedLandmark.aliases.map((a) => a.toLowerCase())]
        : [pickupTerm]
      : [];

    const matched: Array<{ bus: BusConfig; state: BusAvailabilityState }> = [];

    for (const bus of BUS_LIST) {
      const telemetry = telemetryMap[String(bus.id)];
      const boardEntry = boardMap[bus.id];
      const state = getBusAvailabilityState(
        bus,
        manualStatuses[bus.id] ?? null,
        telemetry
      );

      if (statusFilter === 'active' && state !== 'active') {
        continue;
      }
      if (statusFilter === 'inactive' && state !== 'inactive') {
        continue;
      }
      if (statusFilter === 'unknown' && state !== 'unknown') {
        continue;
      }
      if (statusFilter === 'recent' && !recentlySeenMap[bus.id]) {
        continue;
      }

      if (pickupNeedles.length > 0) {
        const haystack = [
          ...(bus.pickupPoints ?? []),
          ...(boardEntry?.pickupPoints ?? []),
          boardEntry?.routePath ?? '',
          bus.routePath ?? '',
          boardEntry?.destination ?? '',
          bus.defaultRoute ?? '',
          boardEntry?.note ?? '',
          telemetry?.location ?? '',
        ]
          .join(' ')
          .toLowerCase();

        const matchesPickup = pickupNeedles.some((needle) => haystack.includes(needle));
        if (!matchesPickup) {
          continue;
        }
      }

      if (query) {
        const paddedId = String(bus.id).padStart(2, '0');
        const vehicleMatch = telemetry?.vehicleNo?.toLowerCase().includes(query) ?? false;
        const locationMatch = telemetry?.location?.toLowerCase().includes(query) ?? false;
        const boardMatch =
          (boardEntry?.destination?.toLowerCase().includes(query) ?? false) ||
          (boardEntry?.note?.toLowerCase().includes(query) ?? false) ||
          (boardEntry?.routePath?.toLowerCase().includes(query) ?? false) ||
          (boardEntry?.pickupPoints?.some((p) => p.toLowerCase().includes(query)) ?? false) ||
          (boardEntry?.driverName?.toLowerCase().includes(query) ?? false);
        const configMatch =
          (bus.routePath?.toLowerCase().includes(query) ?? false) ||
          (bus.pickupPoints?.some((p) => p.toLowerCase().includes(query)) ?? false) ||
          (bus.driverName?.toLowerCase().includes(query) ?? false);
        const matchesQuery =
          bus.name.toLowerCase().includes(query) ||
          paddedId.includes(query) ||
          vehicleMatch ||
          locationMatch ||
          boardMatch ||
          configMatch;

        if (!matchesQuery) {
          continue;
        }
      }

      matched.push({ bus, state });
    }

    matched.sort((a, b) => {
      // Pin the physically closest bus (when coordinates exist) at the very top
      if (nearestBusInfo) {
        const aIsNearest = a.bus.id === nearestBusInfo.busId;
        const bIsNearest = b.bus.id === nearestBusInfo.busId;
        if (aIsNearest !== bIsNearest) {
          return aIsNearest ? -1 : 1;
        }
      }
      const priorityDiff =
        STATUS_SORT_PRIORITY[a.state] - STATUS_SORT_PRIORITY[b.state];
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      return a.bus.id - b.bus.id;
    });

    return matched.map((entry) => entry.bus);
  }, [
    boardMap,
    manualStatuses,
    nearestBusInfo,
    recentlySeenMap,
    searchQuery,
    selectedPickup,
    statusFilter,
    telemetryMap,
  ]);

  const animationLabel =
    animationMode === 'high'
      ? 'High'
      : animationMode === 'subtle'
      ? 'Subtle'
      : 'Off';

  return (
    <div
      data-motion={animationMode}
      className="relative min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 dark:bg-slate-950 dark:text-slate-100 pb-safe md:pb-6 overflow-x-hidden"
    >
      {/* Slowly Changing Blue & Green Ambient Background over Ice-Blue / Off-White Canvas */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden z-0 bg-gradient-to-b from-[#F0F9FF] via-[#F8FAFC] to-[#F0F9FF] dark:from-slate-950 dark:via-slate-950 dark:to-slate-950"
        aria-hidden="true"
      >
        <div
          className="fluent-bg-layer-1 absolute -inset-[20%] bg-[radial-gradient(circle_at_22%_24%,rgba(2,132,199,0.14),transparent_48%),radial-gradient(circle_at_78%_72%,rgba(37,99,235,0.12),transparent_52%)] dark:bg-[radial-gradient(circle_at_22%_24%,rgba(2,132,199,0.2),transparent_48%),radial-gradient(circle_at_78%_72%,rgba(37,99,235,0.18),transparent_52%)]"
        />
        <div
          className="fluent-bg-layer-2 absolute -inset-[20%] bg-[radial-gradient(circle_at_76%_22%,rgba(16,185,129,0.15),transparent_48%),radial-gradient(circle_at_26%_78%,rgba(22,163,74,0.12),transparent_50%)] dark:bg-[radial-gradient(circle_at_76%_22%,rgba(16,185,129,0.18),transparent_48%),radial-gradient(circle_at_26%_78%,rgba(22,163,74,0.15),transparent_50%)]"
        />
        <div
          className="fluent-bg-layer-3 absolute -inset-[20%] bg-[radial-gradient(circle_at_50%_46%,rgba(14,165,233,0.10),transparent_54%)] dark:bg-[radial-gradient(circle_at_50%_46%,rgba(16,185,129,0.12),transparent_54%)]"
        />
      </div>

      {/* Live BUFT Announcements & News Ticker Bar */}
      <BuftAnnouncementTicker />

      {/* Crisp White Sticky Top Header */}
      <header className="sticky top-[calc(2rem+env(safe-area-inset-top,0px))] sm:top-[calc(2.25rem+env(safe-area-inset-top,0px))] print:top-0 print:pt-safe z-30 bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border-b border-[#E2E8F0] dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-13 sm:h-14 px-2.5 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-br from-[#0284C7] to-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
              <BusFront className="w-4 h-4" />
            </div>
            <h1 className="text-[14px] min-[375px]:text-[15px] sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              {APP_CONFIG.appTitle}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={APP_CONFIG.officialBusWebsiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open official university bus website"
              title="Official University Bus Website"
              className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-[#0284C7] dark:text-sky-300 text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">University Bus Site</span>
              <span className="hidden sm:inline lg:hidden">BUFT Site</span>
            </a>

            <button
              type="button"
              onClick={handleCycleAnimationMode}
              aria-label={`Animation intensity: ${animationLabel}. Tap to switch between High, Subtle, and Off.`}
              title={`Animation: ${animationLabel} (tap to cycle High / Subtle / Off)`}
              className={`min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-xl border text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-all whitespace-nowrap shrink-0 ${
                animationMode === 'high'
                  ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-[#16A34A] dark:text-emerald-300'
                  : animationMode === 'subtle'
                  ? 'border-sky-200 dark:border-sky-800 bg-[#F0F9FF] dark:bg-sky-950/40 text-[#0284C7] dark:text-sky-300'
                  : 'border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Animation: {animationLabel}</span>
              <span className="md:hidden">{animationLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleRefreshAll}
              aria-label="Verify live status and refresh active embeds"
              title="Refresh live bus status"
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:px-3.5 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap shrink-0 shadow-xs"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  isRefreshingAll || isCheckingStatus ? 'animate-spin' : ''
                }`}
              />
              <span className="hidden min-[480px]:inline">Refresh All</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-2.5 sm:px-6 pt-3 sm:pt-5 space-y-3 sm:space-y-4">
        {/* Primary Navigation Tabs + Community Quick Actions */}
        <section
          aria-label="Tracker navigation and student actions"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <div
            role="tablist"
            aria-label="View mode"
            className="inline-flex items-center p-1 rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'buses'}
              onClick={() => setActiveTab('buses')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'buses'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-[#F0F9FF] dark:hover:bg-slate-800'
              }`}
            >
              <BusFront className="w-3.5 h-3.5 shrink-0" />
              <span>Buses ({BUS_LIST.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'map'}
              onClick={() => setActiveTab('map')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'map'
                  ? 'bg-[#16A34A] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-800'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5 shrink-0" />
              <span>My Location</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setReportBusId(null);
                setIsReportOpen(true);
              }}
              className="min-h-[38px] px-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Report Issue</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFeedbackOpen(true)}
              className="min-h-[38px] px-3 rounded-xl border border-sky-200 dark:border-sky-900/60 bg-[#F0F9FF] dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 text-[#0284C7] dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <MessageSquareHeart className="w-3.5 h-3.5 shrink-0" />
              <span>Feedback</span>
            </button>
          </div>
        </section>

        {/* Search & Pickup Location Point Selector */}
        {activeTab === 'buses' && (
          <section
            aria-label="Search buses and select pickup point"
            className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-2.5 sm:p-4 shadow-xs"
          >
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search bus, destination, road, driver, or area..."
                  aria-label="Search bus, destination, road, driver, or area"
                  className="w-full min-h-[44px] pl-9 pr-10 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[13px] sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/35 focus:border-[#0284C7] transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:w-64 shrink-0">
                <div className="relative flex-1 min-w-0">
                  <MapPin className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={selectedPickup}
                    onChange={(e) => setSelectedPickup(e.target.value)}
                    aria-label="Filter by pickup location point"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[13px] sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#16A34A]/35 focus:border-[#16A34A] transition-colors"
                  >
                    <option value="all">All Pickup Points</option>
                    {pickupOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                {selectedPickup !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedPickup('all')}
                    aria-label="Clear pickup point filter"
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Active / Inactive / Unknown Summary Bar + Filter Pills + Edit Mode */}
        <section
          aria-label="Fleet availability summary and filter"
          className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-3 sm:p-4 space-y-2.5 shadow-xs"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Live Counters */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
                <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums whitespace-nowrap">
                  Total: {summaryCounts.total}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#16A34A] dark:text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                  <StatusEmojiAnimated status="active" size="xs" />
                  <span>Active: {summaryCounts.active}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#DC2626] dark:text-red-400 font-mono tabular-nums whitespace-nowrap">
                  <StatusEmojiAnimated status="inactive" size="xs" />
                  <span>Inactive: {summaryCounts.inactive}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#64748B] dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  <StatusEmojiAnimated status="unknown" size="xs" />
                  <span>Unknown: {summaryCounts.unknown}</span>
                </span>
              </div>

              {/* Edit Status & Reset Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                {manualOverrideCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllManualStatuses}
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span>Reset ({manualOverrideCount})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsEditStatusMode((prev) => !prev)}
                  aria-pressed={isEditStatusMode}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                    isEditStatusMode
                      ? 'bg-[#0284C7] text-white'
                      : 'border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#F0F9FF] dark:hover:bg-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 shrink-0" />
                  <span>{isEditStatusMode ? 'Done Editing' : 'Edit Status'}</span>
                </button>
              </div>
            </div>

            {/* Filter Pills (All / Active / Inactive / Unknown / Recently Seen) */}
            <div
              role="group"
              aria-label="Filter buses by availability"
              className="flex items-center gap-1.5 flex-wrap"
            >
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                aria-pressed={statusFilter === 'all'}
                className={`min-h-[36px] px-3 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'all'
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F0F9FF] dark:hover:bg-slate-700'
                }`}
              >
                All ({summaryCounts.total})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('active')}
                aria-pressed={statusFilter === 'active'}
                className={`min-h-[36px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'active'
                    ? 'bg-[#16A34A] text-white shadow-xs'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#16A34A] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusFilter === 'active' ? 'bg-white' : 'bg-[#10B981]'
                  }`}
                />
                <span>Active ({summaryCounts.active})</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('inactive')}
                aria-pressed={statusFilter === 'inactive'}
                className={`min-h-[36px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'inactive'
                    ? 'bg-[#DC2626] text-white shadow-xs'
                    : 'bg-red-50 dark:bg-red-950/40 text-[#DC2626] dark:text-red-300 border border-red-200 dark:border-red-900/60 hover:bg-red-100 dark:hover:bg-red-950/70'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusFilter === 'inactive' ? 'bg-white' : 'bg-[#DC2626]'
                  }`}
                />
                <span>Inactive ({summaryCounts.inactive})</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('unknown')}
                aria-pressed={statusFilter === 'unknown'}
                className={`min-h-[36px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'unknown'
                    ? 'bg-[#64748B] text-white shadow-xs'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#64748B] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusFilter === 'unknown'
                      ? 'bg-white'
                      : 'bg-[#64748B] dark:bg-slate-500'
                  }`}
                />
                <span>Unknown ({summaryCounts.unknown})</span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter('recent')}
                aria-pressed={statusFilter === 'recent'}
                className={`min-h-[36px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'recent'
                    ? 'bg-[#16A34A] text-white shadow-xs'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#16A34A] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                }`}
              >
                <Clock className="w-3 h-3 shrink-0" />
                <span>Recently Seen ({recentlySeen.length})</span>
              </button>
            </div>
          </section>

        {/* Primary Workspace */}
        <div className="space-y-3 sm:space-y-4">
            {/* Recently Seen Quick History Strip (hidden only if empty) */}
            {recentlySeen.length > 0 && (
              <section
                aria-label="Recently seen buses on this device"
                className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 space-y-2 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      <History className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 shrink-0" />
                      <span>Recently Seen</span>
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Seen by you on this device
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearRecentlySeen}
                    aria-label="Clear recently seen history"
                    className="min-h-[32px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3 h-3 shrink-0" />
                    <span>Clear</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap">
                  {recentlySeen.map((entry) => {
                    const bus = busById[entry.busId];
                    if (!bus) {
                      return null;
                    }
                    const isActiveHighlight = highlightedBusId === bus.id;
                    return (
                      <button
                        key={entry.busId}
                        type="button"
                        onClick={() => handleSelectRecentChip(bus.id)}
                        title={
                          entry.source === 'device'
                            ? `Seen by you on this device (${formatRelativeTime(
                                entry.lastSeenAt,
                                nowTick
                              )})`
                            : `Preset recently seen (${formatRelativeTime(
                                entry.lastSeenAt,
                                nowTick
                              )})`
                        }
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                          isActiveHighlight
                            ? 'border-[#0284C7] bg-[#F0F9FF] dark:bg-sky-950/50 text-[#0284C7] dark:text-sky-200'
                            : 'border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <span className="font-semibold">{bus.name}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-[#16A34A] dark:text-emerald-400">
                          {formatRelativeTime(entry.lastSeenAt, nowTick)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Daily Blackboard Photo Notice Board */}
            <BlackboardPhotoCard
              photo={blackboardPhoto}
              nowTick={nowTick}
              onPhotoUpdated={setBlackboardPhoto}
            />

            {/* Today's Board Route Notice Banner */}
            <TodayBoardBanner
              boardPayload={boardPayload}
              postedCount={boardSummary.postedCount}
              totalBuses={BUS_LIST.length}
              hasLocalOverrides={boardSummary.hasLocalOverrides}
              lastUpdatedAt={boardSummary.lastUpdatedAt}
              isRefreshing={isBoardRefreshing}
              nowTick={nowTick}
              onRefresh={() => void fetchBoardRoutes(true)}
              onOpenEditor={() => setIsBoardModalOpen(true)}
            />

            {activeTab === 'map' ? (
              <CombinedFleetMap
                buses={BUS_LIST}
                telemetryMap={telemetryMap}
                boardMap={boardMap}
                manualStatuses={manualStatuses}
                userCoords={geolocation.coords}
                gpsStatus={geolocation.status}
                gpsError={geolocation.errorMessage}
                onRetryGps={geolocation.retry}
                onRecordSeen={handleRecordSeen}
                onReportIssue={(id) => {
                  setReportBusId(id);
                  setIsReportOpen(true);
                }}
              />
            ) : (
              <>
                {/* ALL 25 Buses Rendered at Once (2 cols on Android phones, 3-5 cols on wider screens) */}
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    All Campus Buses
                  </h2>
                  <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                    Showing {filteredBuses.length} of {BUS_LIST.length}
                  </span>
                </div>

                {filteredBuses.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
                    {filteredBuses.map((bus, idx) => {
                      const isNearest = nearestBusInfo?.busId === bus.id;
                      return (
                        <BusCard
                          key={bus.id}
                          bus={bus}
                          index={idx}
                          telemetry={telemetryMap[String(bus.id)]}
                          boardEntry={boardMap[bus.id] ?? null}
                          manualStatus={manualStatuses[bus.id] ?? null}
                          lastSeenEntry={recentlySeenMap[bus.id] ?? null}
                          isHighlighted={highlightedBusId === bus.id}
                          isNearest={isNearest}
                          nearestDistanceLabel={
                            isNearest ? nearestBusInfo?.distanceLabel ?? null : null
                          }
                          nowTick={nowTick}
                          isEditStatusMode={isEditStatusMode}
                          userCoords={geolocation.coords}
                          isCheckingStatus={isCheckingStatus && !statusCheckedOnce}
                          globalRefreshTick={globalRefreshTick}
                          onExpand={setExpandedBus}
                          onLocate={setLocatingBus}
                          onSetManualStatus={handleSetManualStatus}
                          onRecordSeen={handleRecordSeen}
                          onReportIssue={(id) => {
                            setReportBusId(id);
                            setIsReportOpen(true);
                          }}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 text-center">
                    <BusFront className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      No matching buses found
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {statusFilter === 'recent'
                        ? 'Tap See on any bus card to add it to your Recently Seen list.'
                        : selectedPickup !== 'all'
                        ? `No buses list "${selectedPickup}" yet. Add pickup stops via Google Sheets or Update Board, or clear the filter.`
                        : 'Try resetting your search or switching back to All buses.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedPickup('all');
                        setStatusFilter('all');
                      }}
                      className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold transition-colors"
                    >
                      Show All 25 Buses
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

        {/* Creator Attribution Footer (Plain Text Only) & Short Visitor Count */}
        <footer className="pt-2 pb-4 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
          <div>Built by Sazzadul Kader (TEM 251)</div>
          <div className="flex items-center justify-center gap-3 text-[11px]">
            {visitorCount !== null && (
              <div
                aria-label={`${visitorCount.toLocaleString()} total visits`}
                className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-400 dark:text-slate-500"
              >
                <Users className="w-3 h-3 shrink-0" />
                <span>{visitorCount.toLocaleString()} visits</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setIsFeedbackOpen(true)}
              className="text-[#0284C7] dark:text-sky-400 hover:underline font-medium"
            >
              Give Feedback
            </button>
          </div>
        </footer>
      </main>

      {/* Focus Mode Full-Screen Bus Modal */}
      <FullScreenBusModal
        bus={expandedBus}
        onClose={() => setExpandedBus(null)}
      />

      {/* Per-Bus Self-Location Google Maps Modal */}
      <LocateBusModal
        bus={locatingBus}
        telemetry={locatingBus ? telemetryMap[String(locatingBus.id)] : null}
        manualStatus={locatingBus ? manualStatuses[locatingBus.id] ?? null : null}
        userCoords={geolocation.coords}
        gpsStatus={geolocation.status}
        gpsError={geolocation.errorMessage}
        onRetryGps={geolocation.retry}
        onClose={() => setLocatingBus(null)}
      />

      {/* Quick Board Editor Modal */}
      <UpdateBoardModal
        isOpen={isBoardModalOpen}
        onClose={() => setIsBoardModalOpen(false)}
        boardMap={boardMap}
        boardPayload={boardPayload}
        nowTick={nowTick}
        onBoardSynced={(payload) => setBoardPayload(payload)}
        onSaveLocalOverride={handleSaveLocalBoardOverride}
        onClearLocalOverride={handleClearLocalBoardOverride}
      />

      {/* Report Issue Modal */}
      <ReportIssueModal
        isOpen={isReportOpen}
        defaultBusId={reportBusId}
        onClose={() => setIsReportOpen(false)}
      />

      {/* Student Feedback Modal */}
      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
      />
    </div>
  );
}
