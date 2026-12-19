import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  LocateFixed,
  MapPin,
  RefreshCw,
  Route,
  TrafficCone,
} from 'lucide-react';
import { APP_CONFIG, type BusConfig, type BusStatus } from '../config/busConfig';
import {
  PICKUP_LANDMARKS,
  resolveRoutePolyline,
  TRAFFIC_CORRIDOR_SEGMENTS,
  type TrafficLevel,
} from '../config/pickupPoints';
import type { GeolocationStatus, LiveCoordinates } from '../hooks/useGeolocation';
import {
  calculateDistanceKm,
  formatDistanceLabel,
  getBusAvailabilityState,
  getCompassDirection,
  toTelHref,
  type BusAvailabilityState,
  type BusBoardEntry,
  type LiveBusTelemetry,
} from '../types/bus';

interface CombinedFleetMapProps {
  buses: BusConfig[];
  telemetryMap: Record<string, LiveBusTelemetry>;
  boardMap: Record<number, BusBoardEntry>;
  manualStatuses: Record<number, BusStatus>;
  userCoords: LiveCoordinates | null;
  gpsStatus: GeolocationStatus;
  gpsError: string | null;
  onRetryGps: () => void;
  onRecordSeen: (busId: number) => void;
  onReportIssue: (busId: number) => void;
}

const STATUS_COLORS: Record<BusAvailabilityState, string> = {
  active: '#16A34A',
  inactive: '#DC2626',
  unknown: '#64748B',
};

const TRAFFIC_COLORS: Record<TrafficLevel, string> = {
  clear: '#16A34A',
  moderate: '#EAB308',
  heavy: '#DC2626',
};

function makePopupEl(
  bus: BusConfig,
  availability: BusAvailabilityState,
  boardEntry: BusBoardEntry | undefined,
  telemetry: LiveBusTelemetry | undefined,
  distanceLabel: string | null,
  onRecordSeen: (busId: number) => void,
  onReportIssue: (busId: number) => void
): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'space-y-1.5 text-xs';

  const header = document.createElement('div');
  header.className = 'flex items-center justify-between gap-2';
  const title = document.createElement('strong');
  title.textContent = bus.name;
  title.className = 'text-sm font-bold';
  const pill = document.createElement('span');
  pill.textContent =
    availability === 'active'
      ? 'Active'
      : availability === 'inactive'
      ? 'Inactive'
      : 'Unknown';
  pill.style.backgroundColor = STATUS_COLORS[availability];
  pill.className = 'px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white';
  header.appendChild(title);
  header.appendChild(pill);
  wrap.appendChild(header);

  if (distanceLabel) {
    const dist = document.createElement('div');
    dist.textContent = distanceLabel;
    dist.className = 'font-mono font-semibold text-[#0284C7]';
    wrap.appendChild(dist);
  }

  if (boardEntry?.destination) {
    const dest = document.createElement('div');
    dest.textContent = `Board: ${boardEntry.destination}`;
    dest.className = 'font-semibold';
    wrap.appendChild(dest);
  }

  const routePath = boardEntry?.routePath || bus.routePath;
  if (routePath) {
    const pathEl = document.createElement('div');
    pathEl.textContent = routePath;
    pathEl.className = 'text-[11px] opacity-80 leading-snug';
    wrap.appendChild(pathEl);
  }

  const driverName = boardEntry?.driverName || bus.driverName || telemetry?.driverName || '';
  const driverPhone = boardEntry?.driverPhone || bus.driverPhone || telemetry?.driverMobile || '';
  const conductorName = boardEntry?.conductorName || bus.conductorName || '';
  const conductorPhone = boardEntry?.conductorPhone || bus.conductorPhone || '';

  if (driverName || driverPhone) {
    const row = document.createElement('div');
    row.className = 'text-[11px] flex items-center justify-between gap-2';
    const label = document.createElement('span');
    label.textContent = `Driver: ${driverName || 'Assigned'}`;
    row.appendChild(label);
    const tel = toTelHref(driverPhone);
    if (tel) {
      const a = document.createElement('a');
      a.href = tel;
      a.textContent = 'Call';
      a.className = 'font-semibold text-[#16A34A] underline';
      row.appendChild(a);
    }
    wrap.appendChild(row);
  }

  if (conductorName || conductorPhone) {
    const row = document.createElement('div');
    row.className = 'text-[11px] flex items-center justify-between gap-2';
    const label = document.createElement('span');
    label.textContent = `Conductor: ${conductorName || 'Assigned'}`;
    row.appendChild(label);
    const tel = toTelHref(conductorPhone);
    if (tel) {
      const a = document.createElement('a');
      a.href = tel;
      a.textContent = 'Call';
      a.className = 'font-semibold text-[#16A34A] underline';
      row.appendChild(a);
    }
    wrap.appendChild(row);
  }

  const actions = document.createElement('div');
  actions.className = 'pt-1.5 flex items-center gap-1.5';

  const seeLink = document.createElement('a');
  seeLink.href = bus.url;
  seeLink.target = '_blank';
  seeLink.rel = 'noopener noreferrer';
  seeLink.textContent = 'See Live';
  seeLink.className =
    'flex-1 text-center px-2.5 py-1.5 rounded-lg bg-[#0284C7] text-white font-semibold no-underline';
  seeLink.addEventListener('click', () => onRecordSeen(bus.id));
  actions.appendChild(seeLink);

  const reportBtn = document.createElement('button');
  reportBtn.type = 'button';
  reportBtn.textContent = 'Report';
  reportBtn.className =
    'px-2.5 py-1.5 rounded-lg border border-slate-300 font-semibold cursor-pointer';
  reportBtn.addEventListener('click', () => onReportIssue(bus.id));
  actions.appendChild(reportBtn);

  wrap.appendChild(actions);
  return wrap;
}

