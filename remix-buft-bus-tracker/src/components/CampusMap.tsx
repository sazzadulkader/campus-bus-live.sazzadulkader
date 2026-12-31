import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Activity,
  Clock,
  Crosshair,
  ExternalLink,
  Home,
  Layers,
  ListChecks,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import { BUS_ROUTES, BUFT_CAMPUS, hasRealCoords } from '../data/campusData';
import { createCoachBusIcon } from '../utils/busIcon';
import type { BusVehicle, MapLayerType, UserGpsLocation } from '../types/app';

interface CampusMapProps {
  buses: BusVehicle[];
  selectedBusId: string | null;
  onSelectBus: (bus: BusVehicle) => void;
  userLocation: UserGpsLocation | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onRefresh: () => void;
  onOpenPortalSync: () => void;
  onOpenSyncStatus: () => void;
  onLocateUser: () => void;
  isLocating: boolean;
  isRefreshing: boolean;
  lastLiveSyncedAt: string | null;
  dedicatedMode: boolean;
  onToggleDedicatedMode: () => void;
  activeRouteFilter: string | null;
  showProximityRing: boolean;
}

function createBusIcon(bus: BusVehicle, isSelected: boolean, isReal: boolean): L.DivIcon {
  return createCoachBusIcon(bus, { isSelected, isReal, showCachedDot: true });
}

function getTileConfig(
  layer: MapLayerType,
  trafficEnabled: boolean
): {
  url: string;
  subdomains?: string[];
  attribution: string;
  maxZoom: number;
  invertInDark: boolean;
} {
  if (layer === 'satellite') {
    return {
      url: trafficEnabled
        ? 'https://{s}.google.com/vt/lyrs=y,traffic&x={x}&y={y}&z={z}'
        : 'https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: '&copy; Google Maps',
      maxZoom: 20,
      invertInDark: false,
    };
  }
  if (layer === 'osm') {
    return {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      subdomains: ['a', 'b', 'c'],
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      invertInDark: true,
    };
  }
  return {
    url: trafficEnabled
      ? 'https://{s}.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}'
      : 'https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    attribution: '&copy; Google Maps',
    maxZoom: 20,
    invertInDark: true,
  };
}

