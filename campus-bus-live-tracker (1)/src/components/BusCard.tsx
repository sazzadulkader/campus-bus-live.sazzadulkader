import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  AlertTriangle,
  Clock,
  Eye,
  LocateFixed,
  MapPin,
  Maximize2,
  Navigation,
  Phone,
  Route,
  X,
} from 'lucide-react';
import {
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
  toTelHref,
  type BusAvailabilityState,
  type BusBoardEntry,
  type LiveBusTelemetry,
  type RecentlySeenEntry,
} from '../types/bus';
import { FluentBus3DIcon } from './FluentBus3DIcon';

interface BusCardProps {
  bus: BusConfig;
  index: number;
  telemetry?: LiveBusTelemetry | null;
  boardEntry?: BusBoardEntry | null;
  manualStatus?: BusStatus | null;
  lastSeenEntry?: RecentlySeenEntry | null;
  isHighlighted?: boolean;
  isNearest?: boolean;
  nearestDistanceLabel?: string | null;
  nowTick?: number;
  isEditStatusMode?: boolean;
  userCoords?: LiveCoordinates | null;
  isCheckingStatus?: boolean;
  globalRefreshTick: number;
  onExpand: (bus: BusConfig) => void;
  onLocate: (bus: BusConfig) => void;
  onReportIssue?: (busId: number) => void;
  onSetManualStatus: (busId: number, status: BusStatus | null) => void;
  onRecordSeen: (busId: number) => void;
}

