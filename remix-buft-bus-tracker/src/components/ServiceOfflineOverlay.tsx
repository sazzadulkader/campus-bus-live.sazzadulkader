import React, { useEffect, useState } from 'react';
import { Clock, RefreshCw } from 'lucide-react';

interface ServiceOfflineOverlayProps {
  visible: boolean;
  checking: boolean;
  onRetry: () => void;
  totalFleet: number;
  lastCheckedAt: string | null;
}

function getDhakaTimeString(): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
}

export const ServiceOfflineOverlay: React.FC<ServiceOfflineOverlayProps> = ({
  visible,
  checking,
  onRetry,
  totalFleet,
  lastCheckedAt,
}) => {
  const [dhakaTime, setDhakaTime] = useState<string>(() => getDhakaTimeString());

  useEffect(() => {
    if (!visible) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = setInterval(() => {
      setDhakaTime(getDhakaTimeString());
    }, 1000);
    return () => {
      document.body.style.overflow = prevOverflow;
      clearInterval(timer);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center p-4 sm:p-8 overflow-hidden bg-gradient-to-br from-[#031F16] via-[#062E22] to-[#0B1F3A] text-white select-none"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="offline-service-title"
      aria-describedby="offline-service-desc"
    >
      {/* Drifting ambient background orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 sm:w-[460px] sm:h-[460px] rounded-full bg-emerald-500/20 blur-3xl animate-offline-orb"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-24 w-80 h-80 sm:w-[460px] sm:h-[460px] rounded-full bg-sky-500/18 blur-3xl animate-offline-orb-delayed"
      />

      {/* Subtle dot grid texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.9) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />

      {/* Centered large-screen notice */}
      <div className="relative w-full max-w-xl lg:max-w-2xl rounded-3xl bg-white/[0.06] backdrop-blur-xl border border-white/15 shadow-[0_32px_90px_-16px_rgba(0,0,0,0.65)] px-6 py-8 sm:px-10 sm:py-11 text-center animate-offline-card">
        {/* Status Eyebrow */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-400/15 border border-amber-300/35 text-amber-200 text-[11px] sm:text-xs font-bold tracking-wider uppercase mb-6">
          <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" aria-hidden="true" />
          Service Currently Unavailable
        </div>

        {/* Animated Bus + Radar Showcase */}
        <div className="relative mx-auto w-full max-w-sm h-32 sm:h-36 flex items-center justify-center mb-5">
          {/* Concentric pulsing radar rings */}
          <div
            aria-hidden="true"
            className="absolute w-28 h-28 sm:w-32 sm:h-32 rounded-full border border-emerald-300/30 animate-offline-radar"
          />
          <div
            aria-hidden="true"
            className="absolute w-28 h-28 sm:w-32 sm:h-32 rounded-full border border-sky-300/25 animate-offline-radar-delayed"
          />

          {/* Floating coach bus icon */}
          <div className="relative z-10 animate-offline-bus">
            <svg
              width="148"
              height="68"
              viewBox="0 0 148 68"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="drop-shadow-[0_14px_24px_rgba(0,0,0,0.5)]"
            >
              {/* Roof AC condenser pod with 4 vent circles */}
              <rect x="34" y="6" width="58" height="8" rx="3" fill="#0F766E" stroke="#A7F3D0" strokeWidth="1" strokeOpacity="0.6" />
              <circle cx="46" cy="10" r="1.8" fill="#052E16" />
              <circle cx="57" cy="10" r="1.8" fill="#052E16" />
              <circle cx="68" cy="10" r="1.8" fill="#052E16" />
              <circle cx="79" cy="10" r="1.8" fill="#052E16" />

              {/* Sleek transit bus body */}
              <path
                d="M12 22C12 16.5 16.5 12 22 12H124C131.5 12 137 17.5 137 25V47C137 50.3 134.3 53 131 53H17C14.2 53 12 50.8 12 48V22Z"
                fill="#00A86B"
                stroke="#ECFDF5"
                strokeWidth="2"
              />
              {/* Bottom blue accent stripe */}
              <path d="M12 43H137V47C137 50.3 134.3 53 131 53H17C14.2 53 12 50.8 12 48V43Z" fill="#0284C7" />
              <rect x="13" y="40.5" width="123" height="2.6" fill="#FFFFFF" fillOpacity="0.85" />

              {/* Panoramic dark windows */}
              <rect x="19" y="19" width="19" height="15" rx="3" fill="#0B192C" />
              <rect x="42" y="19" width="21" height="15" rx="3" fill="#0B192C" />
              <rect x="67" y="19" width="21" height="15" rx="3" fill="#0B192C" />
              <rect x="92" y="19" width="19" height="15" rx="3" fill="#0B192C" />
              {/* Front curved windshield */}
              <path d="M115 19H127.5C131.2 19 134 22 134 25.5V34H115V19Z" fill="#0B192C" />
              {/* Soft sky reflections */}
              <path d="M22 21H31L26 32H20L22 21Z" fill="#FFFFFF" fillOpacity="0.16" />
              <path d="M45 21H54L49 32H43L45 21Z" fill="#FFFFFF" fillOpacity="0.16" />
              <path d="M70 21H79L74 32H68L70 21Z" fill="#FFFFFF" fillOpacity="0.16" />
              <path d="M118 21H127L123 32H116L118 21Z" fill="#FFFFFF" fillOpacity="0.22" />

              {/* Softly pulsing amber headlight beam */}
              <ellipse cx="135.5" cy="46.5" rx="3" ry="2.2" fill="#FDE047" className="animate-pulse" />
              {/* Rear tail lamp */}
              <rect x="12" y="44.5" width="3.5" height="5" rx="1" fill="#F87171" />

              {/* Wheels */}
              <circle cx="38" cy="54" r="9.5" fill="#0F172A" stroke="#E2E8F0" strokeWidth="2" />
              <circle cx="38" cy="54" r="4" fill="#64748B" />
              <circle cx="109" cy="54" r="9.5" fill="#0F172A" stroke="#E2E8F0" strokeWidth="2" />
              <circle cx="109" cy="54" r="4" fill="#64748B" />
            </svg>
          </div>

          {/* Animated scrolling dashed road line */}
          <div
            aria-hidden="true"
            className="absolute bottom-2 inset-x-4 h-[3px] rounded-full overflow-hidden bg-white/15"
          >
            <div className="w-[200%] h-full animate-offline-road" />
          </div>
        </div>

        {/* Main Headline */}
        <h1
          id="offline-service-title"
          className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-tight"
        >
          All Buses Are Currently Offline
        </h1>

        <p
          id="offline-service-desc"
          className="mt-3 sm:mt-4 text-sm sm:text-base lg:text-lg text-emerald-50/85 max-w-lg mx-auto leading-relaxed"
        >
          Tracking is temporarily closed while all {totalFleet} BUFT buses report unknown status.
          Live service usually opens at{' '}
          <strong className="font-mono-num text-amber-300 font-bold">7:00 AM</strong>.
        </p>

        {/* Live Dhaka Time & Opening Schedule Strip */}
        <div className="mt-6 sm:mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md mx-auto">
          <div className="rounded-2xl bg-white/[0.08] border border-white/12 px-4 py-3 flex items-center justify-center gap-2.5">
            <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
            <div className="text-left">
              <div className="text-[10px] uppercase tracking-wider text-emerald-100/70 font-semibold leading-none">
                Usually Opens
              </div>
              <div className="text-base sm:text-lg font-extrabold font-mono-num text-white leading-tight mt-0.5">
                7:00 AM
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-white/[0.08] border border-white/12 px-4 py-3 flex items-center justify-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" aria-hidden="true" />
            <div className="text-left">
              <div className="text-[10px] uppercase tracking-wider text-emerald-100/70 font-semibold leading-none">
                Dhaka Time
              </div>
              <div className="text-base sm:text-lg font-extrabold font-mono-num text-emerald-200 leading-tight mt-0.5">
                {dhakaTime}
              </div>
            </div>
          </div>
        </div>

        {/* Manual Check Again Trigger */}
        <div className="mt-7 flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            disabled={checking}
            className="min-h-[48px] px-7 rounded-2xl bg-[#00A86B] hover:bg-[#00875A] active:scale-[0.98] disabled:opacity-70 text-white text-sm sm:text-base font-bold shadow-lg shadow-emerald-950/50 border border-emerald-300/35 inline-flex items-center gap-2 transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            {checking ? 'Checking Live Status...' : 'Check Live Status'}
          </button>

          <p className="text-[11px] text-emerald-100/60">
            The app unlocks automatically as soon as any bus comes online.
            {lastCheckedAt
              ? ` · Last checked ${new Date(lastCheckedAt).toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
          </p>
        </div>

        <p className="mt-6 text-[11px] text-white/45">By Sazzadul Kader</p>
      </div>
    </div>
  );
};
