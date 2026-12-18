import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AlertCircle,
  Clock,
  Eye,
  Focus,
  Gauge,
  LocateFixed,
  MapPin,
  Maximize2,
  Monitor,
  Navigation,
  RotateCw,
  User,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  APP_CONFIG,
  getBusDisplayMeta,
  type BusConfig,
  type BusStatus,
} from '../config/busConfig';
import type { LiveCoordinates } from '../hooks/useGeolocation';
import {
  calculateDistanceKm,
  formatDistanceLabel,
  formatRelativeTime,
  getBusAvailabilityState,
  getCompassDirection,
  type BusAvailabilityState,
  type LiveBusTelemetry,
  type RecentlySeenEntry,
} from '../types/bus';
import { FluentBus3DIcon } from './FluentBus3DIcon';

interface BusCardProps {
  bus: BusConfig;
  index: number;
  telemetry?: LiveBusTelemetry | null;
  manualStatus?: BusStatus | null;
  lastSeenEntry?: RecentlySeenEntry | null;
  isHighlighted?: boolean;
  nowTick?: number;
  isEditStatusMode?: boolean;
  userCoords?: LiveCoordinates | null;
  isCheckingStatus?: boolean;
  globalRefreshTick: number;
  onExpand: (bus: BusConfig) => void;
  onLocate: (bus: BusConfig) => void;
  onSetManualStatus: (busId: number, status: BusStatus | null) => void;
  onRecordSeen: (busId: number) => void;
}

const EMBED_TIMEOUT_MS = 3500;

type PopoutAlign = 'left' | 'center' | 'right';

