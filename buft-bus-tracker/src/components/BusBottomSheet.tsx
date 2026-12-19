import React from 'react';
import {
  Clock,
  ExternalLink,
  Gauge,
  MapPin,
  MessageSquarePlus,
  Navigation,
  Phone,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BUS_ROUTES,
  getStatusColor,
  getStatusLabel,
  hasRealCoords,
  haversineKm,
} from '../data/campusData';
import type { BusVehicle, UserGpsLocation } from '../types/app';

interface BusBottomSheetProps {
  bus: BusVehicle | null;
  userLocation: UserGpsLocation | null;
  onClose: () => void;
  onAskAI: (prompt: string) => void;
  onReportSighting: (bus: BusVehicle) => void;
  onOpenLiveModal: (bus: BusVehicle) => void;
}

export const BusBottomSheet: React.FC<BusBottomSheetProps> = ({
  bus,
  userLocation,
  onClose,
  onAskAI,
  onReportSighting,
  onOpenLiveModal,
}) => {
  if (!bus) return null;

  const isReal = hasRealCoords(bus);
  const effectiveStatus = isReal ? bus.status : 'Unknown';
  const statusLabel = bus.rawStatus ? `${bus.rawStatus} (Live)` : getStatusLabel(bus);
  const statusColorHex = getStatusColor(effectiveStatus);
  const route = BUS_ROUTES.find((r) => r.id === bus.routeId);

  const distUserKm =
    isReal && userLocation && bus.lat !== null && bus.lng !== null
      ? haversineKm(bus.lat, bus.lng, userLocation.lat, userLocation.lng)
      : null;

  const statusTextClass =
    effectiveStatus === 'Active'
      ? 'text-[#16A34A] dark:text-green-400'
      : effectiveStatus === 'Inactive'
      ? 'text-[#DC2626] dark:text-red-400'
      : 'text-[#6B7280] dark:text-slate-400';

  return (
    <div
      className="fixed inset-x-0 bottom-[68px] lg:bottom-4 lg:left-auto lg:right-4 lg:w-[400px] z-[650] px-2 lg:px-0 pointer-events-none"
      role="dialog"
      aria-label={`${bus.vehicleName} tracking details`}
    >
      <div className="pointer-events-auto animate-sheet-up bg-white dark:bg-slate-900 rounded-t-3xl lg:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden max-h-[68vh] flex flex-col">
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5 mb-1 lg:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 pt-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-12 h-12 rounded-2xl flex flex-col items-center justify-center shrink-0 text-white shadow-sm"
              style={{ backgroundColor: statusColorHex }}
            >
              <span className="text-[9px] font-semibold leading-none opacity-85 uppercase">
                {bus.label === 'Hire' ? 'Hire' : 'Bus'}
              </span>
              <span className="text-sm font-extrabold font-mono-num leading-tight">
                {bus.label === 'Hire' ? 'Van' : bus.label}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className={`font-bold ${statusTextClass}`}>{statusLabel}</span>
                {bus.isCached ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Cached / Not Live
                  </span>
                ) : bus.syncState === 'Timeout' || bus.syncState === 'CORS/Frame Blocked' ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                    {bus.syncState}
                  </span>
                ) : null}
                {bus.sinceDuration && isReal && !bus.isCached && (
                  <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    since {bus.sinceDuration}
                  </span>
                )}
              </div>
              <h3 className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                {bus.vehicleName} — {bus.originLabel}
              </h3>
              <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 truncate">
                {bus.plateLabel || (isReal && bus.lat !== null && bus.lng !== null
                  ? `${bus.lat.toFixed(5)}, ${bus.lng.toFixed(5)}`
                  : 'No BongoIoT link assigned')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Close bus details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Telemetry Body */}
        <div className="px-4 py-3 overflow-y-auto custom-scrollbar space-y-3.5">
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <Gauge className="w-3.5 h-3.5" style={{ color: statusColorHex }} />
                Speed
              </div>
              <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-white">
                {isReal && bus.speedKmh !== null ? (
                  <>
                    {bus.speedKmh} <span className="text-[11px] font-medium text-slate-500">km/h</span>
                  </>
                ) : (
                  <span className="text-sm text-slate-400">—</span>
                )}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <Clock className="w-3.5 h-3.5 text-[#EA580C]" />
                Campus ETA
              </div>
              <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-white">
                {isReal && bus.etaCampusMin !== null ? (
                  <>
                    {bus.etaCampusMin} <span className="text-[11px] font-medium text-slate-500">min</span>
                  </>
                ) : (
                  <span className="text-sm text-slate-400">—</span>
                )}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <Navigation className="w-3.5 h-3.5 text-blue-600" />
                From You
              </div>
              <div className="mt-1 text-base font-bold font-mono-num text-slate-900 dark:text-white">
                {distUserKm !== null ? (
                  <>
                    {distUserKm.toFixed(1)} <span className="text-[11px] font-medium text-slate-500">km</span>
                  </>
                ) : (
                  <span className="text-sm text-slate-400">—</span>
                )}
              </div>
            </div>
          </div>

          {isReal && bus.lat !== null && bus.lng !== null ? (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-1 text-xs">
              <div className="flex items-start gap-1.5 text-slate-800 dark:text-slate-100 font-semibold font-bangla">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: statusColorHex }} />
                <span>{bus.liveLocationText || `${bus.lat.toFixed(5)}, ${bus.lng.toFixed(5)}`}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-slate-500 dark:text-slate-400 pl-5">
                <span>
                  {bus.lat.toFixed(5)}, {bus.lng.toFixed(5)}
                </span>
                <span>GPS: {bus.lastUpdated}</span>
              </div>
              {bus.distanceCampusKm !== null && (
                <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 pl-5">
                  {bus.distanceCampusKm.toFixed(1)} km from BUFT Campus
                </div>
              )}
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Pending Link Sync — no fresh live coordinates received for {bus.vehicleName} yet. Open its tracking link on{' '}
              <a
                href={bus.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#00875A] dark:text-emerald-400 hover:underline"
              >
                sms.buft.ac.bd
              </a>{' '}
              or post a crowd sighting.
            </div>
          )}

          {route && (
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Route Reference ({route.areaGroup})
              </div>
              <div className="space-y-1.5 pl-1">
                {route.stops.map((stop, i) => (
                  <div key={stop.name} className="flex items-center gap-2.5 text-xs">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        i === route.stops.length - 1
                          ? 'bg-[#00875A]'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                    <span className="truncate text-slate-600 dark:text-slate-300">{stop.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1">
            <span>
              Driver: <strong className="text-slate-900 dark:text-white">{bus.driverName}</strong>
            </span>
            <a
              href={`tel:${bus.driverPhone.replace(/[^0-9+]/g, '')}`}
              className="inline-flex items-center gap-1.5 text-[#00875A] dark:text-emerald-400 font-semibold font-mono-num hover:underline"
            >
              <Phone className="w-3.5 h-3.5" />
              {bus.driverPhone}
            </a>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenLiveModal(bus)}
            className="flex-1 min-h-[44px] px-3 rounded-2xl bg-[#00875A] hover:bg-[#006B47] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Live View
          </button>
          <a
            href={bus.trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1 hover:border-[#00875A] transition whitespace-nowrap"
            title="Open BongoIoT link in new tab"
            aria-label="Open BongoIoT link in new tab"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#00875A]" />
            <span className="hidden sm:inline">New Tab</span>
          </a>
          <button
            type="button"
            onClick={() => onReportSighting(bus)}
            className="min-h-[44px] px-3 rounded-2xl bg-[#EA580C] hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Report
          </button>
          <button
            type="button"
            onClick={() =>
              onAskAI(
                `Where is ${bus.vehicleName} (${bus.originLabel}) right now, what is its driver contact and status?`
              )
            }
            className="min-h-[44px] px-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1 hover:border-[#00875A] transition cursor-pointer whitespace-nowrap"
            aria-label="Ask AI about this bus"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#00875A]" />
            AI
          </button>
        </div>
      </div>
    </div>
  );
};
