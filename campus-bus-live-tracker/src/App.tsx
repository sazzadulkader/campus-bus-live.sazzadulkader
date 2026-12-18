import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BusFront,
  Clock,
  History,
  LayoutGrid,
  LocateFixed,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { BusCard } from './components/BusCard';
import { FullScreenBusModal } from './components/FullScreenBusModal';
import { LocateBusModal } from './components/LocateBusModal';
import { MyLocationMap } from './components/MyLocationMap';
import {
  APP_CONFIG,
  BUS_LIST,
  type BusConfig,
  type BusStatus,
} from './config/busConfig';
import { useGeolocation } from './hooks/useGeolocation';
import {
  formatRelativeTime,
  getBusAvailabilityState,
  type BusAvailabilityState,
  type LiveBusTelemetry,
  type RecentlySeenEntry,
} from './types/bus';

type ViewMode = 'buses' | 'map';
type ThemeMode = 'light' | 'dark';
type StatusFilter = 'all' | 'active' | 'inactive' | 'unknown' | 'recent';
type ManualStatusMap = Record<number, BusStatus>;

const THEME_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_theme`;
const VIEW_MODE_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_view_mode`;
const MANUAL_STATUS_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_manual_statuses`;
const RECENTLY_SEEN_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_recently_seen`;
const MAX_RECENTLY_SEEN = 10;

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