export function CombinedFleetMap({
  buses,
  telemetryMap,
  boardMap,
  manualStatuses,
  userCoords,
  gpsStatus,
  gpsError,
  onRetryGps,
  onRecordSeen,
  onReportIssue,
}: CombinedFleetMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const busLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const trafficLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const landmarkLayerRef = useRef<L.LayerGroup | null>(null);

  const [showTraffic, setShowTraffic] = useState(true);
  const [selectedBusId, setSelectedBusId] = useState<number | null>(null);

  const resolvedBuses = useMemo(() => {
    return buses.map((bus) => {
      const telemetry = telemetryMap[String(bus.id)];
      const boardEntry = boardMap[bus.id];
      const availability = getBusAvailabilityState(
        bus,
        manualStatuses[bus.id] ?? null,
        telemetry
      );
      const lat =
        telemetry?.latitude ??
        boardEntry?.lat ??
        bus.lat ??
        null;
      const lng =
        telemetry?.longitude ??
        boardEntry?.lng ??
        bus.lng ??
        null;
      const hasCoords =
        typeof lat === 'number' &&
        Number.isFinite(lat) &&
        typeof lng === 'number' &&
        Number.isFinite(lng);
      const distanceKm =
        userCoords && hasCoords
          ? calculateDistanceKm(userCoords.latitude, userCoords.longitude, lat, lng)
          : null;
      const distanceLabel =
        distanceKm !== null && hasCoords
          ? `${formatDistanceLabel(distanceKm)} · ${getCompassDirection(
              userCoords!.latitude,
              userCoords!.longitude,
              lat,
              lng
            )}`
          : null;

      return {
        bus,
        telemetry,
        boardEntry,
        availability,
        lat,
        lng,
        hasCoords,
        distanceLabel,
      };
    });
  }, [buses, telemetryMap, boardMap, manualStatuses, userCoords]);

  const liveMarkerCount = useMemo(
    () => resolvedBuses.filter((item) => item.hasCoords).length,
    [resolvedBuses]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) {
      return;
    }

    const map = L.map(mapElRef.current, {
      center: APP_CONFIG.defaultMapCenter,
      zoom: APP_CONFIG.defaultMapZoom,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    trafficLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    landmarkLayerRef.current = L.layerGroup().addTo(map);
    busLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);

    // Subtle public pickup landmark dots
    for (const lm of PICKUP_LANDMARKS) {
      L.circleMarker([lm.lat, lm.lng], {
        radius: 4,
        color: '#0284C7',
        weight: 1.5,
        fillColor: '#FFFFFF',
        fillOpacity: 0.95,
      })
        .bindTooltip(lm.label, { direction: 'top', offset: [0, -4] })
        .addTo(landmarkLayerRef.current);
    }

    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 120);
    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update Traffic Corridor Overlay
  useEffect(() => {
    const layer = trafficLayerRef.current;
    if (!layer) {
      return;
    }
    layer.clearLayers();
    if (!showTraffic) {
      return;
    }
    for (const seg of TRAFFIC_CORRIDOR_SEGMENTS) {
      L.polyline(seg.coords, {
        color: TRAFFIC_COLORS[seg.level],
        weight: 6,
        opacity: 0.72,
        lineCap: 'round',
        lineJoin: 'round',
      })
        .bindTooltip(
          `${seg.label} (${seg.level.charAt(0).toUpperCase() + seg.level.slice(1)} — corridor indicator)`,
          { sticky: true }
        )
        .addTo(layer);
    }
  }, [showTraffic]);

  // Update pulsing blue My Location marker
  useEffect(() => {
    const layer = userLayerRef.current;
    if (!layer) {
      return;
    }
    layer.clearLayers();
    if (!userCoords) {
      return;
    }

    const userIcon = L.divIcon({
      className: 'bus-map-marker-wrap',
      html:
        '<div class="gps-user-marker"><span class="gps-user-marker-pulse"></span><span class="gps-user-marker-core"></span></div>',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });

    if (userCoords.accuracy && userCoords.accuracy < 1500) {
      L.circle([userCoords.latitude, userCoords.longitude], {
        radius: Math.max(25, userCoords.accuracy),
        color: '#0284C7',
        weight: 1,
        fillColor: '#0284C7',
        fillOpacity: 0.1,
      }).addTo(layer);
    }

    L.marker([userCoords.latitude, userCoords.longitude], { icon: userIcon, zIndexOffset: 500 })
      .bindTooltip('My Location', { direction: 'top', offset: [0, -10] })
      .addTo(layer);
  }, [userCoords]);

  // Update numbered markers for all buses with coordinates
  useEffect(() => {
    const layer = busLayerRef.current;
    if (!layer) {
      return;
    }
    layer.clearLayers();

    for (const item of resolvedBuses) {
      if (!item.hasCoords || item.lat === null || item.lng === null) {
        continue;
      }
      const code = String(item.bus.id).padStart(2, '0');
      const color = STATUS_COLORS[item.availability];
      const isSelected = selectedBusId === item.bus.id;
      const pulseHtml =
        item.availability === 'active'
          ? '<span class="bus-map-marker-pulse"></span>'
          : '';

      const icon = L.divIcon({
        className: 'bus-map-marker-wrap',
        html: `<div class="bus-map-marker" style="width:32px;height:32px;">${pulseHtml}<div style="position:relative;width:${
          isSelected ? 32 : 28
        }px;height:${
          isSelected ? 32 : 28
        }px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;box-shadow:0 3px 8px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;color:#ffffff;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:800;">${code}</div></div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        popupAnchor: [0, -14],
      });

      const marker = L.marker([item.lat, item.lng], {
        icon,
        zIndexOffset: isSelected ? 400 : item.availability === 'active' ? 200 : 100,
      });

      marker.bindPopup(() =>
        makePopupEl(
          item.bus,
          item.availability,
          item.boardEntry,
          item.telemetry,
          item.distanceLabel,
          onRecordSeen,
          onReportIssue
        )
      );

      marker.on('click', () => setSelectedBusId(item.bus.id));
      marker.addTo(layer);
    }
  }, [resolvedBuses, selectedBusId, onRecordSeen, onReportIssue]);

  // Draw Route Path Polyline for selected bus
  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) {
      return;
    }
    layer.clearLayers();
    if (!selectedBusId) {
      return;
    }
    const target = resolvedBuses.find((item) => item.bus.id === selectedBusId);
    if (!target) {
      return;
    }
    const pathCoords = resolveRoutePolyline(
      target.boardEntry?.routePath || target.bus.routePath,
      target.boardEntry?.pickupPoints || target.bus.pickupPoints
    );
    if (pathCoords.length >= 2) {
      L.polyline(pathCoords, {
        color: '#0284C7',
        weight: 4,
        dashArray: '8 6',
        opacity: 0.9,
      }).addTo(layer);
    }
  }, [selectedBusId, resolvedBuses]);

  const handleFocusMe = () => {
    if (!userCoords || !mapRef.current) {
      onRetryGps();
      return;
    }
    mapRef.current.flyTo([userCoords.latitude, userCoords.longitude], 15, {
      duration: 0.6,
    });
  };

  const handleFitAll = () => {
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const pts: Array<[number, number]> = [];
    if (userCoords) {
      pts.push([userCoords.latitude, userCoords.longitude]);
    }
    for (const item of resolvedBuses) {
      if (item.hasCoords && item.lat !== null && item.lng !== null) {
        pts.push([item.lat, item.lng]);
      }
    }
    if (pts.length === 0) {
      map.flyTo(APP_CONFIG.defaultMapCenter, APP_CONFIG.defaultMapZoom);
      return;
    }
    if (pts.length === 1) {
      map.flyTo(pts[0], 14);
      return;
    }
    map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 15 });
  };

  const handleSelectBusChip = (busId: number) => {
    setSelectedBusId((prev) => (prev === busId ? null : busId));
    const item = resolvedBuses.find((b) => b.bus.id === busId);
    const map = mapRef.current;
    if (!item || !map) {
      return;
    }
    if (item.hasCoords && item.lat !== null && item.lng !== null) {
      map.flyTo([item.lat, item.lng], 15, { duration: 0.55 });
      return;
    }
    const routePts = resolveRoutePolyline(
      item.boardEntry?.routePath || item.bus.routePath,
      item.boardEntry?.pickupPoints || item.bus.pickupPoints
    );
    if (routePts.length >= 2) {
      map.fitBounds(L.latLngBounds(routePts), { padding: [40, 40], maxZoom: 14 });
    }
  };

  const selectedItem = selectedBusId
    ? resolvedBuses.find((item) => item.bus.id === selectedBusId) ?? null
    : null;

  return (
    <section
      aria-label="Combined map of all 25 campus buses and my location"
      className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Map Controls Header */}
      <div className="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#0284C7] shrink-0" />
              <span>All 25 Buses Combined Map</span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {liveMarkerCount} of {buses.length} buses currently reporting GPS coordinates
              {userCoords ? ' · My Location active' : ' · GPS pending'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowTraffic((prev) => !prev)}
              aria-pressed={showTraffic}
              className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                showTraffic
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-[#16A34A] dark:text-emerald-300'
                  : 'bg-[#F8FAFC] dark:bg-slate-800 border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <TrafficCone className="w-3.5 h-3.5 shrink-0" />
              <span>Traffic Overlay</span>
            </button>

            <button
              type="button"
              onClick={handleFocusMe}
              className="min-h-[36px] px-2.5 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5 shrink-0" />
              <span>My Location</span>
            </button>

            <button
              type="button"
              onClick={handleFitAll}
              className="min-h-[36px] px-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <LocateFixed className="w-3.5 h-3.5 shrink-0" />
              <span>Fit All</span>
            </button>
          </div>
        </div>

        {/* GPS prompt if unavailable */}
        {!userCoords && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
            <span>
              {gpsError ||
                (gpsStatus === 'prompt'
                  ? 'Allow GPS to pin My Location and compute live distance to each bus.'
                  : 'Enable GPS to view live distances.')}
            </span>
            <button
              type="button"
              onClick={onRetryGps}
              className="inline-flex items-center gap-1 font-semibold text-amber-900 dark:text-amber-100 underline whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry GPS</span>
            </button>
          </div>
        )}

        {/* Numbered 25-Bus Selector Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {resolvedBuses.map((item) => {
            const isSelected = selectedBusId === item.bus.id;
            const dotColor = STATUS_COLORS[item.availability];
            return (
              <button
                key={item.bus.id}
                type="button"
                onClick={() => handleSelectBusChip(item.bus.id)}
                title={
                  item.hasCoords
                    ? `${item.bus.name} (${item.distanceLabel ?? 'Live coordinates'})`
                    : `${item.bus.name} (no live coordinates yet)`
                }
                className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-mono font-bold inline-flex items-center gap-1 shrink-0 transition-colors ${
                  isSelected
                    ? 'border-[#0284C7] bg-[#F0F9FF] dark:bg-sky-950/60 text-[#0284C7] dark:text-sky-200'
                    : 'border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor, opacity: item.hasCoords ? 1 : 0.45 }}
                />
                <span>{String(item.bus.id).padStart(2, '0')}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Leaflet Map */}
      <div className="relative h-[420px] sm:h-[500px] w-full">
        <div ref={mapElRef} className="bus-leaflet-map h-full w-full" />
      </div>

      {/* Map Legend & Selected Bus Route Bar */}
      <div className="p-3 sm:px-4 border-t border-slate-100 dark:border-slate-800 bg-[#F8FAFC]/80 dark:bg-slate-950/50 space-y-2">
        {selectedItem && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-[#F0F9FF] dark:bg-sky-950/40 px-3 py-2 text-xs">
            <div className="min-w-0 space-y-0.5">
              <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
                <span>{selectedItem.bus.name}</span>
                {selectedItem.distanceLabel && (
                  <span className="font-mono text-[#0284C7] dark:text-sky-300">
                    · {selectedItem.distanceLabel}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {selectedItem.boardEntry?.routePath ||
                  selectedItem.bus.routePath ||
                  selectedItem.boardEntry?.destination ||
                  (selectedItem.hasCoords
                    ? 'Route path not posted yet.'
                    : 'No live GPS coordinates or route path posted yet.')}
              </div>
            </div>
            <a
              href={selectedItem.bus.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onRecordSeen(selectedItem.bus.id)}
              className="px-3 py-1.5 rounded-lg bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold whitespace-nowrap"
            >
              See
            </a>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" /> Active
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#64748B]" /> Unknown
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" /> Inactive
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7] border border-white shadow-xs" /> My Location
            </span>
          </div>

          {showTraffic && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Corridor:</span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-1 rounded-full bg-[#16A34A]" /> Clear
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-1 rounded-full bg-[#EAB308]" /> Moderate
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-3 h-1 rounded-full bg-[#DC2626]" /> Heavy
              </span>
              <span className="text-[10px] text-slate-400">
                (Visual OpenStreetMap indicator)
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
