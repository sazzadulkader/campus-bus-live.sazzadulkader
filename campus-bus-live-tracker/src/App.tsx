import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BusFront,
  ChevronLeft,
  ChevronRight,
  Columns2,
  LayoutGrid,
  LocateFixed,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { BusCard } from './components/BusCard';
import { FullScreenBusModal } from './components/FullScreenBusModal';
import { MyLocationMap } from './components/MyLocationMap';
import { APP_CONFIG, BUS_LIST, type BusConfig } from './config/busConfig';
import { useGeolocation } from './hooks/useGeolocation';

type ViewMode = 'split' | 'buses' | 'map';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_theme`;
const VIEW_MODE_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_view_mode`;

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
    if (saved === 'split' || saved === 'buses' || saved === 'map') {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
  return 'split';
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [globalRefreshTick, setGlobalRefreshTick] = useState(0);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [expandedBus, setExpandedBus] = useState<BusConfig | null>(null);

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

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Refreshes currently visible paginated buses (staggered 400ms each inside BusCard)
  const handleRefreshVisible = useCallback(() => {
    setGlobalRefreshTick((tick) => tick + 1);
    setIsRefreshingAll(true);
    window.setTimeout(() => {
      setIsRefreshingAll(false);
    }, 650);
  }, []);

  const filteredBuses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return BUS_LIST;
    }
    return BUS_LIST.filter((bus) => {
      const paddedId = String(bus.id).padStart(2, '0');
      return (
        bus.name.toLowerCase().includes(query) ||
        bus.trackerId.toLowerCase().includes(query) ||
        paddedId.includes(query)
      );
    });
  }, [searchQuery]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredBuses.length / APP_CONFIG.busesPerPage)
  );

  // Reset to page 1 when search query narrows results below current page
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedBuses = useMemo(() => {
    const start = (currentPage - 1) * APP_CONFIG.busesPerPage;
    return filteredBuses.slice(start, start + APP_CONFIG.busesPerPage);
  }, [filteredBuses, currentPage]);

  const rangeStart =
    filteredBuses.length === 0 ? 0 : (currentPage - 1) * APP_CONFIG.busesPerPage + 1;
  const rangeEnd = Math.min(
    currentPage * APP_CONFIG.busesPerPage,
    filteredBuses.length
  );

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
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100 pb-16 md:pb-6">
      {/* Compact Sticky Top Header (56px height) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
              <BusFront className="w-4 h-4" />
            </div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              {APP_CONFIG.appTitle}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRefreshVisible}
              title="Refresh currently visible buses"
              className="min-h-[44px] px-3 sm:px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${isRefreshingAll ? 'animate-spin' : ''}`}
              />
              <span className="hidden xs:inline sm:inline">Refresh All</span>
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors shrink-0"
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
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-3 sm:pt-5 space-y-4">
        {/* Search & Layout Mode Bar */}
        <section
          aria-label="Search and display controls"
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4"
        >
          {/* Search Input */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bus number or tracker ID (e.g. Bus 01, 415636)..."
              aria-label="Search bus or tracker ID"
              className="w-full min-h-[44px] pl-10 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500 transition-colors"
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
            aria-label="Dashboard layout mode"
            className="hidden md:flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'split'}
              onClick={() => setViewMode('split')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'split'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>Split View</span>
            </button>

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
              <span>Buses Only</span>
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

        {/* Compact My Location Mini-Bar when in "Buses Only" mode */}
        {viewMode === 'buses' && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <Navigation className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  My GPS Location
                </div>
                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                  {gpsMiniLabel}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setViewMode('split')}
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Show Google Map</span>
            </button>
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
          <div
            className={
              viewMode === 'split'
                ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start'
                : 'space-y-4'
            }
          >
            {/* My Location Google Maps Split Panel */}
            {viewMode === 'split' && (
              <div className="lg:col-span-4 lg:sticky lg:top-18">
                <MyLocationMap
                  status={geolocation.status}
                  coords={geolocation.coords}
                  errorMessage={geolocation.errorMessage}
                  lastUpdated={geolocation.lastUpdated}
                  onRetry={geolocation.retry}
                  compact={true}
                  isDark={theme === 'dark'}
                />
              </div>
            )}

            {/* Paginated 4-Bus-Per-Page Grid (2-col mobile, multi-col desktop) */}
            <div className={viewMode === 'split' ? 'lg:col-span-8 space-y-4' : 'space-y-4'}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Live Campus Buses
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {filteredBuses.length > 0
                    ? `Showing ${rangeStart}–${rangeEnd} of ${filteredBuses.length} · Page ${currentPage}/${totalPages}`
                    : '0 matches'}
                </span>
              </div>

              {paginatedBuses.length > 0 ? (
                <>
                  <div
                    className={`grid grid-cols-2 gap-3 sm:gap-4 ${
                      viewMode === 'split'
                        ? 'md:grid-cols-2'
                        : 'md:grid-cols-2 xl:grid-cols-4'
                    }`}
                  >
                    {paginatedBuses.map((bus, idx) => (
                      <BusCard
                        key={bus.id}
                        bus={bus}
                        staggerIndex={idx}
                        globalRefreshTick={globalRefreshTick}
                        onExpand={setExpandedBus}
                      />
                    ))}
                  </div>

                  {/* Pagination Controls (4 buses per page) */}
                  {totalPages > 1 && (
                    <nav
                      aria-label="Bus list pagination"
                      className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-3"
                    >
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:pointer-events-none text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>Previous</span>
                      </button>

                      <div className="flex items-center gap-1 overflow-x-auto px-1">
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                          (pageNum) => (
                            <button
                              key={pageNum}
                              type="button"
                              onClick={() => setCurrentPage(pageNum)}
                              aria-current={pageNum === currentPage ? 'page' : undefined}
                              className={`min-h-[40px] min-w-[40px] px-2 rounded-xl text-xs font-mono tabular-nums font-semibold transition-colors ${
                                pageNum === currentPage
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {pageNum}
                            </button>
                          )
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setCurrentPage((p) => Math.min(totalPages, p + 1))
                        }
                        disabled={currentPage === totalPages}
                        className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:pointer-events-none text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </nav>
                  )}
                </>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
                  <BusFront className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No matching buses found
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Try clearing your search filter to view all 25 campus buses.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition-colors"
                  >
                    Reset Search
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* One-Handed Mobile Bottom Thumb Bar (56px height, mobile-only) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-4 h-14 items-center">
          <button
            type="button"
            onClick={() => setViewMode('buses')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              viewMode === 'buses'
                ? 'text-sky-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            <span>Buses</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              viewMode === 'split'
                ? 'text-sky-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Columns2 className="w-5 h-5" />
            <span>Split</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              viewMode === 'map'
                ? 'text-sky-600 dark:text-sky-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <LocateFixed className="w-5 h-5" />
            <span>My GPS</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshVisible}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 active:text-sky-600 dark:active:text-sky-400 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-5 h-5 ${isRefreshingAll ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </nav>

      {/* Focus Mode Full-Screen Bus Modal */}
      <FullScreenBusModal
        bus={expandedBus}
        onClose={() => setExpandedBus(null)}
      />
    </div>
  );
}
