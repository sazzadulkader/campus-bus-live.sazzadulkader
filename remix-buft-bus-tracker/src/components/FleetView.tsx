import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  MessageSquarePlus,
  Navigation,
  Phone,
  RefreshCw,
  Search,
  Settings2,
  User,
  X,
} from 'lucide-react';
import {
  BUFT_TRACKING_PORTAL_URL,
  getStatusColor,
  getStatusLabel,
  hasRealCoords,
  haversineKm,
} from '../data/campusData';
import type { BusVehicle, PortalSyncStatus, UserGpsLocation } from '../types/app';

interface FleetViewProps {
  buses: BusVehicle[];
  userLocation: UserGpsLocation | null;
  onTrackBus: (bus: BusVehicle) => void;
  onReportSighting: (bus: BusVehicle) => void;
  portalSyncUrl: string;
  onChangePortalSyncUrl: (url: string) => void;
  portalSyncStatus: PortalSyncStatus | null;
  lastLiveSyncedAt: string | null;
  portalCookieConfigured: boolean;
  isSyncingPortal: boolean;
  onSyncPortal: () => void;
  onSyncSingleBus: (
    busId: string,
    input: { trackingUrl?: string; payloadJson?: string }
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenLiveModal: (bus: BusVehicle) => void;
  openSyncPanelSignal?: number;
}

type FleetFilter = 'all' | 'Active' | 'Inactive' | 'Unknown' | 'hire' | 'near';

function toTelHref(phone: string): string {
  return `tel:${phone.replace(/[^0-9+]/g, '')}`;
}

export const FleetView: React.FC<FleetViewProps> = ({
  buses,
  userLocation,
  onTrackBus,
  onReportSighting,
  portalSyncUrl,
  onChangePortalSyncUrl,
  portalSyncStatus,
  lastLiveSyncedAt,
  portalCookieConfigured,
  isSyncingPortal,
  onSyncPortal,
  onSyncSingleBus,
  onOpenLiveModal,
  openSyncPanelSignal = 0,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FleetFilter>('all');
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [modalBus, setModalBus] = useState<BusVehicle | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [singleInput, setSingleInput] = useState('');
  const [singleBusy, setSingleBusy] = useState(false);
  const [singleResult, setSingleResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (openSyncPanelSignal > 0) {
      setSyncPanelOpen(true);
    }
  }, [openSyncPanelSignal]);

  const enriched = useMemo(() => {
    const now = Date.now();
    return buses.map((b) => {
      const isLive = hasRealCoords(b);
      const distanceUserKm =
        isLive && userLocation && b.lat !== null && b.lng !== null
          ? haversineKm(b.lat, b.lng, userLocation.lat, userLocation.lng)
          : null;
      return {
        ...b,
        isLive,
        effectiveStatus: isLive ? b.status : ('Unknown' as const),
        statusText: b.rawStatus ? `${b.rawStatus} (Live)` : getStatusLabel(b, now),
        distanceUserKm,
      };
    });
  }, [buses, userLocation]);

  const counts = useMemo(() => {
    const active = enriched.filter((b) => b.effectiveStatus === 'Active').length;
    const inactive = enriched.filter((b) => b.effectiveStatus === 'Inactive').length;
    const unknown = enriched.length - active - inactive;
    return {
      all: enriched.length,
      Active: active,
      Inactive: inactive,
      Unknown: unknown,
      liveTotal: active + inactive,
      hire: enriched.filter((b) => b.label === 'Hire').length,
      near: enriched.filter(
        (b) =>
          b.isLive &&
          b.effectiveStatus === 'Active' &&
          b.distanceUserKm !== null &&
          b.distanceUserKm <= 2.0
      ).length,
    };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched
      .filter((b) => {
        if (filter === 'Active' && b.effectiveStatus !== 'Active') return false;
        if (filter === 'Inactive' && b.effectiveStatus !== 'Inactive') return false;
        if (filter === 'Unknown' && b.effectiveStatus !== 'Unknown') return false;
        if (filter === 'hire' && b.label !== 'Hire') return false;
        if (
          filter === 'near' &&
          !(
            b.isLive &&
            b.effectiveStatus === 'Active' &&
            b.distanceUserKm !== null &&
            b.distanceUserKm <= 2.0
          )
        ) {
          return false;
        }
        if (!q) return true;
        return (
          b.vehicleName.toLowerCase().includes(q) ||
          b.label.toLowerCase().includes(q) ||
          b.originLabel.toLowerCase().includes(q) ||
          b.driverName.toLowerCase().includes(q) ||
          b.driverPhone.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rank = (s: string) => (s === 'Active' ? 0 : s === 'Inactive' ? 1 : 2);
        if (rank(a.effectiveStatus) !== rank(b.effectiveStatus)) {
          return rank(a.effectiveStatus) - rank(b.effectiveStatus);
        }
        if (a.distanceUserKm !== null && b.distanceUserKm !== null) {
          return a.distanceUserKm - b.distanceUserKm;
        }
        return a.vehicleName.localeCompare(b.vehicleName);
      });
  }, [enriched, filter, query]);

  const handleCopyPortal = async (busId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(busId);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="h-full overflow-y-auto custom-scrollbar pb-28 lg:pb-8">
      <div className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              BUFT Fleet Directory ({counts.all} Vehicles)
            </h1>
            <p className="text-xs mt-0.5 flex flex-wrap items-center gap-x-2.5 font-mono-num font-semibold">
              {counts.liveTotal === 0 && counts.Unknown === counts.all ? (
                <span className="text-[#6B7280] dark:text-slate-400">
                  ● {counts.all} Fleet • Pending Link Sync
                </span>
              ) : (
                <>
                  <span className="text-[#16A34A] dark:text-green-400">● {counts.Active} Active</span>
                  <span className="text-[#DC2626] dark:text-red-400">● {counts.Inactive} Stopped</span>
                  <span className="text-[#6B7280] dark:text-slate-400">● {counts.Unknown} Pending Link Sync</span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search bus, route, driver, phone..."
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00875A]/40 focus:border-[#00875A]"
              />
            </div>

            <button
              type="button"
              onClick={() => setSyncPanelOpen((o) => !o)}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition ${
                syncPanelOpen
                  ? 'bg-[#00875A] text-white border-[#00875A]'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#00875A]'
              }`}
              aria-expanded={syncPanelOpen}
            >
              <Settings2 className="w-4 h-4" />
              <span className="hidden sm:inline">Portal Sync</span>
            </button>
          </div>
        </div>

        {counts.all > 0 && counts.Active === 0 && counts.Inactive === 0 && (
          <div
            role="status"
            className="rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300/90 dark:border-amber-700/80 px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-900/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-amber-950 dark:text-amber-100 leading-tight">
                  All buses are currently unknown / offline
                </p>
                <p className="text-[11px] text-amber-900/85 dark:text-amber-200/90 mt-0.5">
                  BUFT bus service usually starts at <strong className="font-mono-num">7:00 AM</strong>.
                  Live positions will appear here once trackers come online.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onSyncPortal}
              disabled={isSyncingPortal}
              className="shrink-0 min-h-[34px] px-2.5 rounded-lg bg-amber-100 dark:bg-amber-900/70 hover:bg-amber-200 dark:hover:bg-amber-800 text-amber-900 dark:text-amber-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncingPortal ? 'animate-spin' : ''}`} />
              Retry
            </button>
          </div>
        )}

        {/* Portal Sync / Webhook Config Panel */}
        {syncPanelOpen && (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 shadow-sm space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Portal Sync / Webhook Config
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Reads from <code className="font-mono-num">VITE_BUS_TELEMETRY_URL</code> or the official university portal via server proxy. All buses remain Unverified (Ash) until a fresh JSON feed (&lt; 2 min) is received.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSyncPanelOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="Close portal sync panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={portalSyncUrl}
                onChange={(e) => onChangePortalSyncUrl(e.target.value)}
                placeholder={BUFT_TRACKING_PORTAL_URL}
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40"
                aria-label="Telemetry webhook or BUFT tracking portal URL"
              />
              <button
                type="button"
                onClick={onSyncPortal}
                disabled={isSyncingPortal}
                className="min-h-[44px] px-4 rounded-xl bg-[#00875A] hover:bg-[#006B47] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPortal ? 'animate-spin' : ''}`} />
                {isSyncingPortal ? 'Syncing...' : 'Sync Now'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Last Synced:{' '}
                <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                  {lastLiveSyncedAt
                    ? new Date(lastLiveSyncedAt).toLocaleString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })
                    : 'Never'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Proxy allowlist:{' '}
                <strong className="font-mono-num text-slate-700 dark:text-slate-300">sms.buft.ac.bd</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Server cookie:{' '}
                <strong
                  className={
                    portalCookieConfigured
                      ? 'text-[#16A34A] dark:text-green-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }
                >
                  {portalCookieConfigured ? 'Configured' : 'Not set'}
                </strong>
              </span>
            </div>

            {portalSyncStatus && (
              <div
                className={`p-2.5 rounded-xl text-xs leading-relaxed ${
                  portalSyncStatus.synced
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="font-semibold">
                  {portalSyncStatus.synced
                    ? `Live Feed Verified (${portalSyncStatus.coordinatesUpdated || 0} updated)`
                    : portalSyncStatus.authRequired
                    ? 'Portal Auth Required'
                    : portalSyncStatus.corsBlocked
                    ? 'CORS / Network Error'
                    : 'No Live Feed Received'}
                  <span className="font-mono-num font-normal opacity-80 ml-2">
                    (checked{' '}
                    {new Date(portalSyncStatus.checkedAt).toLocaleTimeString('en-US', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    )
                  </span>
                </div>
                <p className="mt-0.5">{portalSyncStatus.message}</p>
              </div>
            )}
          </div>
        )}

        {/* Filter Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'all', label: `All (${counts.all})`, activeCls: 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' },
              { id: 'Active', label: `Active (${counts.Active})`, activeCls: 'bg-[#16A34A] text-white' },
              { id: 'Inactive', label: `Stopped (${counts.Inactive})`, activeCls: 'bg-[#DC2626] text-white' },
              { id: 'Unknown', label: `Pending Sync (${counts.Unknown})`, activeCls: 'bg-[#6B7280] text-white' },
              { id: 'near', label: `Near You (${counts.near})`, activeCls: 'bg-[#00875A] text-white' },
              { id: 'hire', label: `Hire (${counts.hire})`, activeCls: 'bg-[#EA580C] text-white' },
            ] as Array<{ id: FleetFilter; label: string; activeCls: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                filter === tab.id
                  ? `${tab.activeCls} shadow-sm`
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Fleet List */}
        {filtered.length === 0 ? (
          <div className="py-14 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {filter === 'near'
                ? 'Live GPS not available from portal (or device GPS permission not granted yet).'
                : filter === 'Active' || filter === 'Inactive'
                ? 'No vehicles have verified live telemetry for this status yet. Sync the portal feed to update.'
                : 'No vehicles match this filter.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setFilter('all');
              }}
              className="mt-3 min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Show All 26 Vehicles
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filtered.map((bus) => {
              const colorHex = getStatusColor(bus.effectiveStatus);
              const isHire = bus.label === 'Hire';
              const isNear =
                bus.isLive &&
                bus.effectiveStatus === 'Active' &&
                bus.distanceUserKm !== null &&
                bus.distanceUserKm <= 2.0;

              return (
                <article
                  key={bus.id}
                  className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col gap-2.5"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="w-12 h-12 rounded-2xl flex flex-col items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: colorHex }}
                    >
                      <span className="text-[9px] font-semibold uppercase opacity-85 leading-none">
                        {isHire ? 'Hire' : 'Bus'}
                      </span>
                      <span className="text-[13px] font-extrabold font-mono-num leading-tight">
                        {isHire ? 'Van' : bus.label}
                      </span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {bus.vehicleName}
                        </h2>
                        <div className="shrink-0 flex flex-col items-end gap-0.5">
                          <span
                            className="text-[11px] font-bold inline-flex items-center gap-1 text-right"
                            style={{ color: colorHex }}
                          >
                            <span
                              className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                                bus.isLive && bus.effectiveStatus === 'Active' && !bus.isCached ? 'animate-pulse' : ''
                              }`}
                              style={{ backgroundColor: colorHex }}
                            />
                            {bus.statusText}
                          </span>
                          {bus.isCached && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Cached / Not Live
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: colorHex }} />
                        <span className="truncate">{bus.originLabel}</span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3 h-3" />
                          {bus.driverName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <a
                          href={toTelHref(bus.driverPhone)}
                          className="inline-flex items-center gap-1 font-mono-num font-semibold text-[#00875A] dark:text-emerald-400 hover:underline"
                        >
                          <Phone className="w-3 h-3" />
                          {bus.driverPhone}
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Live telemetry strip */}
                  <div className="flex items-center justify-between gap-2 text-[11.5px] pt-2 border-t border-slate-100 dark:border-slate-800">
                    {bus.isLive && bus.distanceCampusKm !== null ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 truncate min-w-0">
                          <Clock className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                          <span className="truncate font-bangla">
                            {bus.liveLocationText || `${bus.distanceCampusKm.toFixed(1)} km from campus`}
                          </span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold font-mono-num shrink-0 ${
                            isNear
                              ? 'text-[#16A34A] dark:text-green-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Navigation className="w-3 h-3" />
                          {bus.speedKmh && bus.speedKmh > 0
                            ? `${bus.speedKmh} km/h`
                            : bus.distanceUserKm !== null
                            ? `${bus.distanceUserKm.toFixed(1)} km`
                            : `${bus.distanceCampusKm.toFixed(1)} km`}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        Pending Link Sync — no fresh live GPS coordinates yet
                      </span>
                    )}
                  </div>

                  {/* Actions including direct Track Live (Portal Link) on every bus */}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSingleInput('');
                        setSingleResult(null);
                        setModalBus(bus);
                      }}
                      className="flex-1 min-w-[116px] min-h-[42px] px-3 rounded-xl bg-[#00875A] hover:bg-[#006B47] text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {bus.isLive ? 'View / Track' : 'Sync / Track'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenLiveModal(bus)}
                      className="min-h-[42px] px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                      title="Open in-app Live BongoIoT Tracker"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#00875A] shrink-0" />
                      Live BongoIoT
                    </button>
                    <a
                      href={toTelHref(bus.driverPhone)}
                      className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center transition"
                      aria-label={`Call ${bus.driverName}`}
                    >
                      <Phone className="w-3.5 h-3.5 text-[#00875A]" />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* View / Track Modal */}
      {modalBus && (() => {
        const liveBus = buses.find((b) => b.id === modalBus.id) || modalBus;
        const isLive = hasRealCoords(liveBus);
        const effStatus = isLive ? liveBus.status : 'Unknown';
        const colorHex = getStatusColor(effStatus);
        const handleSingleSync = async () => {
          const trimmed = singleInput.trim();
          setSingleBusy(true);
          setSingleResult(null);
          try {
            const payload =
              trimmed.startsWith('{')
                ? { payloadJson: trimmed }
                : { trackingUrl: trimmed || liveBus.trackingUrl };
            const res = await onSyncSingleBus(liveBus.id, payload);
            setSingleResult(res);
          } finally {
            setSingleBusy(false);
          }
        };
        return (
          <div
            className="fixed inset-0 z-[850] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Track ${liveBus.vehicleName}`}
          >
            <div className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar animate-sheet-up bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
              <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-12 h-12 rounded-2xl text-white flex flex-col items-center justify-center shrink-0"
                    style={{ backgroundColor: colorHex }}
                  >
                    <span className="text-[9px] font-semibold uppercase opacity-85 leading-none">
                      {liveBus.label === 'Hire' ? 'Hire' : 'Bus'}
                    </span>
                    <span className="text-sm font-extrabold font-mono-num">
                      {liveBus.label === 'Hire' ? 'Van' : liveBus.label}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                      {liveBus.vehicleName} — {liveBus.originLabel}
                    </h2>
                    <p className="text-xs font-semibold" style={{ color: colorHex }}>
                      {getStatusLabel(liveBus)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalBus(null)}
                  className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                  aria-label="Close tracking modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500 dark:text-slate-400">Driver</div>
                  <div className="font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                    {liveBus.driverName}
                  </div>
                  <a
                    href={toTelHref(liveBus.driverPhone)}
                    className="text-[#00875A] dark:text-emerald-400 font-mono-num font-semibold inline-flex items-center gap-1 mt-1 hover:underline"
                  >
                    <Phone className="w-3 h-3" /> {liveBus.driverPhone}
                  </a>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                  <div className="text-slate-500 dark:text-slate-400">Live Telemetry</div>
                  {isLive && liveBus.lat !== null && liveBus.lng !== null ? (
                    <>
                      <div className="font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                        {liveBus.lat.toFixed(5)}, {liveBus.lng.toFixed(5)}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono-num mt-1">
                        {liveBus.etaCampusMin !== null
                          ? `ETA ~${liveBus.etaCampusMin} min`
                          : liveBus.speedKmh !== null
                          ? `${liveBus.speedKmh} km/h`
                          : 'Verified live feed'}
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-600 dark:text-slate-300 font-medium mt-1">
                      Pending Link Sync
                    </div>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {liveBus.bongoIotLinkId
                    ? `Portal Tracking Link (BongoIoT #${liveBus.bongoIotLinkId})`
                    : 'Official University Tracking Portal'}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = liveBus;
                      setModalBus(null);
                      onOpenLiveModal(target);
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#00875A] dark:text-emerald-400 inline-flex items-center justify-center gap-1.5 hover:bg-emerald-50 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Live BongoIoT
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyPortal(liveBus.id, liveBus.trackingUrl)}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === liveBus.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Sync / Paste Live Link or JSON */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  Sync / Paste Live Link or JSON
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  Paste a BongoIoT quickview URL or JSON telemetry (e.g.{' '}
                  <code className="font-mono-num">{'{"lat":23.8848,"lng":90.3608,"status":"Stopped"}'}</code>
                  ) to verify this bus via <code className="font-mono-num">/api/sync-buft-tracking</code>.
                </p>
                <textarea
                  rows={2}
                  value={singleInput}
                  onChange={(e) => setSingleInput(e.target.value)}
                  placeholder={liveBus.trackingUrl}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40 resize-none"
                />
                <button
                  type="button"
                  disabled={singleBusy}
                  onClick={handleSingleSync}
                  className="w-full min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-60 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${singleBusy ? 'animate-spin' : ''}`} />
                  {singleBusy ? 'Verifying...' : 'Sync This Bus Now'}
                </button>
                {singleResult && (
                  <p
                    className={`text-[11px] font-medium ${
                      singleResult.ok
                        ? 'text-[#16A34A] dark:text-green-400'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {singleResult.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = modalBus;
                    setModalBus(null);
                    onTrackBus(target);
                  }}
                  className="flex-1 min-h-[46px] rounded-2xl bg-[#00875A] hover:bg-[#006B47] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <MapPin className="w-4 h-4" />
                  Show on Map
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = modalBus;
                    setModalBus(null);
                    onReportSighting(target);
                  }}
                  className="min-h-[46px] px-3.5 rounded-2xl bg-[#EA580C] hover:bg-orange-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                  Report
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