export function BusCard({
  bus,
  index,
  telemetry,
  boardEntry = null,
  manualStatus = null,
  lastSeenEntry = null,
  isHighlighted = false,
  isNearest = false,
  nearestDistanceLabel = null,
  nowTick,
  isEditStatusMode = false,
  userCoords = null,
  isCheckingStatus = false,
  onExpand,
  onLocate,
  onReportIssue,
  onSetManualStatus,
  onRecordSeen,
}: BusCardProps) {
  const [isPopoutOpen, setIsPopoutOpen] = useState(false);
  const [popoutAlign, setPopoutAlign] = useState<'left' | 'right' | 'center'>('center');
  const slotRef = useRef<HTMLDivElement | null>(null);

  const availability = getBusAvailabilityState(bus, manualStatus, telemetry);

  useEffect(() => {
    if (!isPopoutOpen) {
      return;
    }

    const handlePointerDown = (event: globalThis.MouseEvent | TouchEvent) => {
      if (slotRef.current && !slotRef.current.contains(event.target as Node)) {
        setIsPopoutOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPopoutOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPopoutOpen]);

  const computePopoutAlign = () => {
    const rect = slotRef.current?.getBoundingClientRect();
    if (!rect) {
      return 'center' as const;
    }
    const vw = window.innerWidth;
    const popoutWidth = Math.min(316, vw - 24);
    const center = rect.left + rect.width / 2;
    if (center - popoutWidth / 2 < 12) {
      return 'left' as const;
    }
    if (center + popoutWidth / 2 > vw - 12) {
      return 'right' as const;
    }
    return 'center' as const;
  };

  const togglePopout = () => {
    setIsPopoutOpen((prev) => {
      if (!prev) {
        setPopoutAlign(computePopoutAlign());
      }
      return !prev;
    });
  };

  const handleCardClick = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('button, a')) {
      return;
    }
    togglePopout();
  };

  const resolvedLat = telemetry?.latitude ?? boardEntry?.lat ?? bus.lat ?? null;
  const resolvedLng = telemetry?.longitude ?? boardEntry?.lng ?? bus.lng ?? null;

  const hasBusCoords =
    typeof resolvedLat === 'number' &&
    Number.isFinite(resolvedLat) &&
    typeof resolvedLng === 'number' &&
    Number.isFinite(resolvedLng);

  const hasRealLocation =
    Boolean(telemetry?.location) &&
    telemetry?.location !== 'Location unavailable' &&
    telemetry?.location !== 'Open See for live Bongo IoT view' &&
    telemetry?.location !== 'Feed temporarily unreachable';

  const distanceText =
    userCoords && hasBusCoords
      ? `${formatDistanceLabel(
          calculateDistanceKm(
            userCoords.latitude,
            userCoords.longitude,
            resolvedLat!,
            resolvedLng!
          )
        )} · ${getCompassDirection(
          userCoords.latitude,
          userCoords.longitude,
          resolvedLat!,
          resolvedLng!
        )}`
      : null;

  const routePath = boardEntry?.routePath || bus.routePath || '';
  const driverName = boardEntry?.driverName || bus.driverName || telemetry?.driverName || '';
  const driverPhone = boardEntry?.driverPhone || bus.driverPhone || telemetry?.driverMobile || '';
  const conductorName = boardEntry?.conductorName || bus.conductorName || '';
  const conductorPhone = boardEntry?.conductorPhone || bus.conductorPhone || '';
  const driverTelHref = toTelHref(driverPhone);
  const conductorTelHref = toTelHref(conductorPhone);
  const busCode = String(bus.id).padStart(2, '0');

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

  const enterDelayMs = Math.min(index * 24, 360);

  return (
    <div
      ref={slotRef}
      id={`bus-card-${bus.id}`}
      style={{ ['--enter-delay' as string]: `${enterDelayMs}ms` }}
      className={`fluent-card-slot fluent-card-enter relative scroll-mt-24 ${
        isPopoutOpen ? 'z-40' : 'z-0'
      }`}
    >
      <article
        onClick={handleCardClick}
        className={`relative h-full flex flex-col bg-white dark:bg-slate-900 border rounded-2xl overflow-hidden shadow-xs cursor-pointer transition-colors ${
          isNearest
            ? 'border-[#16A34A] dark:border-emerald-500 ring-1 ring-[#16A34A]/30'
            : isHighlighted || isPopoutOpen
            ? 'ring-2 ring-[#0284C7] ring-offset-2 ring-offset-[#F0F9FF] dark:ring-offset-slate-950 border-[#0284C7] dark:border-sky-500 shadow-lg'
            : availability === 'active'
            ? 'border-emerald-200 dark:border-emerald-900/70 hover:border-emerald-300 dark:hover:border-emerald-700'
            : availability === 'inactive'
            ? 'border-red-200 dark:border-red-900/60 hover:border-red-300 dark:hover:border-red-700'
            : 'border-[#E2E8F0] dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        {/* Card Header: Standalone Animated Emoji Sticker + Bus Name & Status Pill */}
        <div className="relative z-10 px-2.5 py-2.5 sm:px-3.5 sm:py-3 border-b border-slate-100 dark:border-slate-800/80 space-y-2">
          {isNearest && nearestDistanceLabel && (
            <div className="flex items-center justify-between gap-2 pb-0.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#16A34A] text-white text-[10px] font-bold tracking-wide whitespace-nowrap">
                <Navigation className="w-2.5 h-2.5 shrink-0" />
                <span>NEAREST · {nearestDistanceLabel}</span>
              </span>
            </div>
          )}

          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={togglePopout}
              aria-expanded={isPopoutOpen}
              aria-label={`Open large card for ${bus.name}`}
              title="Tap to enlarge card"
              className="shrink-0 bg-transparent border-0 p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] rounded-xl transition-transform active:scale-95"
            >
              <FluentBus3DIcon status={availability} code={busCode} size="sm" />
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

        {/* Card Body: Board Route + Verified Telemetry + Distance + "See" & "Locate" Actions */}
        <div className="relative z-10 flex-1 flex flex-col justify-between p-2.5 sm:p-3.5 gap-2.5 bg-[#F8FAFC]/70 dark:bg-slate-950/35">
          <div className="space-y-1.5 min-w-0">
            {boardEntry && boardEntry.destination ? (
              <div className="space-y-0.5 min-w-0">
                <div
                  className={`inline-flex max-w-full items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] sm:text-[11px] font-semibold leading-tight ${
                    boardEntry.source === 'local'
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/70'
                      : 'bg-[#F0F9FF] dark:bg-sky-950/50 text-[#0369A1] dark:text-sky-200 border-sky-200 dark:border-sky-800/70'
                  }`}
                >
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{boardEntry.destination}</span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {boardEntry.source === 'local'
                    ? `Local only · ${formatRelativeTime(boardEntry.updatedAt, nowTick)}`
                    : boardEntry.source === 'default'
                    ? 'Static route fallback'
                    : `Board updated ${formatRelativeTime(boardEntry.updatedAt, nowTick)}`}
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                Board: not posted yet
              </div>
            )}

            {routePath && (
              <div className="flex items-start gap-1 text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                <Route className="w-3 h-3 text-[#0284C7] dark:text-sky-400 shrink-0 mt-0.5" />
                <span className="line-clamp-2">{routePath}</span>
              </div>
            )}

            <div className="text-[11px] sm:text-xs font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 truncate">
              {telemetry?.vehicleNo && telemetry.vehicleNo !== bus.name
                ? telemetry.vehicleNo
                : 'Campus Bus'}
            </div>
            {hasRealLocation && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2">
                {telemetry!.location}
              </p>
            )}
            <div className="pt-0.5 flex items-center gap-1 text-[11px] font-mono tabular-nums font-medium text-[#0284C7] dark:text-sky-400 truncate">
              <Navigation className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {distanceText ?? (userCoords ? 'No bus coordinates' : 'Enable GPS to locate')}
              </span>
            </div>

            {driverTelHref && (
              <a
                href={driverTelHref}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-[#16A34A] dark:text-emerald-400 hover:underline"
              >
                <Phone className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  Call Driver{driverName ? ` (${driverName})` : ''}
                </span>
              </a>
            )}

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
      </article>

      {isPopoutOpen && (
        <div
          className={`absolute top-[-8px] z-50 w-[min(316px,calc(100vw-1.5rem))] ${popoutAlignClass}`}
        >
          <div
            role="dialog"
            aria-label={`${bus.name} enlarged card`}
            className="fluent-popout-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden"
          >
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <FluentBus3DIcon status={availability} code={busCode} size="lg" elevated />

                  <div className="min-w-0 flex-1">
                    {isNearest && nearestDistanceLabel && (
                      <span className="mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#16A34A] text-white text-[10px] font-bold tracking-wide whitespace-nowrap">
                        <Navigation className="w-2.5 h-2.5 shrink-0" />
                        <span>NEAREST · {nearestDistanceLabel}</span>
                      </span>
                    )}
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight break-words">
                      {bus.name}
                    </h3>
                    <button
                      type="button"
                      onClick={handleCycleStatus}
                      title="Tap to mark Active, Inactive, or Unknown"
                      className={`mt-1.5 max-w-full inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-tight transition-opacity hover:opacity-85 ${statusPillClass}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate font-mono tabular-nums">{statusLabel}</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsPopoutOpen(false)}
                  aria-label={`Close large card for ${bus.name}`}
                  className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 bg-[#F8FAFC]/80 dark:bg-slate-950/50 space-y-3">
              {boardEntry && boardEntry.destination && (
                <div
                  className={`rounded-xl border px-3 py-2 space-y-0.5 ${
                    boardEntry.source === 'local'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70'
                      : 'bg-[#F0F9FF] dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/70'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0369A1] dark:text-sky-200">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">{boardEntry.destination}</span>
                  </div>
                  {boardEntry.note && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {boardEntry.note}
                    </div>
                  )}
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {boardEntry.source === 'local'
                      ? `Local only (this device) · ${formatRelativeTime(boardEntry.updatedAt, nowTick)}`
                      : boardEntry.source === 'default'
                      ? 'Static route fallback'
                      : `Board updated ${formatRelativeTime(boardEntry.updatedAt, nowTick)}`}
                  </div>
                </div>
              )}

              <div className="space-y-1.5 text-xs">
                <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                  {telemetry?.vehicleNo && telemetry.vehicleNo !== bus.name
                    ? telemetry.vehicleNo
                    : 'Campus Bus'}
                </div>

                {hasRealLocation && (
                  <p className="text-slate-600 dark:text-slate-300 leading-snug">
                    {telemetry!.location}
                  </p>
                )}

                <div className="flex items-center gap-1.5 font-mono tabular-nums font-medium text-[#0284C7] dark:text-sky-400">
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {distanceText ?? (userCoords ? 'No bus coordinates' : 'Enable GPS to locate')}
                  </span>
                </div>

                {routePath && (
                  <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 space-y-0.5">
                    <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <Route className="w-3 h-3 text-[#0284C7]" />
                      <span>Route Path / Road Used</span>
                    </div>
                    <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200 leading-snug">
                      {routePath}
                    </p>
                  </div>
                )}

                {/* Driver & Conductor Info with One-Tap Call */}
                <div className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-slate-500 dark:text-slate-400">Driver: </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {driverName || 'Not assigned'}
                      </span>
                    </div>
                    {driverTelHref ? (
                      <a
                        href={driverTelHref}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-[10px] font-semibold"
                      >
                        <Phone className="w-3 h-3" />
                        <span>Call</span>
                      </a>
                    ) : (
                      <span className="text-[10px] text-slate-400">No phone</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-slate-500 dark:text-slate-400">Conductor: </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {conductorName || 'Not assigned'}
                      </span>
                    </div>
                    {conductorTelHref ? (
                      <a
                        href={conductorTelHref}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-[10px] font-semibold"
                      >
                        <Phone className="w-3 h-3" />
                        <span>Call</span>
                      </a>
                    ) : (
                      <span className="text-[10px] text-slate-400">No phone</span>
                    )}
                  </div>
                </div>

                {lastSeenEntry && (
                  <div className="flex items-center gap-1.5 font-semibold text-[#16A34A] dark:text-emerald-400">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Recently Seen · {formatRelativeTime(lastSeenEntry.lastSeenAt, nowTick)}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={bus.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onRecordSeen(bus.id)}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap shadow-xs"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>See</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    setIsPopoutOpen(false);
                    onLocate(bus);
                  }}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 active:scale-[0.98] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-[#0284C7] dark:text-sky-400 shrink-0" />
                  <span>Locate</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPopoutOpen(false);
                    onExpand(bus);
                  }}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Full View</span>
                </button>

                {onReportIssue && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPopoutOpen(false);
                      onReportIssue(bus.id);
                    }}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/35 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Report</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