function getInitialViewMode(): ViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === 'buses' || saved === 'map') {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
  return 'buses';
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
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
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
  const highlightTimerRef = useRef<number | null>(null);

  // Verified live feed status map fetched from /api/buses/live
  const [telemetryMap, setTelemetryMap] = useState<Record<string, LiveBusTelemetry>>({});
  const [isCheckingStatus, setIsCheckingStatus] = useState(true);
  const [statusCheckedOnce, setStatusCheckedOnce] = useState(false);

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
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewMode]);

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
    setViewMode('buses');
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
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);

    try {
      const endpoint = forceRefresh ? '/api/buses/live?refresh=1' : '/api/buses/live';
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Status check failed (${res.status})`);
      }
      const data = (await res.json()) as { buses?: LiveBusTelemetry[] };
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
  }, [fetchLiveStatuses]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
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

  const filteredBuses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const matched: Array<{ bus: BusConfig; state: BusAvailabilityState }> = [];

    for (const bus of BUS_LIST) {
      const telemetry = telemetryMap[String(bus.id)];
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

      if (query) {
        const paddedId = String(bus.id).padStart(2, '0');
        const vehicleMatch = telemetry?.vehicleNo?.toLowerCase().includes(query) ?? false;
        const locationMatch = telemetry?.location?.toLowerCase().includes(query) ?? false;
        const matchesQuery =
          bus.name.toLowerCase().includes(query) ||
          bus.trackerId.toLowerCase().includes(query) ||
          paddedId.includes(query) ||
          vehicleMatch ||
          locationMatch;

        if (!matchesQuery) {
          continue;
        }
      }

      matched.push({ bus, state });
    }

    matched.sort((a, b) => {
      const priorityDiff =
        STATUS_SORT_PRIORITY[a.state] - STATUS_SORT_PRIORITY[b.state];
      if (priorityDiff !== 0) {
        return priorityDiff;
      }
      return a.bus.id - b.bus.id;
    });

    return matched.map((entry) => entry.bus);
  }, [manualStatuses, recentlySeenMap, searchQuery, statusFilter, telemetryMap]);

  const gpsMiniLabel = useMemo(() => {
    if (geolocation.status === 'watching' && geolocation.coords) {
      const speedKmh =
        geolocation.coords.speed !== null && !Number.isNaN(geolocation.coords.speed)
          ? geolocation.coords.speed * 3.6
          : 0;
      const speedText = speedKmh < 0.5 ? 'Stationary' : `${speedKmh.toFixed(1)} km/h`;
      return `${geolocation.coords.latitude.toFixed(4)}, ${geolocation.coords.longitude.toFixed(
        4
      )} · ${speedText}`;
    }
    if (geolocation.status === 'denied') {
      return 'Location permission denied';
    }
    if (geolocation.status === 'prompt') {
      return 'Acquiring GPS position...';
    }
    return 'GPS signal unavailable';
  }, [geolocation.status, geolocation.coords]);

  return (
    <div className="relative min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 dark:bg-slate-950 dark:text-slate-100 pb-nav-safe md:pb-6 overflow-x-hidden">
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

      {/* Crisp White Sticky Top Header with Android Status Bar Safe-Area Padding */}
      <header className="sticky top-0 z-30 pt-safe bg-white/95 dark:bg-slate-900/90 backdrop-blur-xl border-b border-[#E2E8F0] dark:border-slate-800">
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
        {/* Search & Layout Mode Bar */}
        <section
          aria-label="Search and display controls"
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-2.5 sm:p-4 shadow-xs"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bus, tracker ID, plate, or area..."
              aria-label="Search bus, tracker ID, plate, or area"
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

          {/* Desktop View Mode Segmented Control */}
          <div
            role="tablist"
            aria-label="Dashboard view"
            className="hidden md:flex items-center p-1 rounded-xl bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'buses'}
              onClick={() => setViewMode('buses')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'buses'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>All Buses</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'map'}
              onClick={() => setViewMode('map')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'map'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>My Location</span>
            </button>
          </div>
        </section>

        {/* Active / Inactive / Unknown Summary Bar + Filter Pills + Edit Mode */}
        {viewMode !== 'map' && (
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
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#16A34A] dark:text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0" />
                  <span>Active: {summaryCounts.active}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#DC2626] dark:text-red-400 font-mono tabular-nums whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-[#DC2626] shrink-0" />
                  <span>Inactive: {summaryCounts.inactive}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#64748B] dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-[#64748B] dark:bg-slate-500 shrink-0" />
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
        )}

        {/* Compact My Location Mini-Bar when viewing Buses */}
        {viewMode === 'buses' && (
          <div className="flex items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Navigation className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  My GPS Location
                </div>
                <div className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                  {gpsMiniLabel}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!geolocation.coords && (
                <button
                  type="button"
                  onClick={geolocation.retry}
                  className="min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                  <span>Retry GPS</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setViewMode('map')}
                className="min-h-[40px] sm:min-h-[44px] px-3 rounded-xl bg-[#F0F9FF] dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-200/80 dark:border-slate-700 text-xs font-semibold text-[#0284C7] dark:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400 shrink-0" />
                <span>Show Map</span>
              </button>
            </div>
          </div>
        )}

        {/* Primary Workspace */}
        {viewMode === 'map' ? (
          <MyLocationMap
            status={geolocation.status}
            coords={geolocation.coords}
            errorMessage={geolocation.errorMessage}
            lastUpdated={geolocation.lastUpdated}
            onRetry={geolocation.retry}
            compact={false}
            isDark={theme === 'dark'}
          />
        ) : (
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
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {bus.trackerId}
                        </span>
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
                {filteredBuses.map((bus, idx) => (
                  <BusCard
                    key={bus.id}
                    bus={bus}
                    index={idx}
                    telemetry={telemetryMap[String(bus.id)]}
                    manualStatus={manualStatuses[bus.id] ?? null}
                    lastSeenEntry={recentlySeenMap[bus.id] ?? null}
                    isHighlighted={highlightedBusId === bus.id}
                    nowTick={nowTick}
                    isEditStatusMode={isEditStatusMode}
                    userCoords={geolocation.coords}
                    isCheckingStatus={isCheckingStatus && !statusCheckedOnce}
                    globalRefreshTick={globalRefreshTick}
                    onExpand={setExpandedBus}
                    onLocate={setLocatingBus}
                    onSetManualStatus={handleSetManualStatus}
                    onRecordSeen={handleRecordSeen}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 text-center">
                <BusFront className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No matching buses found
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {statusFilter === 'recent'
                    ? 'Tap See or Try Embed on any bus card to add it to your Recently Seen list.'
                    : 'Try resetting your search or switching back to All buses.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold transition-colors"
                >
                  Show All 25 Buses
                </button>
              </div>
            )}
          </div>
        )}

        {/* Creator Attribution Footer (Plain Text Only) */}
        <footer className="pt-2 pb-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Built by Sazzadul Kader
        </footer>
      </main>

      {/* Crisp White One-Handed Mobile Bottom Thumb Bar with Safe-Area Gesture Bar Clearance */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-[#E2E8F0] dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-3 h-14 items-center">
          <button
            type="button"
            onClick={() => setViewMode('buses')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-semibold transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'buses'
                ? 'text-[#0284C7] dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span className="whitespace-nowrap">Buses</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-semibold transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'map'
                ? 'text-[#0284C7] dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LocateFixed className="w-5 h-5 shrink-0" />
            <span className="whitespace-nowrap">My GPS</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshAll}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-semibold text-slate-600 dark:text-slate-300 active:text-[#0284C7] dark:active:text-sky-400 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-5 h-5 shrink-0 ${
                isRefreshingAll || isCheckingStatus ? 'animate-spin' : ''
              }`}
            />
            <span className="whitespace-nowrap">Refresh</span>
          </button>
        </div>
      </nav>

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
    </div>
  );
}