export function BusCard({
  bus,
  index,
  telemetry,
  manualStatus = null,
  lastSeenEntry = null,
  isHighlighted = false,
  nowTick,
  isEditStatusMode = false,
  userCoords = null,
  isCheckingStatus = false,
  globalRefreshTick,
  onExpand,
  onLocate,
  onSetManualStatus,
  onRecordSeen,
}: BusCardProps) {
  const meta = getBusDisplayMeta(bus);
  const availability = getBusAvailabilityState(bus, manualStatus, telemetry);

  const hasBusCoords =
    telemetry?.latitude !== null &&
    telemetry?.latitude !== undefined &&
    telemetry?.longitude !== null &&
    telemetry?.longitude !== undefined;

  const distanceText =
    userCoords && hasBusCoords
      ? `${formatDistanceLabel(
          calculateDistanceKm(
            userCoords.latitude,
            userCoords.longitude,
            telemetry!.latitude!,
            telemetry!.longitude!
          )
        )} · ${getCompassDirection(
          userCoords.latitude,
          userCoords.longitude,
          telemetry!.latitude!,
          telemetry!.longitude!
        )}`
      : null;

  // Iframe embeds remain OFF by default so 25 cards never freeze or rate-limit
  const [tryEmbed, setTryEmbed] = useState(false);
  const [embedState, setEmbedState] = useState<'idle' | 'loading' | 'loaded' | 'timed_out'>('idle');
  const [localReloadTick, setLocalReloadTick] = useState(0);
  const [zoomMultiplier, setZoomMultiplier] = useState(1);
  const [containerSize, setContainerSize] = useState({ width: 280, height: 192 });

  // Microsoft Store Pop-Out Floating Card State
  const [isPopoutOpen, setIsPopoutOpen] = useState(false);
  const [popoutAlign, setPopoutAlign] = useState<PopoutAlign>('center');

  const slotRef = useRef<HTMLDivElement | null>(null);
  const cardSurfaceRef = useRef<HTMLElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);

  const { virtualWidth, virtualHeight, sidebarWidthPx, topOffsetPx } =
    APP_CONFIG.quickviewViewport;

  const mapAreaWidth = Math.max(virtualWidth - sidebarWidthPx, 480);
  const baseScale = containerSize.width / mapAreaWidth;
  const effectiveScale = Math.max(0.18, Math.min(1.25, baseScale * zoomMultiplier));

  const scaledWidth = Math.round(virtualWidth * effectiveScale);
  const scaledHeight = Math.round(virtualHeight * effectiveScale);

  const computePopoutAlignment = useCallback(() => {
    const el = slotRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const spaceLeft = rect.left;
    const spaceRight = window.innerWidth - rect.right;
    if (spaceLeft < 60 && spaceRight >= spaceLeft) {
      setPopoutAlign('left');
    } else if (spaceRight < 60 && spaceLeft > spaceRight) {
      setPopoutAlign('right');
    } else {
      setPopoutAlign('center');
    }
  }, []);

  const openPopout = useCallback(() => {
    if (tryEmbed) {
      return;
    }
    computePopoutAlignment();
    setIsPopoutOpen(true);
  }, [computePopoutAlignment, tryEmbed]);

  // Close click-opened popout on outside tap/click or Escape
  useEffect(() => {
    if (!isPopoutOpen) {
      return;
    }
    const handleOutside = (event: PointerEvent) => {
      if (slotRef.current && !slotRef.current.contains(event.target as Node)) {
        setIsPopoutOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPopoutOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isPopoutOpen]);

  // Click card surface (excluding direct action buttons/links) to expand larger view
  const handleCardClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (tryEmbed) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('a, button')) {
      return;
    }
    if (isPopoutOpen) {
      setIsPopoutOpen(false);
    } else {
      openPopout();
    }
  };

  // Short timeout fallback when embed is explicitly enabled by user
  useEffect(() => {
    if (!tryEmbed || embedState !== 'loading') {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setEmbedState((prev) => (prev === 'loading' ? 'timed_out' : prev));
    }, EMBED_TIMEOUT_MS);

    return () => window.clearTimeout(timeoutId);
  }, [tryEmbed, embedState, globalRefreshTick, localReloadTick]);

  // Measure embed container width for mobile viewport scaling
  useEffect(() => {
    if (!tryEmbed) {
      return;
    }
    const el = scrollViewportRef.current;
    if (!el) {
      return;
    }

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tryEmbed]);

  const focusMapPane = useCallback(
    (smooth = true) => {
      const el = scrollViewportRef.current;
      if (!el) {
        return;
      }
      const targetLeft = Math.max(0, Math.round(sidebarWidthPx * effectiveScale));
      const targetTop = Math.max(0, Math.round(topOffsetPx * effectiveScale));
      el.scrollTo({
        left: targetLeft,
        top: targetTop,
        behavior: smooth ? 'smooth' : 'auto',
      });
    },
    [effectiveScale, sidebarWidthPx, topOffsetPx]
  );

  useEffect(() => {
    if (tryEmbed && embedState === 'loaded') {
      focusMapPane(false);
    }
  }, [tryEmbed, embedState, effectiveScale, focusMapPane]);

  const handleToggleEmbed = () => {
    setIsPopoutOpen(false);
    setTryEmbed((prev) => {
      const next = !prev;
      if (next) {
        onRecordSeen(bus.id);
        setEmbedState('loading');
        setLocalReloadTick((t) => t + 1);
      } else {
        setEmbedState('idle');
      }
      return next;
    });
  };

  const handleReloadEmbed = () => {
    setEmbedState('loading');
    setLocalReloadTick((t) => t + 1);
  };

  const handleCycleStatus = () => {
    const nextOrder: Record<BusAvailabilityState, BusStatus> = {
      unknown: 'active',
      active: 'inactive',
      inactive: 'unknown',
    };
    onSetManualStatus(bus.id, nextOrder[availability]);
  };

  const statusLabel = manualStatus
    ? manualStatus === 'active'
      ? 'Active · Manual'
      : manualStatus === 'inactive'
      ? 'Inactive · Manual'
      : 'Unknown · Manual'
    : availability === 'active'
    ? telemetry && telemetry.speed > 0
      ? `Active · ${telemetry.speed} ${telemetry.speedUnit}`
      : `Active · ${telemetry?.status || 'Running'}`
    : availability === 'inactive'
    ? `Inactive · ${telemetry?.status || 'Offline'}`
    : isCheckingStatus
    ? 'Checking...'
    : 'Unknown';

  const statusDotClass =
    availability === 'active'
      ? 'bg-[#10B981]'
      : availability === 'inactive'
      ? 'bg-[#DC2626]'
      : 'bg-[#64748B] dark:bg-slate-500';

  const statusPillClass =
    availability === 'active'
      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-[#16A34A] dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60'
      : availability === 'inactive'
      ? 'bg-red-50 dark:bg-red-950/50 text-[#DC2626] dark:text-red-300 border-red-200 dark:border-red-900/60'
      : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-300 border-[#E2E8F0] dark:border-slate-700';

  const popoutAlignClass =
    popoutAlign === 'left'
      ? 'left-0'
      : popoutAlign === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  const combinedVersion = globalRefreshTick + localReloadTick;
  const enterDelayMs = Math.min(index * 24, 360);

  return (
    <div
      id={`bus-card-${bus.id}`}
      ref={slotRef}
      style={{ ['--enter-delay' as string]: `${enterDelayMs}ms` }}
      className={`fluent-card-slot fluent-card-enter relative scroll-mt-24 ${
        isPopoutOpen ? 'z-40' : 'z-0'
      }`}
    >
      {/* Base Card Tile */}
      <article
        ref={cardSurfaceRef}
        onClick={handleCardClick}
        className={`group relative h-full flex flex-col bg-white dark:bg-slate-900 border rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-all ${
          !tryEmbed ? 'cursor-pointer' : ''
        } ${
          isHighlighted
            ? 'ring-2 ring-[#0284C7] ring-offset-2 ring-offset-[#F0F9FF] dark:ring-offset-slate-950 border-[#0284C7] dark:border-sky-500 shadow-lg'
            : availability === 'active'
            ? 'border-emerald-200 dark:border-emerald-900/70'
            : availability === 'inactive'
            ? 'border-red-200 dark:border-red-900/60'
            : 'border-[#E2E8F0] dark:border-slate-800'
        }`}
      >
        {/* Card Header: Bus Icon + Bus Name + Status Pill */}
        <div className="relative z-10 px-2.5 py-2.5 sm:px-3.5 sm:py-3 border-b border-slate-100 dark:border-slate-800/80 space-y-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => (isPopoutOpen ? setIsPopoutOpen(false) : openPopout())}
              aria-label={`Quick view ${bus.name} details`}
              title="Click to view larger bus card"
              className="shrink-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <FluentBus3DIcon status={availability} code={meta.routeCode} size="sm" />
            </button>

            <div className="min-w-0 flex-1">
              <h3 className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate leading-tight">
                {bus.name}
              </h3>

              <button
                type="button"
                onClick={handleCycleStatus}
                title="Tap to mark Active, Inactive, or Unknown"
                aria-label={`Change ${bus.name} status (currently ${statusLabel})`}
                className={`mt-1 max-w-full inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md border text-[10px] sm:text-[11px] font-semibold leading-tight transition-opacity hover:opacity-85 active:scale-[0.98] ${statusPillClass}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`}
                  aria-hidden="true"
                />
                <span className="truncate font-mono tabular-nums">{statusLabel}</span>
              </button>
            </div>
          </div>

          {isEditStatusMode && (
            <div className="space-y-1">
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => onSetManualStatus(bus.id, 'active')}
                  className={`min-h-[30px] px-1 rounded-lg text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    availability === 'active'
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#16A34A] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60'
                  }`}
                >
                  Active
                </button>
                <button
                  type="button"
                  onClick={() => onSetManualStatus(bus.id, 'inactive')}
                  className={`min-h-[30px] px-1 rounded-lg text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    availability === 'inactive'
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-red-50 dark:bg-red-950/40 text-[#DC2626] dark:text-red-300 border border-red-200 dark:border-red-900/60'
                  }`}
                >
                  Inactive
                </button>
                <button
                  type="button"
                  onClick={() => onSetManualStatus(bus.id, 'unknown')}
                  className={`min-h-[30px] px-1 rounded-lg text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    availability === 'unknown'
                      ? 'bg-[#64748B] text-white dark:bg-slate-200 dark:text-slate-900'
                      : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#64748B] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700'
                  }`}
                >
                  Unknown
                </button>
              </div>
              {manualStatus && (
                <button
                  type="button"
                  onClick={() => onSetManualStatus(bus.id, null)}
                  className="w-full py-0.5 text-[10px] font-medium text-[#0284C7] dark:text-sky-400 hover:underline"
                >
                  Reset to Auto
                </button>
              )}
            </div>
          )}
        </div>

        {/* Card Body: Verified Telemetry + Distance + "See" & "Locate" Actions OR Optional Embed */}
        {!tryEmbed ? (
          <div className="relative z-10 flex-1 flex flex-col justify-between p-2.5 sm:p-3.5 gap-2.5 bg-[#F8FAFC]/70 dark:bg-slate-950/35">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] sm:text-xs font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 truncate">
                {telemetry?.vehicleNo && telemetry.vehicleNo !== bus.name
                  ? telemetry.vehicleNo
                  : `Tracker ID ${bus.trackerId}`}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">
                {telemetry?.location && telemetry.location !== 'Location unavailable'
                  ? telemetry.location
                  : `ID ${bus.trackerId} · Bongo IoT Live Feed`}
              </p>
              <div className="pt-0.5 flex items-center gap-1 text-[11px] font-mono tabular-nums font-medium text-[#0284C7] dark:text-sky-400 truncate">
                <Navigation className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {distanceText ?? (userCoords ? 'No bus coordinates' : 'Enable GPS to locate')}
                </span>
              </div>

              {lastSeenEntry && (
                <div
                  title={
                    lastSeenEntry.source === 'device'
                      ? 'Seen by you on this device'
                      : 'Preset recently seen timestamp'
                  }
                  className="pt-0.5 flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-[#16A34A] dark:text-emerald-400 truncate"
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    Recently Seen · {formatRelativeTime(lastSeenEntry.lastSeenAt, nowTick)}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-auto grid grid-cols-2 gap-1.5">
              <a
                href={bus.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onRecordSeen(bus.id)}
                aria-label={`See ${bus.name} live tracker`}
                className="min-h-[40px] sm:min-h-[44px] px-2 py-2 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-1 transition-all whitespace-nowrap shadow-xs"
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>See</span>
              </a>

              <button
                type="button"
                onClick={() => onLocate(bus)}
                aria-label={`Locate myself relative to ${bus.name}`}
                className="min-h-[40px] sm:min-h-[44px] px-2 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 active:scale-[0.98] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1 transition-all whitespace-nowrap"
              >
                <LocateFixed className="w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400 shrink-0" />
                <span>Locate</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="relative z-10 flex flex-col flex-1">
            <div className="relative w-full h-40 sm:h-48 bg-slate-100 dark:bg-slate-950 overflow-hidden">
              {embedState === 'timed_out' ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-2.5 text-center bg-amber-50/70 dark:bg-amber-950/20">
                  <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 mb-1 shrink-0" />
                  <p className="text-[11px] sm:text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Embed Blocked or Slow
                  </p>
                  <p className="mt-0.5 text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                    Bongo IoT may block framing here.
                  </p>
                  <a
                    href={bus.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onRecordSeen(bus.id)}
                    className="mt-2 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>See</span>
                  </a>
                </div>
              ) : (
                <>
                  <div
                    ref={scrollViewportRef}
                    className="w-full h-full overflow-auto touch-pan-x touch-pan-y overscroll-contain scroll-smooth"
                  >
                    <div
                      style={{
                        width: `${scaledWidth}px`,
                        height: `${scaledHeight}px`,
                      }}
                      className="relative overflow-hidden"
                    >
                      <iframe
                        key={`${bus.id}-${combinedVersion}`}
                        src={bus.url}
                        title={`${bus.name} (${bus.trackerId}) live tracker`}
                        allow="geolocation"
                        referrerPolicy="no-referrer-when-downgrade"
                        onLoad={() => {
                          setEmbedState('loaded');
                          focusMapPane(false);
                        }}
                        style={{
                          width: `${virtualWidth}px`,
                          height: `${virtualHeight}px`,
                          transform: `scale(${effectiveScale})`,
                          transformOrigin: 'top left',
                        }}
                        className="border-0 bg-slate-100 dark:bg-slate-950 block"
                      />
                    </div>
                  </div>

                  {/* Pan/Zoom & Map Focus Overlay Controls */}
                  <div className="absolute right-1.5 bottom-1.5 z-10 flex items-center gap-0.5 p-0.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 shadow-sm backdrop-blur-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setZoomMultiplier((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))
                      }
                      aria-label={`Zoom out ${bus.name} map`}
                      className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomMultiplier((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))))
                      }
                      aria-label={`Zoom in ${bus.name} map`}
                      className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomMultiplier(1);
                        focusMapPane(true);
                      }}
                      aria-label={`Focus ${bus.name} map`}
                      className="w-7 h-7 rounded-md flex items-center justify-center text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors"
                    >
                      <Focus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {embedState === 'loading' && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 bg-slate-100/90 dark:bg-slate-900/90 backdrop-blur-[1px] pointer-events-none">
                      <RotateCw className="w-4 h-4 text-sky-600 dark:text-sky-400 animate-spin" />
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Checking embed...
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Embed Action Strip */}
            <div className="mt-auto grid grid-cols-2 divide-x divide-[#E2E8F0] dark:divide-slate-800 border-t border-[#E2E8F0] dark:border-slate-800">
              <button
                type="button"
                onClick={handleReloadEmbed}
                className="min-h-[42px] px-1.5 flex items-center justify-center gap-1 text-[11px] sm:text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Retry</span>
              </button>

              <button
                type="button"
                onClick={() => onExpand(bus)}
                className="min-h-[42px] px-1.5 flex items-center justify-center gap-1 text-[11px] sm:text-xs font-semibold text-[#0284C7] dark:text-sky-400 hover:bg-[#F0F9FF] dark:hover:bg-sky-950/40 transition-colors whitespace-nowrap"
              >
                <Maximize2 className="w-3 h-3 shrink-0" />
                <span>Expand</span>
              </button>
            </div>
          </div>
        )}

        {/* Dedicated Try Embed Toggle Footer Row */}
        <button
          type="button"
          role="switch"
          aria-checked={tryEmbed}
          onClick={handleToggleEmbed}
          className={`relative z-10 min-h-[40px] w-full px-2.5 sm:px-3.5 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
            tryEmbed
              ? 'bg-[#F0F9FF] dark:bg-sky-950/30 text-[#0284C7] dark:text-sky-300'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-[#F8FAFC] dark:hover:bg-slate-800/70'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <Monitor className="w-3.5 h-3.5 shrink-0" />
            <span>Try Embed</span>
          </span>
          <span
            className={`text-[10px] font-mono uppercase tracking-wide font-semibold shrink-0 ${
              tryEmbed
                ? 'text-[#0284C7] dark:text-sky-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {tryEmbed ? 'On' : 'Off'}
          </span>
        </button>
      </article>

      {/* Click-Triggered Larger Floating Detail Card */}
      {isPopoutOpen && !tryEmbed && (
        <div
          role="region"
          aria-label={`${bus.name} expanded card`}
          className={`fluent-popout-card absolute -top-3 ${popoutAlignClass} w-[min(332px,calc(100vw-20px))] rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-[#E2E8F0] dark:border-slate-700/80 p-3.5 sm:p-4 space-y-3`}
        >
          {/* Top Row: Larger Bus Icon + Title + Primary "See" Button + Close */}
          <div className="flex items-start gap-3">
            <FluentBus3DIcon
              status={availability}
              code={meta.routeCode}
              size="lg"
              elevated={true}
            />

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {bus.name}
                  </h4>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {telemetry?.vehicleNo && telemetry.vehicleNo !== bus.name
                      ? telemetry.vehicleNo
                      : `Tracker ${bus.trackerId}`}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <a
                    href={bus.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onRecordSeen(bus.id)}
                    className="min-h-[34px] px-3.5 rounded-lg bg-[#0284C7] hover:bg-[#2563EB] active:scale-[0.97] text-white text-xs font-semibold inline-flex items-center gap-1 shadow-xs transition-all whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                    <span>See</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => setIsPopoutOpen(false)}
                    aria-label="Close expanded preview"
                    className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Compact Telemetry Summary Line (Speed | Status | Distance) */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
                <button
                  type="button"
                  onClick={handleCycleStatus}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border font-semibold ${statusPillClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
                  <span>{statusLabel}</span>
                </button>

                {telemetry && !telemetry.error && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <Gauge className="w-3 h-3 shrink-0" />
                    <span>
                      {telemetry.speed} {telemetry.speedUnit}
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Rich Telemetry Description Area */}
          <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-2.5">
            <div className="flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
              <p className="leading-snug line-clamp-2">
                {telemetry?.location && telemetry.location !== 'Location unavailable'
                  ? telemetry.location
                  : `Bongo IoT Tracker ID ${bus.trackerId}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 font-medium">
                <Navigation className="w-3 h-3 shrink-0" />
                <span>
                  {distanceText ?? (userCoords ? 'No bus coordinates' : 'Enable GPS to locate')}
                </span>
              </span>

              {telemetry?.lastUpdated && (
                <span className="inline-flex items-center gap-1 truncate">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{telemetry.lastUpdated}</span>
                </span>
              )}
            </div>

            {telemetry?.driverName && telemetry.driverName !== '--' && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                <User className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {telemetry.driverName}
                  {telemetry.driverMobile && telemetry.driverMobile !== '--'
                    ? ` · ${telemetry.driverMobile}`
                    : ''}
                </span>
              </div>
            )}
          </div>

          {/* Bottom Quick Status & Action Bar (Matches Store Detail Footer) */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSetManualStatus(bus.id, 'active')}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                  availability === 'active'
                    ? 'bg-[#16A34A] text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                }`}
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => onSetManualStatus(bus.id, 'inactive')}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                  availability === 'inactive'
                    ? 'bg-[#DC2626] text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/50'
                }`}
              >
                Inactive
              </button>
              {manualStatus && (
                <button
                  type="button"
                  onClick={() => onSetManualStatus(bus.id, null)}
                  className="px-1.5 py-1 rounded-md text-[10px] font-semibold text-[#0284C7] dark:text-sky-400 hover:bg-[#F0F9FF] dark:hover:bg-sky-950/40"
                >
                  Auto
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsPopoutOpen(false);
                  onLocate(bus);
                }}
                className="min-h-[34px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <LocateFixed className="w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400 shrink-0" />
                <span>Locate</span>
              </button>

              <button
                type="button"
                onClick={handleToggleEmbed}
                className="min-h-[34px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F8FAFC] dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Monitor className="w-3 h-3 shrink-0" />
                <span>Embed</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
