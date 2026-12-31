import React from 'react';
import { ArrowRight, ExternalLink, MapPin } from 'lucide-react';
import {
  BUFT_CAMPUS,
  BUFT_TRACKING_PORTAL_URL,
  BUS_ROUTES,
  getStatusColor,
  hasPlottableTelemetry,
} from '../data/campusData';
import type { BusVehicle } from '../types/app';

interface RoutesViewProps {
  buses: BusVehicle[];
  onShowRouteOnMap: (routeId: string) => void;
}

export const RoutesView: React.FC<RoutesViewProps> = ({ buses, onShowRouteOnMap }) => {
  return (
    <div className="h-full overflow-y-auto custom-scrollbar pb-28 lg:pb-8">
      <div className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              Official Route Origins
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {BUS_ROUTES.length} reference routes heading to BUFT Permanent Campus ({BUFT_CAMPUS.lat.toFixed(5)}, {BUFT_CAMPUS.lng.toFixed(5)})
            </p>
          </div>
          <a
            href={BUFT_TRACKING_PORTAL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-[#00875A] dark:text-emerald-400 inline-flex items-center gap-1 hover:underline shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Verify on sms.buft.ac.bd
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {BUS_ROUTES.map((route) => {
            const routeBuses = buses.filter((b) => b.routeId === route.id);
            const activeCount = routeBuses.filter((b) => hasPlottableTelemetry(b) && b.status === 'Active').length;
            const inactiveCount = routeBuses.filter((b) => hasPlottableTelemetry(b) && b.status === 'Inactive').length;
            const pendingCount = routeBuses.length - activeCount - inactiveCount;

            return (
              <div
                key={route.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: route.color }}
                      />
                      <span className="truncate">{route.areaGroup}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num shrink-0">~{route.distanceKm} km</span>
                    </div>
                    <h2 className="mt-1 text-[15px] font-bold text-slate-900 dark:text-white">
                      {route.name}
                    </h2>
                  </div>

                  <div className="text-right shrink-0 text-[11px] font-mono-num font-semibold">
                    {activeCount > 0 && (
                      <div className="text-[#16A34A] dark:text-green-400">{activeCount} Active</div>
                    )}
                    {inactiveCount > 0 && (
                      <div className="text-[#DC2626] dark:text-red-400">{inactiveCount} Inactive</div>
                    )}
                    {pendingCount > 0 && (
                      <div className="text-[#6B7280] dark:text-slate-400">{pendingCount} Pending Sync</div>
                    )}
                  </div>
                </div>

                {/* Stops */}
                <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-1.5 gap-y-1 py-2 border-y border-slate-100 dark:border-slate-800">
                  <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: route.color }} />
                  {route.stops.map((stop, idx) => (
                    <React.Fragment key={stop.name}>
                      <span>{stop.name}</span>
                      {idx < route.stops.length - 1 && (
                        <span className="text-slate-400" aria-hidden="true">→</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>

                {/* Assigned Vehicles with truthful status color */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Assigned Vehicles ({routeBuses.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {routeBuses.map((b) => {
                      const isLive = hasPlottableTelemetry(b);
                      const hex = getStatusColor(isLive ? b.status : 'Unknown');
                      return (
                        <span
                          key={b.id}
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-200/70 dark:border-slate-700/70"
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: hex }}
                          />
                          <span className="font-mono-num">{b.vehicleName}</span>
                          <span className="text-slate-400 font-normal">({b.driverName})</span>
                        </span>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onShowRouteOnMap(route.id)}
                  className="mt-auto min-h-[44px] w-full rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-[#00875A] hover:text-white text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <span>Show Route on Map</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