export const CampusMap: React.FC<CampusMapProps> = ({
  buses,
  selectedBusId,
  onSelectBus,
  userLocation,
  darkMode,
  onToggleDarkMode,
  onRefresh,
  onOpenPortalSync,
  onOpenSyncStatus,
  onLocateUser,
  isLocating,
  isRefreshing,
  lastLiveSyncedAt,
  dedicatedMode,
  onToggleDedicatedMode,
  activeRouteFilter,
  showProximityRing,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const busMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const clusterAnchorLayersRef = useRef<L.LayerGroup | null>(null);
  const routeLayersRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const proximityCircleRef = useRef<L.Circle | null>(null);
  const onSelectBusRef = useRef(onSelectBus);
  const tileErrorsRef = useRef(0);

  const [mapLayer, setMapLayer] = useState<MapLayerType>('google');
  const [trafficEnabled, setTrafficEnabled] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mapZoom, setMapZoom] = useState(12);
  const [unknownNoticeDismissed, setUnknownNoticeDismissed] = useState(false);

  const statusCounts = useMemo(() => {
    let running = 0;
    let stoppedIdle = 0;
    let offline = 0;
    let liveSynced = 0;
    for (const b of buses) {
      if (!hasRealCoords(b)) {
        offline++;
      } else {
        liveSynced++;
        if (b.status === 'Active') running++;
        else if (b.status === 'Inactive') stoppedIdle++;
        else offline++;
      }
    }
    return { running, stoppedIdle, offline, liveSynced };
  }, [buses]);

  const allBusesUnknown =
    buses.length > 0 && statusCounts.running === 0 && statusCounts.stoppedIdle === 0;

  useEffect(() => {
    if (!allBusesUnknown) {
      setUnknownNoticeDismissed(false);
    }
  }, [allBusesUnknown]);

  // Render ALL 26 buses with maximum GPS accuracy and clean grid alignment:
  // - Individual buses always sit at their EXACT 100% raw BongoIoT coordinates (zero offset).
  // - Buses parked inside the exact same ~30m spot are cleanly aligned in a symmetrical,
  //   label-sorted grid whose spacing adapts dynamically to zoom level — keeping every larger
  //   icon crisp and readable when zoomed out, and snapping tightly onto the true parking lot
  //   when zoomed in (zoom >= 17).
  const { markerPositions, clusterAnchors } = useMemo(() => {
    const routeFallbackIndex = new Map<string, number>();
    const rawList = buses.map((b) => {
      if (hasRealCoords(b)) {
        return { bus: b, lat: b.lat!, lng: b.lng!, isReal: true };
      }
      const route = BUS_ROUTES.find((r) => r.id === b.routeId);
      const stops = route ? route.stops.slice(0, Math.max(1, route.stops.length - 1)) : [];
      const idx = routeFallbackIndex.get(b.routeId) || 0;
      routeFallbackIndex.set(b.routeId, idx + 1);
      const stop = stops.length > 0 ? stops[idx % stops.length] : { lat: b.routeOriginLat, lng: b.routeOriginLng };
      return { bus: b, lat: stop.lat, lng: stop.lng, isReal: false };
    });

    // Tight ~30m clustering only for buses parked at the exact same depot/bay
    const clusters = new Map<string, typeof rawList>();
    rawList.forEach((entry) => {
      const key = `${Math.round(entry.lat * 3400)}:${Math.round(entry.lng * 3400)}`;
      const list = clusters.get(key) || [];
      list.push(entry);
      clusters.set(key, list);
    });

    const degPerPxLng = 360 / (256 * Math.pow(2, mapZoom));
    const degPerPxLat = degPerPxLng * Math.cos((23.88 * Math.PI) / 180);
    // Keep neat grid alignment centered tightly on the real depot GPS coordinate:
    // - Zoom 18+: side-by-side inside the real parking bay (~18–35m)
    // - Zoom 15–17: tight street-block aligned grid (~45–110m)
    // - Zoom 12–14: clean readable cluster right on the neighborhood without stretching across Dhaka
    const colSpacingPx = mapZoom >= 18 ? 54 : mapZoom >= 15 ? 56 : 50;
    const rowSpacingPx = mapZoom >= 18 ? 56 : mapZoom >= 15 ? 58 : 52;
    const maxRadiusDegLat = mapZoom >= 18 ? 0.00028 : mapZoom >= 16 ? 0.00055 : mapZoom >= 14 ? 0.0011 : 0.0022;
    const maxRadiusDegLng = maxRadiusDegLat * 1.15;

    const mapPos = new Map<string, { lat: number; lng: number; trueLat: number; trueLng: number; isReal: boolean }>();
    const anchors: Array<{ lat: number; lng: number; count: number; hasLive: boolean }> = [];

    clusters.forEach((group) => {
      if (group.length === 1) {
        const entry = group[0];
        mapPos.set(entry.bus.id, {
          lat: entry.lat,
          lng: entry.lng,
          trueLat: entry.lat,
          trueLng: entry.lng,
          isReal: entry.isReal,
        });
        return;
      }

      // Compute exact true centroid for the subtle anchor dot
      const centerLat = group.reduce((sum, e) => sum + e.lat, 0) / group.length;
      const centerLng = group.reduce((sum, e) => sum + e.lng, 0) / group.length;
      anchors.push({
        lat: centerLat,
        lng: centerLng,
        count: group.length,
        hasLive: group.some((e) => e.isReal),
      });

      // Sort symmetrically by bus number/name so grid rows are cleanly aligned
      const sorted = [...group].sort((a, b) => a.bus.label.localeCompare(b.bus.label, undefined, { numeric: true }));
      const cols = sorted.length <= 2 ? sorted.length : sorted.length <= 6 ? 3 : 4;
      const rows = Math.ceil(sorted.length / cols);

      const rawStepLat = rowSpacingPx * degPerPxLat;
      const rawStepLng = colSpacingPx * degPerPxLng;
      const rowScale = rows > 1 ? Math.min(1, maxRadiusDegLat / ((rawStepLat * (rows - 1)) / 2)) : 1;
      const colScale = cols > 1 ? Math.min(1, maxRadiusDegLng / ((rawStepLng * (cols - 1)) / 2)) : 1;
      const stepScale = Math.min(rowScale, colScale);
      const stepLat = rawStepLat * stepScale;
      const stepLng = rawStepLng * stepScale;

      sorted.forEach((entry, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const itemsInRow = r === rows - 1 ? sorted.length - r * cols : cols;
        const colOffset = c - (itemsInRow - 1) / 2;
        const rowOffset = (rows - 1) / 2 - r;

        mapPos.set(entry.bus.id, {
          lat: centerLat + rowOffset * stepLat,
          lng: centerLng + colOffset * stepLng,
          trueLat: entry.lat,
          trueLng: entry.lng,
          isReal: entry.isReal,
        });
      });
    });

    return { markerPositions: mapPos, clusterAnchors: anchors };
  }, [buses, mapZoom]);

  useEffect(() => {
    onSelectBusRef.current = onSelectBus;
  }, [onSelectBus]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [23.8883, 90.3698],
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });

    routeLayersRef.current = L.layerGroup().addTo(map);
    clusterAnchorLayersRef.current = L.layerGroup().addTo(map);

    map.on('zoomend', () => {
      setMapZoom(map.getZoom());
    });

    const campusIcon = L.divIcon({
      className: 'buft-campus-div-icon',
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;">
          <div style="background:#00875A;color:#FFFFFF;padding:4px 10px;border-radius:9999px;font-size:11.5px;font-weight:800;border:2px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.3);white-space:nowrap;line-height:1.1;">BUFT Campus</div>
          <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #00875A;margin-top:-1px;"></div>
        </div>
      `,
      iconSize: [120, 34],
      iconAnchor: [60, 33],
    });
    L.marker([BUFT_CAMPUS.lat, BUFT_CAMPUS.lng], { icon: campusIcon, zIndexOffset: 650 })
      .bindPopup(
        `<div style="font-family:'Plus Jakarta Sans',sans-serif;min-width:190px;"><strong>${BUFT_CAMPUS.name}</strong><br/><span style="font-size:12px;color:#475569;">${BUFT_CAMPUS.address}</span><br/><span style="font-size:11px;color:#00875A;font-family:monospace;">${BUFT_CAMPUS.lat.toFixed(6)}, ${BUFT_CAMPUS.lng.toFixed(6)}</span></div>`
      )
      .addTo(map);

    mapRef.current = map;

    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);

    setTimeout(() => map.invalidateSize(), 180);

    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      map.remove();
      mapRef.current = null;
      busMarkersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t = setTimeout(() => map.invalidateSize(), 180);
    return () => clearTimeout(t);
  }, [dedicatedMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    tileErrorsRef.current = 0;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }

    const config = getTileConfig(mapLayer, trafficEnabled);
    const layer = L.tileLayer(config.url, {
      subdomains: config.subdomains || 'abc',
      attribution: config.attribution,
      maxZoom: config.maxZoom,
      className: config.invertInDark ? 'buft-tiles-invert' : '',
    });

    layer.on('tileerror', () => {
      tileErrorsRef.current += 1;
      if (mapLayer === 'google' && tileErrorsRef.current >= 4) {
        setMapLayer('osm');
      }
    });

    layer.addTo(map);
    layer.bringToBack();
    tileLayerRef.current = layer;
  }, [mapLayer, trafficEnabled]);

  // Keep map clean: ZERO dashed/dotted polylines or artificial connector lines.
  // Only show stop marker dots when the user explicitly selects a route filter.
  useEffect(() => {
    const group = routeLayersRef.current;
    if (!group) return;
    group.clearLayers();

    if (!activeRouteFilter) return;
    const route = BUS_ROUTES.find((r) => r.id === activeRouteFilter);
    if (!route) return;

    route.stops.forEach((stop) => {
      const stopIcon = L.divIcon({
        className: 'buft-stop-div-icon',
        html: `<div style="width:10px;height:10px;border-radius:9999px;background:#FFFFFF;border:2.5px solid ${route.color};box-shadow:0 1px 4px rgba(0,0,0,0.3);"></div>`,
        iconSize: [10, 10],
        iconAnchor: [5, 5],
      });
      L.marker([stop.lat, stop.lng], { icon: stopIcon })
        .bindTooltip(`${stop.name}`, { direction: 'top', offset: [0, -6] })
        .addTo(group);
    });
  }, [activeRouteFilter]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!userLocation) {
      if (userMarkerRef.current) {
        map.removeLayer(userMarkerRef.current);
        userMarkerRef.current = null;
      }
      if (proximityCircleRef.current) {
        map.removeLayer(proximityCircleRef.current);
        proximityCircleRef.current = null;
      }
      return;
    }

    const userIcon = L.divIcon({
      className: 'buft-user-div-icon',
      html: `
        <div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
          <div style="position:absolute;width:26px;height:26px;border-radius:9999px;background:rgba(37,99,235,0.22);border:1px solid rgba(37,99,235,0.45);"></div>
          <div style="width:12px;height:12px;border-radius:9999px;background:#2563EB;border:2.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>
        </div>
      `,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([userLocation.lat, userLocation.lng]);
    } else {
      userMarkerRef.current = L.marker([userLocation.lat, userLocation.lng], {
        icon: userIcon,
        zIndexOffset: 550,
      })
        .bindTooltip(`Your Location (${userLocation.label})`, { direction: 'bottom', offset: [0, 8] })
        .addTo(map);
    }

    if (proximityCircleRef.current) {
      map.removeLayer(proximityCircleRef.current);
      proximityCircleRef.current = null;
    }

    if (showProximityRing && statusCounts.running > 0) {
      proximityCircleRef.current = L.circle([userLocation.lat, userLocation.lng], {
        radius: 2000,
        color: '#16A34A',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#16A34A',
        fillOpacity: 0.06,
      }).addTo(map);
    }
  }, [userLocation, showProximityRing, statusCounts.running]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const visibleIds = new Set<string>();
    buses.forEach((bus) => {
      if (activeRouteFilter && bus.routeId !== activeRouteFilter) return;
      const pos = markerPositions.get(bus.id);
      if (!pos) return;
      visibleIds.add(bus.id);

      const isSelected = bus.id === selectedBusId;
      const existing = busMarkersRef.current.get(bus.id);
      const zOffset = isSelected ? 800 : pos.isReal && bus.status === 'Active' ? 500 : pos.isReal && bus.status === 'Inactive' ? 320 : 200;
      const syncLabel = bus.isCached
        ? 'Cached / Not Live'
        : bus.syncState || (pos.isReal ? 'Synced' : 'Pending Sync');
      const tooltipText = pos.isReal
        ? `${bus.vehicleName} · ${bus.originLabel} — ${bus.rawStatus || bus.status}${bus.speedKmh ? ` (${bus.speedKmh} km/h)` : ''} · ${syncLabel} · ${pos.trueLat.toFixed(6)}, ${pos.trueLng.toFixed(6)}`
        : `${bus.vehicleName} · ${bus.originLabel} — ${syncLabel}`;

      if (existing) {
        existing.setLatLng([pos.lat, pos.lng]);
        existing.setIcon(createBusIcon(bus, isSelected, pos.isReal));
        existing.setZIndexOffset(zOffset);
        existing.setTooltipContent(tooltipText);
      } else {
        const marker = L.marker([pos.lat, pos.lng], {
          icon: createBusIcon(bus, isSelected, pos.isReal),
          zIndexOffset: zOffset,
        })
          .bindTooltip(tooltipText, { direction: 'top', offset: [0, -30] })
          .on('click', () => onSelectBusRef.current(bus))
          .addTo(map);
        busMarkersRef.current.set(bus.id, marker);
      }
    });

    for (const [id, marker] of busMarkersRef.current.entries()) {
      if (!visibleIds.has(id)) {
        map.removeLayer(marker);
        busMarkersRef.current.delete(id);
      }
    }

    // Subtle exact-GPS anchor dot at the true centroid of aligned depot clusters (zero dashed lines)
    const anchorGroup = clusterAnchorLayersRef.current;
    if (anchorGroup) {
      anchorGroup.clearLayers();
      clusterAnchors.forEach((anchor) => {
        if (!anchor.hasLive) return;
        const dotIcon = L.divIcon({
          className: 'buft-true-gps-dot',
          html: `<div style="width:10px;height:10px;border-radius:9999px;background:#0F172A;border:2px solid #FFFFFF;box-shadow:0 1px 4px rgba(0,0,0,0.42);"></div>`,
          iconSize: [10, 10],
          iconAnchor: [5, 5],
        });
        L.marker([anchor.lat, anchor.lng], { icon: dotIcon, zIndexOffset: 150 })
          .bindTooltip(
            `Exact parking GPS (${anchor.count} buses) · ${anchor.lat.toFixed(6)}, ${anchor.lng.toFixed(6)}`,
            { direction: 'bottom', offset: [0, 6] }
          )
          .addTo(anchorGroup);
      });
    }
  }, [buses, markerPositions, clusterAnchors, selectedBusId, activeRouteFilter]);

  useEffect(() => {
    if (!selectedBusId || !mapRef.current) return;
    const pos = markerPositions.get(selectedBusId);
    if (pos) {
      mapRef.current.flyTo([pos.trueLat, pos.trueLng], Math.max(mapRef.current.getZoom(), 16), { duration: 0.55 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBusId]);

  const handleHomeCampus = () => {
    mapRef.current?.flyTo([23.8883, 90.3698], 12, { duration: 0.7 });
  };

  const handleCenterUser = () => {
    onLocateUser();
    if (userLocation) {
      mapRef.current?.flyTo([userLocation.lat, userLocation.lng], 14, { duration: 0.7 });
    }
  };

  const handleZoomIn = () => mapRef.current?.zoomIn();
  const handleZoomOut = () => mapRef.current?.zoomOut();

  const handleFullscreen = async () => {
    const el = mapContainerRef.current?.parentElement;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      onToggleDedicatedMode();
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-200 dark:bg-slate-900">
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Floating Top Status Bar with Real Live BongoIoT Counts */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-[450] flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onOpenPortalSync}
          className="pointer-events-auto text-left flex flex-col gap-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 py-2 rounded-2xl shadow-lg shadow-slate-900/12 border border-slate-200/80 dark:border-slate-700/80 max-w-[calc(100%-58px)] cursor-pointer hover:border-[#00875A]/60 transition"
          title="Open Live Feed / Sync Status"
        >
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-[#00875A] flex items-center justify-center shrink-0">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="4" y="4" width="16" height="13" rx="3" fill="#FFFFFF" />
                <rect x="6.5" y="6.5" width="11" height="5" rx="1.2" fill="#006B47" />
                <circle cx="8" cy="14" r="1.3" fill="#EA580C" />
                <circle cx="16" cy="14" r="1.3" fill="#EA580C" />
                <rect x="6" y="17" width="2.8" height="2.6" rx="1" fill="#0F172A" />
                <rect x="15.2" y="17" width="2.8" height="2.6" rx="1" fill="#0F172A" />
              </svg>
            </div>
            <span className="text-[13px] font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              BUFT BUS
            </span>
            {lastLiveSyncedAt && (
              <span className="hidden sm:inline text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                BongoIoT · {new Date(lastLiveSyncedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          {statusCounts.liveSynced === 0 ? (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-semibold font-mono-num text-[#6B7280] dark:text-slate-300">
              <span className="inline-block w-2 h-2 rounded-full bg-[#6B7280] shrink-0" aria-hidden="true" />
              <span>{buses.length} Fleet</span>
              <span aria-hidden="true">•</span>
              <span>Syncing BongoIoT live...</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-semibold font-mono-num">
              <span className="inline-flex items-center gap-1 text-[#16A34A] dark:text-green-400 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-full bg-[#16A34A] animate-pulse" aria-hidden="true" />
                {statusCounts.running} Active
              </span>
              <span className="inline-flex items-center gap-1 text-[#DC2626] dark:text-red-400 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-full bg-[#DC2626]" aria-hidden="true" />
                {statusCounts.stoppedIdle} Stopped
              </span>
              <span className="inline-flex items-center gap-1 text-[#6B7280] dark:text-slate-400 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-full bg-[#6B7280]" aria-hidden="true" />
                {statusCounts.offline} Offline
              </span>
            </div>
          )}
        </button>

        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {dedicatedMode && (
            <button
              type="button"
              onClick={onToggleDedicatedMode}
              className="min-h-[44px] px-3 rounded-2xl bg-[#EA580C] text-white text-xs font-semibold shadow-lg flex items-center gap-1.5 hover:bg-orange-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <X className="w-4 h-4" />
              Exit Focus
            </button>
          )}
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="w-11 h-11 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-700 dark:text-amber-300 shadow-lg shadow-slate-900/12 border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-95 transition cursor-pointer"
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Notice when all buses are Unknown / before morning service */}
      {allBusesUnknown && !unknownNoticeDismissed && (
        <div
          role="status"
          className="absolute top-[78px] left-3 right-16 z-[445] max-w-md bg-amber-50/95 dark:bg-amber-950/95 backdrop-blur-md border border-amber-300/90 dark:border-amber-700/80 rounded-2xl shadow-lg px-3 py-2.5 flex items-start gap-2.5"
        >
          <div className="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-900/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
            <Clock className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold text-amber-950 dark:text-amber-100 leading-tight">
              All buses are currently unknown / offline
            </p>
            <p className="text-[11px] text-amber-900/85 dark:text-amber-200/90 leading-snug mt-0.5">
              BUFT buses usually start running at <strong className="font-mono-num">7:00 AM</strong>.
              Please check back then or refresh for live updates.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="w-7 h-7 rounded-lg bg-amber-100/80 dark:bg-amber-900/60 hover:bg-amber-200 dark:hover:bg-amber-800 text-amber-800 dark:text-amber-200 flex items-center justify-center cursor-pointer"
              title="Refresh bus status"
              aria-label="Refresh bus status"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setUnknownNoticeDismissed(true)}
              className="w-7 h-7 rounded-lg hover:bg-amber-200/70 dark:hover:bg-amber-800/60 text-amber-800 dark:text-amber-200 flex items-center justify-center cursor-pointer"
              title="Dismiss notice"
              aria-label="Dismiss offline bus notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Right-Side Map Controls */}
      <div className="absolute right-3 top-24 z-[450] flex flex-col items-end gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            className={`w-11 h-11 rounded-xl backdrop-blur-md shadow-md border flex items-center justify-center active:scale-95 transition cursor-pointer ${
              layersOpen
                ? 'bg-[#00875A] text-white border-[#00875A]'
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700/80'
            }`}
            aria-label="Map layers"
            aria-expanded={layersOpen}
          >
            <Layers className="w-5 h-5" />
          </button>

          {layersOpen && (
            <div className="absolute right-13 top-0 w-40 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 p-1.5 space-y-1">
              {(
                [
                  { id: 'google', label: 'Google Maps' },
                  { id: 'satellite', label: 'Satellite Hybrid' },
                  { id: 'osm', label: 'OpenStreetMap' },
                ] as Array<{ id: MapLayerType; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setMapLayer(opt.id);
                    setLayersOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mapLayer === opt.id
                      ? 'bg-[#00875A] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleHomeCampus}
          className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-[#00875A] dark:text-emerald-400 shadow-md border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center hover:bg-emerald-50 dark:hover:bg-slate-800 active:scale-95 transition cursor-pointer"
          aria-label={`Center on BUFT Campus (${BUFT_CAMPUS.lat.toFixed(5)}, ${BUFT_CAMPUS.lng.toFixed(5)})`}
          title={`${BUFT_CAMPUS.name} (${BUFT_CAMPUS.lat.toFixed(5)}, ${BUFT_CAMPUS.lng.toFixed(5)})`}
        >
          <Home className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={handleCenterUser}
          className={`w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-blue-600 dark:text-blue-400 shadow-md border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center hover:bg-blue-50 dark:hover:bg-slate-800 active:scale-95 transition cursor-pointer ${
            isLocating ? 'ring-2 ring-blue-500/50' : ''
          }`}
          aria-label="Request real device GPS location"
          title={userLocation ? 'Re-center on live device GPS' : 'Enable device GPS location'}
        >
          <Crosshair className={`w-5 h-5 ${isLocating ? 'animate-spin' : ''}`} />
        </button>

        <div className="flex flex-col rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-md border border-slate-200/80 dark:border-slate-700/80 overflow-hidden mt-1">
          <button
            type="button"
            onClick={handleZoomIn}
            className="w-11 h-11 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 border-b border-slate-200/70 dark:border-slate-700/70 cursor-pointer"
            aria-label="Zoom in"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            className="w-11 h-11 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200 cursor-pointer"
            aria-label="Zoom out"
          >
            <Minus className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Bottom Floating Quick Action Bar */}
      <div className="absolute left-3 bottom-3 z-[450] flex items-center gap-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-1.5 rounded-2xl shadow-lg shadow-slate-900/15 border border-slate-200/80 dark:border-slate-700/80">
        <button
          type="button"
          onClick={() => setTrafficEnabled((t) => !t)}
          className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition cursor-pointer whitespace-nowrap ${
            trafficEnabled && mapLayer !== 'osm'
              ? 'bg-[#EA580C] text-white shadow-sm'
              : 'text-slate-700 dark:text-slate-200 hover:bg-orange-50 dark:hover:bg-slate-800'
          }`}
          aria-pressed={trafficEnabled && mapLayer !== 'osm'}
          aria-label="Toggle Google Maps live traffic jam layer"
          title="Toggle live traffic jams (green / orange / red roads)"
        >
          <Activity className="w-3.5 h-3.5" />
          <span className="font-bangla">Traffic / জ্যাম</span>
        </button>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={onRefresh}
          className="min-h-[40px] px-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800 hover:text-[#00875A] flex items-center gap-1.5 active:scale-95 transition cursor-pointer whitespace-nowrap"
          aria-label="Refresh live GPS positions"
          title="Refresh live tracking feed"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#00875A]' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>

        <span className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={onOpenSyncStatus}
          className="min-h-[40px] px-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800 hover:text-[#00875A] flex items-center gap-1.5 active:scale-95 transition cursor-pointer whitespace-nowrap"
          aria-label="Open Sync Status diagnostics log"
          title="Open Sync Status & diagnostics"
        >
          <ListChecks className="w-3.5 h-3.5 text-[#00875A]" />
          <span className="hidden sm:inline">Sync Status</span>
        </button>

        <span className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={handleFullscreen}
          className="hidden sm:flex min-h-[40px] px-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800 hover:text-[#00875A] items-center gap-1.5 active:scale-95 transition cursor-pointer whitespace-nowrap"
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>

        <span className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleDedicatedMode}
          className={`hidden sm:flex min-h-[40px] px-2.5 rounded-xl text-xs font-semibold items-center gap-1.5 active:scale-95 transition cursor-pointer whitespace-nowrap ${
            dedicatedMode
              ? 'bg-[#00875A] text-white'
              : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800 hover:text-[#00875A]'
          }`}
          aria-label="Toggle dedicated map window mode"
          title="Focus map view"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
