import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  Gauge,
  LocateFixed,
  Navigation,
  RefreshCw,
} from 'lucide-react';
import { APP_CONFIG } from '../config/busConfig';
import type { GeolocationStatus, LiveCoordinates } from '../hooks/useGeolocation';
import { calculateDistanceKm } from '../types/bus';

interface MyLocationMapProps {
  status: GeolocationStatus;
  coords: LiveCoordinates | null;
  errorMessage: string | null;
  lastUpdated: number | null;
  onRetry: () => void;
  compact?: boolean;
  isDark?: boolean;
}

function formatSpeed(speedMetersPerSec: number | null): string {
  if (speedMetersPerSec === null || Number.isNaN(speedMetersPerSec)) {
    return '0.0 km/h';
  }
  const kmh = speedMetersPerSec * 3.6;
  return kmh < 0.5 ? 'Stationary' : `${kmh.toFixed(1)} km/h`;
}

function formatCoord(value: number, posChar: string, negChar: string): string {
  const dir = value >= 0 ? posChar : negChar;
  return `${Math.abs(value).toFixed(5)}° ${dir}`;
}

export function MyLocationMap({
  status,
  coords,
  errorMessage,
  lastUpdated,
  onRetry,
  compact = false,
  isDark = false,
}: MyLocationMapProps) {
  const [mapCenter, setMapCenter] = useState<[number, number]>(() =>
    coords ? [coords.latitude, coords.longitude] : APP_CONFIG.defaultMapCenter
  );
  const [autoFollow, setAutoFollow] = useState(true);
  const [centerTick, setCenterTick] = useState(0);

  // Smoothly update the embedded Google Map center on initial GPS lock or >25m movement
  useEffect(() => {
    if (!coords || !autoFollow) {
      return;
    }
    const movedKm = calculateDistanceKm(
      mapCenter[0],
      mapCenter[1],
      coords.latitude,
      coords.longitude
    );
    if (movedKm > 0.025 || centerTick === 0) {
      setMapCenter([coords.latitude, coords.longitude]);
    }
  }, [coords, autoFollow, mapCenter, centerTick]);

  const handleCenterOnMe = useCallback(() => {
    setAutoFollow(true);
    if (coords) {
      setMapCenter([coords.latitude, coords.longitude]);
      setCenterTick((n) => n + 1);
    } else {
      onRetry();
    }
  }, [coords, onRetry]);

  const activeLat = coords ? coords.latitude : mapCenter[0];
  const activeLng = coords ? coords.longitude : mapCenter[1];

  const embedUrl = `https://maps.google.com/maps?q=${activeLat},${activeLng}&z=${APP_CONFIG.defaultMapZoom}&output=embed`;
  const externalGoogleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${activeLat},${activeLng}`;

  const isErrorState =
    status === 'denied' ||
    status === 'unavailable' ||
    status === 'timeout' ||
    status === 'unsupported';

  const statusText =
    status === 'watching' && coords
      ? 'GPS Live'
      : status === 'prompt'
      ? 'Acquiring GPS...'
      : status === 'denied'
      ? 'Permission Denied'
      : status === 'timeout'
      ? 'Signal Timeout'
      : 'GPS Unavailable';

  return (
    <section
      aria-label="My live GPS location on Google Maps"
      className="flex flex-col bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#E2E8F0] dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <Navigation className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            My Location
          </h2>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span
            className={`text-xs font-medium whitespace-nowrap shrink-0 ${
              status === 'watching' && coords
                ? 'text-[#16A34A] dark:text-emerald-400'
                : isErrorState
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-[#0284C7] dark:text-sky-400'
            }`}
          >
            {statusText}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCenterOnMe}
            className="min-h-[44px] px-3 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] active:scale-[0.98] text-white text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
          >
            <Crosshair className="w-4 h-4 shrink-0" />
            <span>Center on Me</span>
          </button>

          <a
            href={externalGoogleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in Google Maps App"
            title="Open in Google Maps App"
            className="min-h-[44px] px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Google Maps App</span>
          </a>
        </div>
      </div>

      {/* Permission / Error Fallback Banner */}
      {isErrorState && errorMessage && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60"
        >
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{errorMessage}</p>
          </div>
          {status !== 'unsupported' && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry GPS</span>
            </button>
          )}
        </div>
      )}

      {/* Interactive Google Maps Embed Viewer */}
      <div
        className={`relative w-full ${
          compact ? 'h-56 sm:h-64 lg:h-[380px]' : 'h-[56vh] min-h-[340px] lg:h-[620px]'
        } bg-slate-100 dark:bg-slate-800`}
      >
        <iframe
          key={`${mapCenter[0].toFixed(4)}-${mapCenter[1].toFixed(4)}-${centerTick}`}
          src={embedUrl}
          title="My live GPS location on Google Maps"
          allow="geolocation"
          referrerPolicy="no-referrer-when-downgrade"
          className={`w-full h-full border-0 block ${
            isDark ? 'brightness-90 contrast-105' : ''
          }`}
        />

        {/* Waiting for first GPS fix overlay */}
        {status === 'prompt' && !coords && (
          <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-center justify-center">
            <div className="px-3.5 py-2 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-sm text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2 backdrop-blur-sm">
              <LocateFixed className="w-4 h-4 text-sky-600 dark:text-sky-400 animate-spin" />
              <span>Allow location access to pin your live position</span>
            </div>
          </div>
        )}
      </div>

      {/* Live Telemetry Footer (Coordinates, Accuracy, Speed) */}
      <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70">
        <div className="px-3 py-2.5 min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Coordinates
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 truncate">
            {coords
              ? `${formatCoord(coords.latitude, 'N', 'S')}, ${formatCoord(
                  coords.longitude,
                  'E',
                  'W'
                )}`
              : 'Waiting...'}
          </div>
        </div>

        <div className="px-3 py-2.5 min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Gauge className="w-3 h-3 shrink-0" />
            <span>Speed</span>
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 truncate">
            {coords ? formatSpeed(coords.speed) : '—'}
          </div>
        </div>

        <div className="px-3 py-2.5 min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Accuracy
          </div>
          <div className="mt-0.5 text-xs font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 truncate">
            {coords
              ? `±${Math.round(coords.accuracy)} m`
              : lastUpdated
              ? 'Cached'
              : '—'}
          </div>
        </div>
      </div>
    </section>
  );
}
