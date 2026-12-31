import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  Map as MapIcon,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  X,
} from 'lucide-react';
import { BUFT_CAMPUS, getStatusColor, hasRealCoords } from '../data/campusData';
import { createCoachBusIcon } from '../utils/busIcon';
import type { BusVehicle } from '../types/app';

interface BongoIotModalProps {
  bus: BusVehicle | null;
  onClose: () => void;
  onRetrySync?: (bus: BusVehicle) => Promise<void>;
}

function createModalBusIcon(bus: BusVehicle, isReal: boolean): L.DivIcon {
  return createCoachBusIcon(bus, { isSelected: true, isReal, showCachedDot: false });
}

function createCampusPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'buft-campus-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
      <div style="background:#004D34;color:#FFFFFF;font-size:10px;font-weight:800;padding:2px 7px;border-radius:9999px;border:1.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">BUFT Campus</div>
      <div style="width:10px;height:10px;border-radius:9999px;background:#00875A;border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(0,0,0,0.35);margin-top:2px;"></div>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export const BongoIotModal: React.FC<BongoIotModalProps> = ({ bus, onClose, onRetrySync }) => {
  const [viewMode, setViewMode] = useState<'map' | 'embed'>('map');
  const [retrying, setRetrying] = useState(false);
  const autoRetriedKeyRef = useRef<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const busMarkerRef = useRef<L.Marker | null>(null);
  const busAnchorRef = useRef<L.CircleMarker | null>(null);

  const isBongoIotUrl = (() => {
    if (!bus) return false;
    try {
      const parsed = new URL(bus.trackingUrl);
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname.toLowerCase() === 'app.bongoiot.com' &&
        parsed.pathname === '/jsp/quickview.jsp'
      );
    } catch {
      return false;
    }
  })();

  // Always default to the instant Live Map view when opening a bus modal
  useEffect(() => {
    if (!bus) {
      autoRetriedKeyRef.current = null;
      return;
    }
    setViewMode('map');
  }, [bus?.id]);

  // If the user opened a bus while showing Cached / Not Live, auto-refresh once via backend proxy
  useEffect(() => {
    if (!bus || !onRetrySync || !isBongoIotUrl || !bus.isCached) return;
    if (autoRetriedKeyRef.current === bus.id) return;
    autoRetriedKeyRef.current = bus.id;
    let active = true;
    setRetrying(true);
    onRetrySync(bus).finally(() => {
      if (active) setRetrying(false);
    });
    return () => {
      active = false;
    };
  }, [bus?.id, bus?.isCached, isBongoIotUrl, onRetrySync]);

  // Initialize and tear down the instant Leaflet + Google Maps Traffic preview
  useEffect(() => {
    if (!bus || viewMode !== 'map' || !mapContainerRef.current) return;
    const isReal = hasRealCoords(bus);
    const targetLat = isReal ? bus.lat! : BUFT_CAMPUS.lat;
    const targetLng = isReal ? bus.lng! : BUFT_CAMPUS.lng;
    const startZoom = isReal ? 16 : 13;

    const map = L.map(mapContainerRef.current, {
      center: [targetLat, targetLng],
      zoom: startZoom,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}', {
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      maxZoom: 20,
    }).addTo(map);

    L.marker([BUFT_CAMPUS.lat, BUFT_CAMPUS.lng], {
      icon: createCampusPinIcon(),
      interactive: false,
    }).addTo(map);

    if (isReal) {
      busAnchorRef.current = L.circleMarker([targetLat, targetLng], {
        radius: 4,
        color: '#FFFFFF',
        weight: 1.5,
        fillColor: '#0F172A',
        fillOpacity: 0.9,
        interactive: false,
      }).addTo(map);

      busMarkerRef.current = L.marker([targetLat, targetLng], {
        icon: createModalBusIcon(bus, true),
        zIndexOffset: 500,
      }).addTo(map);
    }

    mapInstanceRef.current = map;
    const resizeTimer = setTimeout(() => map.invalidateSize(), 120);

    return () => {
      clearTimeout(resizeTimer);
      busMarkerRef.current = null;
      busAnchorRef.current = null;
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [bus?.id, viewMode]);

  // Smoothly update live bus marker position, heading, and status as telemetry streams in
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!bus || viewMode !== 'map' || !map) return;
    const isReal = hasRealCoords(bus);
    if (!isReal) return;

    const latLng: L.LatLngExpression = [bus.lat!, bus.lng!];
    if (busAnchorRef.current) {
      busAnchorRef.current.setLatLng(latLng);
    } else {
      busAnchorRef.current = L.circleMarker(latLng, {
        radius: 4,
        color: '#FFFFFF',
        weight: 1.5,
        fillColor: '#0F172A',
        fillOpacity: 0.9,
        interactive: false,
      }).addTo(map);
    }

    if (busMarkerRef.current) {
      busMarkerRef.current.setLatLng(latLng);
      busMarkerRef.current.setIcon(createModalBusIcon(bus, true));
    } else {
      busMarkerRef.current = L.marker(latLng, {
        icon: createModalBusIcon(bus, true),
        zIndexOffset: 500,
      }).addTo(map);
    }
  }, [bus?.lat, bus?.lng, bus?.heading, bus?.status, bus?.isCached, viewMode]);

  if (!bus) return null;

  const isReal = hasRealCoords(bus);
  const colorHex = getStatusColor(isReal ? bus.status : 'Unknown');
  const statusText = bus.rawStatus
    ? `${bus.rawStatus}${bus.speedKmh ? ` · ${bus.speedKmh} km/h` : ''}`
    : isReal
    ? bus.status
    : 'Pending Sync';

  const handleRetry = async () => {
    if (!onRetrySync) return;
    setRetrying(true);
    try {
      await onRetrySync(bus);
    } finally {
      setRetrying(false);
    }
  };

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (isReal) {
      map.flyTo([bus.lat!, bus.lng!], 16, { duration: 0.45 });
    } else {
      map.flyTo([BUFT_CAMPUS.lat, BUFT_CAMPUS.lng], 13, { duration: 0.45 });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[900] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Live Tracker for ${bus.vehicleName}`}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl h-[86dvh] sm:h-[82vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden animate-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl text-white flex flex-col items-center justify-center shrink-0 shadow-sm"
              style={{ backgroundColor: colorHex }}
            >
              <span className="text-[8px] font-semibold uppercase opacity-90 leading-none">
                {bus.label === 'Hire' ? 'Hire' : 'Bus'}
              </span>
              <span className="text-xs font-extrabold font-mono-num leading-tight">
                {bus.label === 'Hire' ? 'Van' : bus.label}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {bus.vehicleName} — {bus.originLabel}
                </h2>
                {bus.isCached ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 shrink-0">
                    {retrying ? 'Syncing Live...' : 'Cached / Not Live'}
                  </span>
                ) : isReal ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                    Live
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-bangla">
                {bus.plateLabel ? `${bus.plateLabel} · ` : ''}
                {bus.liveLocationText || bus.driverName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={`tel:${bus.driverPhone.replace(/[^0-9+]/g, '')}`}
              className="min-h-[38px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1"
              title={`Call ${bus.driverName} (${bus.driverPhone})`}
            >
              <Phone className="w-3.5 h-3.5 text-[#00875A]" />
              <span className="hidden md:inline font-mono-num">{bus.driverPhone}</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
              aria-label="Close live tracker modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Telemetry Summary Strip + View Mode Switch */}
        <div className="shrink-0 px-4 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1 font-semibold" style={{ color: colorHex }}>
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              {statusText}
            </span>
            {bus.lat !== null && bus.lng !== null && (
              <span className="font-mono-num text-slate-500 dark:text-slate-400">
                ({bus.lat.toFixed(5)}, {bus.lng.toFixed(5)})
              </span>
            )}
            <span className="font-mono-num text-slate-500 dark:text-slate-400">
              · GPS: {bus.lastUpdated}
            </span>
          </div>

          {isBongoIotUrl && (
            <div className="inline-flex items-center rounded-lg bg-slate-200/80 dark:bg-slate-700/70 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                  viewMode === 'map'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <MapIcon className="w-3 h-3" />
                Live Map
              </button>
              <button
                type="button"
                onClick={() => setViewMode('embed')}
                className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                  viewMode === 'embed'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <ExternalLink className="w-3 h-3" />
                BongoIoT Embed
              </button>
            </div>
          )}
        </div>

        {/* Main Body: Instant Live Map (default) or optional BongoIoT Embed */}
        <div className="relative flex-1 min-h-0 bg-slate-100 dark:bg-slate-950">
          {!isBongoIotUrl ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-200 dark:bg-slate-800 flex items-center justify-center">
                <MapPin className="w-6 h-6 text-[#6B7280]" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Unique BongoIoT Link Not Assigned Yet
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md leading-relaxed">
                {bus.vehicleName} ({bus.originLabel} · {bus.driverName}) does not have a unique BongoIoT quickview URL yet. Open the official university portal below.
              </p>
              <a
                href={bus.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-5 rounded-2xl bg-[#00875A] hover:bg-[#006B47] text-white text-xs font-semibold inline-flex items-center gap-2 transition"
              >
                <ExternalLink className="w-4 h-4" />
                Open in New Tab
              </a>
            </div>
          ) : viewMode === 'map' ? (
            <>
              <div ref={mapContainerRef} className="w-full h-full z-0" />

              {/* Re-center Map Control */}
              <button
                type="button"
                onClick={handleRecenter}
                className="absolute top-3 right-3 z-[400] w-10 h-10 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-md text-slate-800 dark:text-slate-100 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-slate-800 cursor-pointer"
                title="Re-center on bus"
                aria-label="Re-center map on bus"
              >
                <Crosshair className="w-4 h-4 text-[#00875A]" />
              </button>

              {/* Compact Floating Live Details Overlay */}
              <div className="absolute inset-x-3 bottom-3 z-[400] pointer-events-none flex justify-center">
                <div className="pointer-events-auto w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {bus.liveLocationText || (isReal ? 'Live GPS position pinned' : 'Waiting for live GPS fix')}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10.5px] text-slate-500 dark:text-slate-400">
                      {bus.heading !== null && Number.isFinite(bus.heading) && (
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Navigation className="w-3 h-3 text-[#00875A]" />
                          {Math.round(bus.heading)}°
                        </span>
                      )}
                      {bus.speedKmh !== null && bus.speedKmh !== undefined && (
                        <span className="font-mono-num">{bus.speedKmh} km/h</span>
                      )}
                      {bus.distanceCampusKm !== null && bus.distanceCampusKm !== undefined && (
                        <span className="font-mono-num">{bus.distanceCampusKm.toFixed(1)} km from BUFT</span>
                      )}
                    </div>
                  </div>
                  <span
                    className="shrink-0 px-2.5 py-1 rounded-lg text-[10.5px] font-bold text-white"
                    style={{ backgroundColor: colorHex }}
                  >
                    {bus.rawStatus || (isReal ? bus.status : 'Pending')}
                  </span>
                </div>
              </div>

              {!isReal && (
                <div className="absolute inset-x-3 top-3 z-[400] p-2.5 rounded-xl bg-amber-50/95 dark:bg-amber-950/95 border border-amber-300 dark:border-amber-700 shadow text-[11px] text-amber-900 dark:text-amber-100 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>No live GPS coordinate returned yet. Tap <strong>Test/Retry Sync</strong> or <strong>Open in New Tab</strong>.</span>
                </div>
              )}
            </>
          ) : (
            <div className="relative w-full h-full flex flex-col">
              <div className="shrink-0 px-3 py-2 bg-amber-50 dark:bg-amber-950/90 border-b border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-100">
                <span className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span>
                    BongoIoT&apos;s page may stay on a blue spinner inside embedded frames because browsers block third-party session cookies.
                  </span>
                </span>
                <a
                  href={bus.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-[#00875A] text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <ExternalLink className="w-3 h-3" />
                  Open Original
                </a>
              </div>
              <iframe
                src={bus.trackingUrl}
                title={`BongoIoT Embed — ${bus.vehicleName}`}
                className="w-full flex-1 border-0 bg-white"
                referrerPolicy="no-referrer-when-downgrade"
                allow="geolocation; fullscreen"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {bus.bongoIotLinkId ? `BongoIoT Link #${bus.bongoIotLinkId}` : 'Official BUFT Portal'} · Driver: {bus.driverName}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {onRetrySync && (
              <button
                type="button"
                disabled={retrying}
                onClick={handleRetry}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin text-[#00875A]' : ''}`} />
                {retrying ? 'Syncing...' : 'Test/Retry Sync'}
              </button>
            )}
            <a
              href={bus.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3.5 rounded-xl bg-[#00875A] hover:bg-[#006B47] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in New Tab
            </a>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
