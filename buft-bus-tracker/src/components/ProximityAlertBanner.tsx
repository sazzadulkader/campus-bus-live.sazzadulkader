import React from 'react';
import { Bell, BellOff, Volume2, VolumeX, X } from 'lucide-react';
import { toBanglaDigits } from '../data/campusData';
import type { ProximityAlertItem } from '../types/app';

interface ProximityAlertBannerProps {
  alert: ProximityAlertItem | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  notifPermission: NotificationPermission | 'unsupported';
  onRequestNotifPermission: () => void;
  onDismiss: () => void;
  onViewBus: (busId: string) => void;
}

export const ProximityAlertBanner: React.FC<ProximityAlertBannerProps> = ({
  alert,
  soundEnabled,
  onToggleSound,
  notifPermission,
  onRequestNotifPermission,
  onDismiss,
  onViewBus,
}) => {
  if (!alert) return null;

  const bnLabel = /^\d+$/.test(alert.busLabel) ? toBanglaDigits(alert.busLabel) : alert.busLabel;
  const distStr = alert.distanceKm.toFixed(1);
  const bnDist = toBanglaDigits(distStr);
  const bnEta = toBanglaDigits(alert.etaMin);

  return (
    <div
      className="fixed top-[104px] left-3 right-3 lg:left-auto lg:right-6 lg:w-[400px] z-[700] animate-toast-in"
      role="alert"
      aria-live="polite"
    >
      <div className="rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white backdrop-blur-md shadow-2xl border border-[#EA580C]/50 overflow-hidden">
        <div className="p-3 flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#EA580C] flex items-center justify-center shrink-0 mt-0.5">
            <Bell className="w-4 h-4 text-white" />
          </div>

          <button
            type="button"
            onClick={() => onViewBus(alert.busId)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="text-[12.5px] font-bold font-bangla leading-snug text-orange-100">
              বাস {bnLabel} আপনার কাছেই আছে! ({bnDist} কি.মি. দূরে, আনুমানিক {bnEta} মিনিট লাগবে)
            </div>
            <div className="text-[11.5px] text-slate-200 leading-snug mt-0.5">
              Bus {alert.busLabel} is near you! ({distStr} km away, ~{alert.etaMin} mins)
            </div>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Dismiss proximity alert"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3 pb-2.5 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={onToggleSound}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-medium transition cursor-pointer"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-300" />
                Sound & Vibrate On
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                Muted
              </>
            )}
          </button>

          {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={onRequestNotifPermission}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00875A] hover:bg-[#006B47] font-semibold transition cursor-pointer"
            >
              {notifPermission === 'denied' ? (
                <>
                  <BellOff className="w-3.5 h-3.5" />
                  Notifications Blocked
                </>
              ) : (
                <>
                  <Bell className="w-3.5 h-3.5" />
                  Enable Alerts
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
