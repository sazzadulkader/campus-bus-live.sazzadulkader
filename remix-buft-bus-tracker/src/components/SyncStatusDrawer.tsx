import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BusVehicle, SyncState } from '../types/app';

interface SyncStatusDrawerProps {
  open: boolean;
  onClose: () => void;
  buses: BusVehicle[];
  proxyEndpoint: string;
  lastLiveSyncedAt: string | null;
  lastError: string | null;
  isSyncing: boolean;
  onRetryAll: () => void;
  onRetryOne: (bus: BusVehicle) => Promise<void>;
  onOpenLiveModal: (bus: BusVehicle) => void;
}

function getSyncBadgeStyle(state: SyncState | undefined): {
  label: string;
  cls: string;
  icon: React.ReactNode;
} {
  switch (state) {
    case 'Synced':
      return {
        label: 'Synced',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
        icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
      };
    case 'Manual/Cached':
      return {
        label: 'Cached / Not Live',
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
        icon: <Database className="w-3 h-3 shrink-0" />,
      };
    case 'Timeout':
      return {
        label: 'Timeout',
        cls: 'bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300',
        icon: <Clock className="w-3 h-3 shrink-0" />,
      };
    case 'CORS/Frame Blocked':
    default:
      return {
        label: 'CORS/Frame Blocked',
        cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
        icon: <ShieldAlert className="w-3 h-3 shrink-0" />,
      };
  }
}

export const SyncStatusDrawer: React.FC<SyncStatusDrawerProps> = ({
  open,
  onClose,
  buses,
  proxyEndpoint,
  lastLiveSyncedAt,
  lastError,
  isSyncing,
  onRetryAll,
  onRetryOne,
  onOpenLiveModal,
}) => {
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | SyncState>('all');

  if (!open) return null;

  const counts = {
    Synced: buses.filter((b) => b.syncState === 'Synced').length,
    'Manual/Cached': buses.filter((b) => b.syncState === 'Manual/Cached').length,
    Timeout: buses.filter((b) => b.syncState === 'Timeout').length,
    'CORS/Frame Blocked': buses.filter(
      (b) => !b.syncState || b.syncState === 'CORS/Frame Blocked'
    ).length,
  };

  const visible = buses.filter((b) => {
    if (filter === 'all') return true;
    const st: SyncState = b.syncState || 'CORS/Frame Blocked';
    return st === filter;
  });

  const handleRetrySingle = async (bus: BusVehicle) => {
    setRetryingId(bus.id);
    try {
      await onRetryOne(bus);
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[880] bg-black/50 backdrop-blur-sm flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Sync Status and Diagnostics"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-lg h-full bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Sync Status &amp; Diagnostics
            </h2>
            <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5 break-all">
              Primary proxy: {proxyEndpoint}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            aria-label="Close sync status drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary & Controls */}
        <div className="shrink-0 px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11.5px] text-slate-600 dark:text-slate-300">
              Last Live Sync:{' '}
              <strong className="font-mono-num text-slate-900 dark:text-white">
                {lastLiveSyncedAt
                  ? new Date(lastLiveSyncedAt).toLocaleTimeString('en-US', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : 'Never'}
              </strong>
            </div>
            <button
              type="button"
              onClick={onRetryAll}
              disabled={isSyncing}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#00875A] hover:bg-[#006B47] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Testing Sync...' : 'Test / Retry Sync'}
            </button>
          </div>

          {lastError && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 flex items-start gap-2 text-[11.5px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>{lastError}</span>
            </div>
          )}

          {/* Filter pills */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `All (${buses.length})` },
                { id: 'Synced', label: `Synced (${counts.Synced})` },
                { id: 'Manual/Cached', label: `Cached (${counts['Manual/Cached']})` },
                { id: 'Timeout', label: `Timeout (${counts.Timeout})` },
                { id: 'CORS/Frame Blocked', label: `Blocked (${counts['CORS/Frame Blocked']})` },
              ] as Array<{ id: 'all' | SyncState; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  filter === opt.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Per-Bus Diagnostic List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
          {visible.map((bus) => {
            const badge = getSyncBadgeStyle(bus.syncState);
            const busy = retryingId === bus.id;
            return (
              <div key={bus.id} className="px-4 py-3 space-y-1.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {bus.vehicleName} — {bus.originLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {bus.syncDetail || bus.lastUpdated}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.cls}`}
                  >
                    {badge.icon}
                    {badge.label}
                  </span>
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRetrySingle(bus)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin text-[#00875A]' : ''}`} />
                    {busy ? 'Retrying...' : 'Retry'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLiveModal(bus)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-[#00875A] dark:text-emerald-400 cursor-pointer"
                  >
                    In-App View
                  </button>
                  <a
                    href={bus.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 hover:border-[#00875A]"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Open in New Tab
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
