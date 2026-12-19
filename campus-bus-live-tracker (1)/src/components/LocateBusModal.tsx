import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BusFront,
  Crosshair,
  ExternalLink,
  Navigation,
  RefreshCw,
} from 'lucide-react';
import type { BusConfig, BusStatus } from '../config/busConfig';
import type { GeolocationStatus, LiveCoordinates } from '../hooks/useGeolocation';
import {
  calculateDistanceKm,
  formatDistanceLabel,
  getBusAvailabilityState,
  getCompassDirection,
  type LiveBusTelemetry,
} from '../types/bus';

interface LocateBusModalProps {
  bus: BusConfig | null;
  telemetry?: LiveBusTelemetry | null;
  manualStatus?: BusStatus | null;
  userCoords: LiveCoordinates | null;
  gpsStatus: GeolocationStatus;
  gpsError: string | null;
  onRetryGps: () => void;
  onClose: () => void;
}

export function LocateBusModal({
  bus,
  telemetry,
  manualStatus = null,
  userCoords,
  gpsStatus,
  gpsError,
  onRetryGps,
  onClose,
}: LocateBusModalProps) {
  const [mapFocus, setMapFocus] = useState<'route' | 'bus' | 'me'>('route');

  useEffect(() => {
    if (!bus) {
      return;
    }
    setMapFocus('route');

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [bus, onClose]);

  if (!bus) {
    return null;
  }

  const hasBusCoords =
    telemetry?.latitude !== null &&
    telemetry?.latitude !== undefined &&
    telemetry?.longitude !== null &&
    telemetry?.longitude !== undefined;

  const busLat = telemetry?.latitude ?? null;
  const busLng = telemetry?.longitude ?? null;
  const availability = getBusAvailabilityState(bus, manualStatus, telemetry);

  const distanceKm =
    userCoords && busLat !== null && busLng !== null
      ? calculateDistanceKm(userCoords.latitude, userCoords.longitude, busLat, busLng)
      : null;

  const direction =
    userCoords && busLat !== null && busLng !== null
      ? getCompassDirection(userCoords.latitude, userCoords.longitude, busLat, busLng)
      : null;

  let embedUrl = '';
  if (mapFocus === 'me' && userCoords) {
    embedUrl = `https://maps.google.com/maps?q=${userCoords.latitude},${userCoords.longitude}&z=16&output=embed`;
  } else if (mapFocus === 'bus' && busLat !== null && busLng !== null) {
    embedUrl = `https://maps.google.com/maps?q=${busLat},${busLng}&z=16&output=embed`;
  } else if (userCoords && busLat !== null && busLng !== null) {
    // Route / comparative view showing user GPS to the selected bus on Google Maps
    embedUrl = `https://maps.google.com/maps?saddr=${userCoords.latitude},${userCoords.longitude}&daddr=${busLat},${busLng}&output=embed`;
  } else if (busLat !== null && busLng !== null) {
    embedUrl = `https://maps.google.com/maps?q=${busLat},${busLng}&z=16&output=embed`;
  } else if (userCoords) {
    embedUrl = `https://maps.google.com/maps?q=${userCoords.latitude},${userCoords.longitude}&z=16&output=embed`;
  }

  const externalDirectionsUrl =
    userCoords && busLat !== null && busLng !== null
      ? `https://www.google.com/maps/dir/?api=1&origin=${userCoords.latitude},${userCoords.longitude}&destination=${busLat},${busLng}&travelmode=walking`
      : busLat !== null && busLng !== null
      ? `https://www.google.com/maps/search/?api=1&query=${busLat},${busLng}`
      : bus.url;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Locate yourself relative to ${bus.name}`}
      className="fixed inset-0 z-50 flex flex-col pt-safe bg-slate-50 dark:bg-slate-950"
    >
      {/* Top Header */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 h-14 bg-white dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F8FAFC] hover:bg-[#F0F9FF] dark:bg-slate-800 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back</span>
        </button>

        <div className="min-w-0 text-center">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {bus.name} · Locate Me
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
            {distanceKm !== null
              ? `${formatDistanceLabel(distanceKm)} (${direction})`
              : telemetry?.vehicleNo && telemetry.vehicleNo !== bus.name
              ? telemetry.vehicleNo
              : 'Live Bus Tracker'}
          </div>
        </div>

        <a
          href={externalDirectionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-3 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Google Maps</span>
        </a>
      </header>

      {/* GPS Prompt / Error Banner if user location is missing */}
      {!userCoords && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 shrink-0">
          <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>
              {gpsError ||
                (gpsStatus === 'prompt'
                  ? 'Allow location access to measure your distance and walking route to this bus.'
                  : 'Enable device GPS to see your position relative to this bus.')}
            </span>
          </div>
          <button
            type="button"
            onClick={onRetryGps}
            className="min-h-[40px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry GPS</span>
          </button>
        </div>
      )}

      {/* Interactive Google Maps Viewer */}
      <div className="relative flex-1 w-full bg-slate-100 dark:bg-slate-950">
        {embedUrl ? (
          <iframe
            key={`${bus.id}-${mapFocus}-${userCoords?.latitude.toFixed(4) ?? 'no-user'}-${busLat ?? 'no-bus'}`}
            src={embedUrl}
            title={`Google Map locating you and ${bus.name}`}
            allow="geolocation"
            referrerPolicy="no-referrer-when-downgrade"
            className="w-full h-full border-0 block"
          />
        ) : (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center">
            <BusFront className="w-10 h-10 text-slate-400 mb-2" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Coordinates Unavailable
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              Enable your GPS or refresh bus telemetry to display the map.
            </p>
          </div>
        )}
      </div>

      {/* Bottom Telemetry & Focus Switcher */}
      <footer className="bg-white dark:bg-slate-900 border-t border-[#E2E8F0] dark:border-slate-800 px-3 sm:px-5 py-2.5 pb-safe space-y-2 shrink-0">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700/70 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Navigation className="w-3 h-3 text-[#0284C7] dark:text-sky-400 shrink-0" />
              <span>Your GPS</span>
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-[11px] font-medium text-slate-900 dark:text-slate-100 truncate">
              {userCoords
                ? `${userCoords.latitude.toFixed(5)}, ${userCoords.longitude.toFixed(5)}`
                : 'Waiting for GPS...'}
            </div>
          </div>

          <div className="px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700/70 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <BusFront
                className={`w-3 h-3 shrink-0 ${
                  availability === 'active'
                    ? 'text-[#16A34A] dark:text-emerald-400'
                    : availability === 'inactive'
                    ? 'text-[#DC2626] dark:text-red-400'
                    : 'text-[#64748B] dark:text-slate-400'
                }`}
              />
              <span>{bus.name}</span>
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-[11px] font-medium text-slate-900 dark:text-slate-100 truncate">
              {hasBusCoords
                ? `${busLat!.toFixed(5)}, ${busLng!.toFixed(5)}`
                : telemetry?.status || 'No coordinates'}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMapFocus('route')}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mapFocus === 'route'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Me → Bus
            </button>
            <button
              type="button"
              onClick={() => setMapFocus('me')}
              disabled={!userCoords}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap disabled:opacity-45 ${
                mapFocus === 'me'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Crosshair className="w-3 h-3" />
              <span>My Spot</span>
            </button>
            <button
              type="button"
              onClick={() => setMapFocus('bus')}
              disabled={!hasBusCoords}
              className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45 ${
                mapFocus === 'bus'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Bus Spot
            </button>
          </div>

          <a
            href={bus.url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span>Bongo IoT</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
