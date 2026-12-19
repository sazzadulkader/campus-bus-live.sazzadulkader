import type { BusAvailabilityState } from '../types/bus';

interface FluentBus3DIconProps {
  status: BusAvailabilityState;
  code: string;
  size?: 'sm' | 'md' | 'lg';
  elevated?: boolean;
}

export function FluentBus3DIcon({
  status,
  code,
  size = 'md',
  elevated = false,
}: FluentBus3DIconProps) {
  const palette =
    status === 'active'
      ? {
          tileBg: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70',
          body: '#10B981',
          stroke: '#0f172a',
          glass: '#ffffff',
          tire: '#1e293b',
          signText: '#16A34A',
        }
      : status === 'inactive'
      ? {
          tileBg: 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70',
          body: '#DC2626',
          stroke: '#0f172a',
          glass: '#ffffff',
          tire: '#1e293b',
          signText: '#991b1b',
        }
      : {
          tileBg: 'bg-[#F8FAFC] dark:bg-slate-800/70 border-[#E2E8F0] dark:border-slate-700',
          body: '#64748B',
          stroke: '#0f172a',
          glass: '#ffffff',
          tire: '#1e293b',
          signText: '#334155',
        };

  const sizeClass =
    size === 'lg'
      ? 'w-16 h-16 rounded-2xl p-1.5'
      : size === 'sm'
      ? 'w-11 h-11 rounded-xl p-1'
      : 'w-12 h-12 sm:w-14 sm:h-14 rounded-2xl p-1.5';

  const iconMotionClass =
    status === 'active'
      ? 'bus-icon-active'
      : status === 'inactive'
      ? 'bus-icon-inactive'
      : 'bus-icon-unknown';

  return (
    <div
      className={`fluent-icon-tile relative shrink-0 select-none border ${sizeClass} ${palette.tileBg} flex items-center justify-center transition-transform duration-200 ${
        elevated ? 'scale-105' : ''
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        className={`w-full h-full block ${iconMotionClass}`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Side Mirrors with Thin Dark Vector Border */}
        <path
          d="M11.5 16.5H7.2C5.4 16.5 4.2 17.7 4.2 19.5V21"
          stroke={palette.stroke}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect
          x="2.2"
          y="20.5"
          width="4.5"
          height="9"
          rx="1.6"
          fill={palette.body}
          stroke={palette.stroke}
          strokeWidth="1.8"
        />

        <path
          d="M52.5 16.5H56.8C58.6 16.5 59.8 17.7 59.8 19.5V21"
          stroke={palette.stroke}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <rect
          x="57.3"
          y="20.5"
          width="4.5"
          height="9"
          rx="1.6"
          fill={palette.body}
          stroke={palette.stroke}
          strokeWidth="1.8"
        />

        {/* Front Wheels */}
        <rect
          x="14.5"
          y="50.5"
          width="8.5"
          height="7.5"
          rx="2.2"
          fill={palette.tire}
          stroke={palette.stroke}
          strokeWidth="1.8"
        />
        <rect
          x="41"
          y="50.5"
          width="8.5"
          height="7.5"
          rx="2.2"
          fill={palette.tire}
          stroke={palette.stroke}
          strokeWidth="1.8"
        />

        {/* Flat Minimalist Arched Front Bus Body with Crisp Thin Dark Border */}
        <path
          d="M11.5 14.5C11.5 9.2 20.2 7 32 7C43.8 7 52.5 9.2 52.5 14.5V47.2C52.5 50.2 50 52.5 47 52.5H17C14 52.5 11.5 50.2 11.5 47.2V14.5Z"
          fill={palette.body}
          stroke={palette.stroke}
          strokeWidth="2"
          strokeLinejoin="round"
        />

        {/* Top Destination Marquee */}
        <rect
          x="18.5"
          y="10.8"
          width="27"
          height="5.6"
          rx="1.4"
          fill={palette.glass}
          stroke={palette.stroke}
          strokeWidth="1.4"
        />
        <text
          x="32"
          y="14.9"
          textAnchor="middle"
          fill={palette.signText}
          fontSize="4.6"
          fontWeight="800"
          fontFamily="JetBrains Mono, ui-monospace, monospace"
        >
          {code}
        </text>

        {/* Split Panoramic Front Windshield */}
        <path
          d="M14.2 21.6C14.2 19.9 15.6 18.6 17.3 18.6H30.6V35.5H17.8C15.7 35.5 14.2 34 14.2 31.9V21.6Z"
          fill={palette.glass}
          stroke={palette.stroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M33.4 18.6H46.7C48.4 18.6 49.8 19.9 49.8 21.6V31.9C49.8 34 48.3 35.5 46.2 35.5H33.4V18.6Z"
          fill={palette.glass}
          stroke={palette.stroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />

        {/* Twin Round Headlights */}
        <circle cx="16.8" cy="40.8" r="2.2" fill={palette.glass} stroke={palette.stroke} strokeWidth="1.3" />
        <circle cx="22.4" cy="40.8" r="2.2" fill={palette.glass} stroke={palette.stroke} strokeWidth="1.3" />
        <circle cx="41.6" cy="40.8" r="2.2" fill={palette.glass} stroke={palette.stroke} strokeWidth="1.3" />
        <circle cx="47.2" cy="40.8" r="2.2" fill={palette.glass} stroke={palette.stroke} strokeWidth="1.3" />

        {/* Lower Indicator / Fog Lamps */}
        <rect
          x="15.2"
          y="45.6"
          width="6.2"
          height="2.5"
          rx="1"
          fill={palette.glass}
          stroke={palette.stroke}
          strokeWidth="1.2"
        />
        <rect
          x="42.6"
          y="45.6"
          width="6.2"
          height="2.5"
          rx="1"
          fill={palette.glass}
          stroke={palette.stroke}
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
