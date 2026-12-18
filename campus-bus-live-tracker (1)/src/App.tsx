import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BusFront,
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
  getBusAvailabilityState,
  type LiveBusTelemetry,
} from './types/bus';

type ViewMode = 'buses' | 'map';
type ThemeMode = 'light' | 'dark';
type StatusFilter = 'all' | 'active' | 'inactive' | 'unknown';
type ManualStatusMap = Record<number, BusStatus>;

const THEME_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_theme`;
const VIEW_MODE_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_view_mode`;
const MANUAL_STATUS_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_manual_statuses`;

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

  const filteredBuses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return BUS_LIST.filter((bus) => {
      const telemetry = telemetryMap[String(bus.id)];
      const state = getBusAvailabilityState(
        bus,
        manualStatuses[bus.id] ?? null,
        telemetry
      );

      if (statusFilter === 'active' && state !== 'active') {
        return false;
      }
      if (statusFilter === 'inactive' && state !== 'inactive') {
        return false;
      }
      if (statusFilter === 'unknown' && state !== 'unknown') {
        return false;
      }

      if (!query) {
        return true;
      }

      const paddedId = String(bus.id).padStart(2, '0');
      const vehicleMatch = telemetry?.vehicleNo?.toLowerCase().includes(query) ?? false;
      const locationMatch = telemetry?.location?.toLowerCase().includes(query) ?? false;

      return (
        bus.name.toLowerCase().includes(query) ||
        bus.trackerId.toLowerCase().includes(query) ||
        paddedId.includes(query) ||
        vehicleMatch ||
        locationMatch
      );
    });
  }, [manualStatuses, searchQuery, statusFilter, telemetryMap]);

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
    <div className="relative min-h-screen flex flex-col bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100 pb-nav-safe md:pb-6 overflow-x-hidden">
      {/* Slowly Changing Multi-Layer Ambient Gradient Background */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
        aria-hidden="true"
      >
        <div
          className="fluent-bg-layer-1 absolute -inset-[20%] bg-[radial-gradient(circle_at_22%_24%,rgba(14,165,233,0.22),transparent_48%),radial-gradient(circle_at_78%_72%,rgba(59,130,246,0.18),transparent_52%)] dark:bg-[radial-gradient(circle_at_22%_24%,rgba(14,165,233,0.2),transparent_48%),radial-gradient(circle_at_78%_72%,rgba(37,99,235,0.18),transparent_52%)]"
        />
        <div
          className="fluent-bg-layer-2 absolute -inset-[20%] bg-[radial-gradient(circle_at_76%_22%,rgba(16,185,129,0.2),transparent_48%),radial-gradient(circle_at_26%_78%,rgba(6,182,212,0.18),transparent_50%)] dark:bg-[radial-gradient(circle_at_76%_22%,rgba(16,185,129,0.18),transparent_48%),radial-gradient(circle_at_26%_78%,rgba(6,182,212,0.16),transparent_50%)]"
        />
        <div
          className="fluent-bg-layer-3 absolute -inset-[20%] bg-[radial-gradient(circle_at_50%_46%,rgba(99,102,241,0.16),transparent_54%)] dark:bg-[radial-gradient(circle_at_50%_46%,rgba(99,102,241,0.16),transparent_54%)]"
        />
      </div>

      {/* Compact Sticky Top Header with Android Status Bar Safe-Area Padding */}
      <header className="sticky top-0 z-30 pt-safe bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="max-w-7xl mx-auto h-13 sm:h-14 px-2.5 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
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
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap shrink-0"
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
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors shrink-0"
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
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-4"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bus, tracker ID, plate, or area..."
              aria-label="Search bus, tracker ID, plate, or area"
              className="w-full min-h-[44px] pl-9 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[13px] sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500 transition-colors"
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
            className="hidden md:flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'buses'}
              onClick={() => setViewMode('buses')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'buses'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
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
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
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
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 space-y-2.5"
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
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span>Active: {summaryCounts.active}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-400 font-mono tabular-nums whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                  <span>Inactive: {summaryCounts.inactive}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0" />
                  <span>Unknown: {summaryCounts.unknown}</span>
                </span>
              </div>

              {/* Edit Status & Reset Controls */}
              <div className="flex items-center gap-1.5 shrink-0">
                {manualOverrideCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllManualStatuses}
                    className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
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
                      ? 'bg-sky-600 text-white'
                      : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 shrink-0" />
                  <span>{isEditStatusMode ? 'Done Editing' : 'Edit Status'}</span>
                </button>
              </div>
            </div>

            {/* Filter Pills (All / Active / Inactive / Unknown) */}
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
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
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
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusFilter === 'active' ? 'bg-white' : 'bg-emerald-500'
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
                    ? 'bg-rose-600 text-white'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-100 dark:hover:bg-rose-950/70'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusFilter === 'inactive' ? 'bg-white' : 'bg-rose-500'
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
                    ? 'bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    statusFilter === 'unknown'
                      ? 'bg-white dark:bg-slate-900'
                      : 'bg-slate-400 dark:bg-slate-500'
                  }`}
                />
                <span>Unknown ({summaryCounts.unknown})</span>
              </button>
            </div>
          </section>
        )}

        {/* Compact My Location Mini-Bar when viewing Buses */}
        {viewMode === 'buses' && (
          <div className="flex items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <Navigation className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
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
                className="min-h-[40px] sm:min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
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
                    isEditStatusMode={isEditStatusMode}
                    userCoords={geolocation.coords}
                    isCheckingStatus={isCheckingStatus && !statusCheckedOnce}
                    globalRefreshTick={globalRefreshTick}
                    onExpand={setExpandedBus}
                    onLocate={setLocatingBus}
                    onSetManualStatus={handleSetManualStatus}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
                <BusFront className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No matching buses found
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Try resetting your search or switching back to All buses.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors"
                >
                  Show All 25 Buses
                </button>
              </div>
            )}
          </div>
        )}

        {/* Creator Attribution Footer */}
        <footer className="pt-2 pb-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Built by{' '}
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            SAZZADUL
          </span>
        </footer>
      </main>

      {/* One-Handed Mobile Bottom Thumb Bar with Safe-Area Gesture Bar Clearance */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-3 h-14 items-center">
          <button
            type="button"
            onClick={() => setViewMode('buses')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-medium transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'buses'
                ? 'text-sky-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span className="whitespace-nowrap">Buses</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-medium transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'map'
                ? 'text-sky-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LocateFixed className="w-5 h-5 shrink-0" />
            <span className="whitespace-nowrap">My GPS</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshAll}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] leading-none font-medium text-slate-600 dark:text-slate-300 active:text-sky-600 dark:active:text-sky-400 transition-colors whitespace-nowrap shrink-0"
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
