import { useId } from 'react';
import type { BusAvailabilityState } from '../types/bus';

interface TelegramStatusStickerProps {
  status: BusAvailabilityState;
  size?: 'sm' | 'md' | 'lg';
  elevated?: boolean;
}

/**
 * Multi-layered, offline-first Telegram-style animated SVG stickers matching
 * the user's three reference stickers:
 * - active:   Cool smug smiley with pixelated sunglasses (sliding shades + swagger bob)
 * - inactive: Peeking through fingers smiley (hands shifting + darting peek eye)
 * - unknown:  Wide surprised eyes + "o" mouth (scanning pupils + blink + hop)
 */
export function TelegramStatusSticker({
  status,
  size = 'sm',
  elevated = false,
}: TelegramStatusStickerProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const sizeClass =
    size === 'lg'
      ? 'w-16 h-16'
      : size === 'sm'
      ? 'w-12 h-12'
      : 'w-14 h-14';

  return (
    <div
      className={`relative shrink-0 select-none ${sizeClass} flex items-center justify-center ${
        elevated ? 'scale-105' : ''
      }`}
      aria-hidden="true"
    >
      {status === 'active' && <ActiveCoolShadesSticker uid={uid} />}
      {status === 'inactive' && <InactivePeekHandsSticker uid={uid} />}
      {status === 'unknown' && <UnknownSurprisedSticker uid={uid} />}
    </div>
  );
}

/* 1. ACTIVE: Smug cool smiley with 8-bit pixelated sunglasses sliding up/down + subtle hand */
function ActiveCoolShadesSticker({ uid }: { uid: string }) {
  const faceGrad = `tg-cool-face-${uid}`;
  const handGrad = `tg-cool-hand-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      className="w-full h-full block overflow-visible"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={faceGrad} cx="42%" cy="22%" r="78%">
          <stop offset="0%" stopColor="#FFFDE0" />
          <stop offset="32%" stopColor="#FFF04D" />
          <stop offset="78%" stopColor="#FFD21E" />
          <stop offset="100%" stopColor="#F59E0B" />
        </radialGradient>
        <linearGradient id={handGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFE95C" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>

      <g className="tg-cool-head">
        {/* Bold orange-outlined glossy yellow head */}
        <circle
          cx="32"
          cy="34"
          r="23"
          fill={`url(#${faceGrad})`}
          stroke="#C2410C"
          strokeWidth="2.3"
        />

        {/* Crisp top highlight arc */}
        <ellipse
          cx="26"
          cy="17.5"
          rx="8.5"
          ry="3.1"
          transform="rotate(-14 26 17.5)"
          fill="#FFFFFF"
          opacity="0.65"
        />

        {/* Subtle smug nose/cheek crease */}
        <path
          d="M32 30.5C33.8 33.8 33.8 36.8 31.6 38.5"
          stroke="#C2410C"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />

        {/* Smug half-lidded eyes */}
        <g className="tg-cool-eyes">
          {/* Left eye */}
          <path
            d="M17.5 29.8C18.5 34.8 27 34.8 28 29.8C25.2 28.6 20.5 28.6 17.5 29.8Z"
            fill="#FFFFFF"
            stroke="#1F130B"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <ellipse className="tg-cool-pupil" cx="23.2" cy="31.5" rx="3.1" ry="2.7" fill="#0F0A07" />
          <path
            d="M16.2 29.2C20.2 27.6 25 27.8 29 29.6"
            stroke="#1F130B"
            strokeWidth="2.1"
            strokeLinecap="round"
          />

          {/* Right eye */}
          <path
            d="M35.5 29.8C36.5 34.8 45 34.8 46 29.8C43.2 28.6 38.5 28.6 35.5 29.8Z"
            fill="#FFFFFF"
            stroke="#1F130B"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <ellipse className="tg-cool-pupil" cx="41.2" cy="31.5" rx="3.1" ry="2.7" fill="#0F0A07" />
          <path
            d="M34.5 29.4C38.5 27.8 43.2 27.6 47.2 29.2"
            stroke="#1F130B"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </g>

        {/* Crooked smug grin */}
        <g className="tg-cool-mouth">
          <path
            d="M23.5 43.6C29.5 42.4 36.2 40.4 40.5 37.8C39.2 43.2 31.8 46.8 23.5 43.6Z"
            fill="#FACC15"
            stroke="#1F130B"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M26 43.4C30.8 43 35.8 41.2 38.8 39.2"
            stroke="#FFFFFF"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.8"
          />
        </g>

        {/* Iconic tilted 8-bit pixelated "Deal With It" sunglasses sliding coolly */}
        <g className="tg-cool-shades" transform="rotate(-14 31 20)">
          {/* Left arm */}
          <rect x="2" y="13.5" width="7" height="3.2" fill="#0B0B0D" />
          {/* Left lens */}
          <rect x="9" y="11" width="19" height="4" fill="#0B0B0D" />
          <rect x="9" y="15" width="17" height="4" fill="#0B0B0D" />
          <rect x="11" y="19" width="13" height="3.5" fill="#0B0B0D" />
          <rect x="13" y="22.5" width="9" height="2.6" fill="#0B0B0D" />
          {/* Bridge */}
          <rect x="27" y="12" width="7" height="3.5" fill="#0B0B0D" />
          {/* Right lens */}
          <rect x="33" y="11" width="19" height="4" fill="#0B0B0D" />
          <rect x="35" y="15" width="17" height="4" fill="#0B0B0D" />
          <rect x="37" y="19" width="13" height="3.5" fill="#0B0B0D" />
          <rect x="39" y="22.5" width="9" height="2.6" fill="#0B0B0D" />
          {/* Crisp white checkerboard pixel reflections */}
          <rect x="12" y="13.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="16" y="13.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="14.5" y="16.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="18.5" y="16.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="36" y="13.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="40" y="13.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="38.5" y="16.8" width="2.8" height="2.8" fill="#FFFFFF" />
          <rect x="42.5" y="16.8" width="2.8" height="2.8" fill="#FFFFFF" />
        </g>

        {/* Cool yellow hand gripping edge of shades */}
        <g className="tg-cool-hand">
          <path
            d="M4.5 34.5C4.5 31.2 7.2 29.8 9.2 31.4L10.8 28.4C12.2 26.8 14.8 27.8 14.6 30.2L13.8 36.2L14.4 40.5C14.6 43.2 12.2 45 9.2 44.8C6 44.6 4.2 41.6 4.5 34.5Z"
            fill={`url(#${handGrad})`}
            stroke="#C2410C"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M8.5 33.5V40.5" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M11.3 32.5V39.5" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}

/* 2. INACTIVE: Shy squinting smiley peeking through both hands covering face */
function InactivePeekHandsSticker({ uid }: { uid: string }) {
  const faceGrad = `tg-peek-face-${uid}`;
  const handGrad = `tg-peek-hand-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      className="w-full h-full block overflow-visible"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={faceGrad} cx="42%" cy="22%" r="76%">
          <stop offset="0%" stopColor="#FFFDE0" />
          <stop offset="35%" stopColor="#FFF04D" />
          <stop offset="80%" stopColor="#FFD21E" />
          <stop offset="100%" stopColor="#F59E0B" />
        </radialGradient>
        <linearGradient id={handGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFE95C" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>

      <g className="tg-peek-head">
        {/* Bold orange-outlined glossy yellow face */}
        <circle
          cx="32"
          cy="32"
          r="23"
          fill={`url(#${faceGrad})`}
          stroke="#C2410C"
          strokeWidth="2.3"
        />

        {/* Crisp specular highlight */}
        <ellipse
          cx="26"
          cy="15.5"
          rx="8"
          ry="2.8"
          transform="rotate(-12 26 15.5)"
          fill="#FFFFFF"
          opacity="0.62"
        />

        {/* Furrowed slanted brows matching reference */}
        <path
          d="M16 20.5L28 29.2"
          stroke="#7C2D12"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M46 23.2L35.2 29.2"
          stroke="#7C2D12"
          strokeWidth="1.8"
          strokeLinecap="round"
        />

        {/* Left wide peeking eye */}
        <path
          d="M17.2 27.6C21 26.8 26.2 29 29.2 33.4C24.5 34.4 19.6 33.8 16.2 31.8C15.8 30.2 16.2 28.6 17.2 27.6Z"
          fill="#FFFFFF"
          stroke="#1F130B"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <ellipse className="tg-peek-pupil" cx="22.8" cy="31.2" rx="3.3" ry="2.8" fill="#0F0A07" />
        <circle cx="24" cy="30.2" r="0.9" fill="#FFFFFF" />

        {/* Right squeezed-shut squinting eye */}
        <path
          d="M35.5 32.8C39.2 32.2 43 32.4 47 32.8"
          stroke="#7C2D12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M37.2 30.2C40.5 30.8 43.2 30.8 45.8 29.8"
          stroke="#9A3412"
          strokeWidth="1.4"
          strokeLinecap="round"
        />

        {/* Left hand covering lower left face with 4 plump fingers */}
        <g className="tg-peek-hand-left">
          <path
            d="M8 43.8C7.6 39.2 10.6 36.8 12.6 38.2L11.2 34.5C10.8 32.8 13.4 31.8 14.5 33.6L16.4 37.2L15.4 32.6C15.1 30.8 17.8 30.2 18.7 32L20.6 36.4L20.4 32C20.4 30.2 23.1 30.1 23.6 32L25.2 37.2L25.8 34C26.2 32.5 28.6 33 28.5 34.8L27.8 43.8C27.2 49.4 22.8 52.8 17.6 52.5C12.4 52.2 8.4 48.6 8 43.8Z"
            fill={`url(#${handGrad})`}
            stroke="#C2410C"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M15.2 37.5L17.4 45.2" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M20 36.8L21.4 45" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M24.6 37.5L25 44.6" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
        </g>

        {/* Right hand peeking near right cheek with 4 plump fingers */}
        <g className="tg-peek-hand-right">
          <path
            d="M55.5 44.2C56 39.8 53 37.4 51.2 38.6L52.6 35C53 33.4 50.6 32.4 49.4 34L47.6 37.4L48.6 33C48.8 31.2 46.2 30.8 45.2 32.4L43.4 36.6L43.6 32.6C43.5 30.8 40.9 30.8 40.4 32.6L38.8 37.6L38.2 34.6C37.8 33 35.4 33.6 35.5 35.4L36.2 44.2C36.8 49.6 41 52.8 46.2 52.5C51.2 52.2 55.1 48.8 55.5 44.2Z"
            fill={`url(#${handGrad})`}
            stroke="#C2410C"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M48.6 37.8L46.4 45.2" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M43.8 37.2L42.4 45" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M39.4 37.8L39 44.6" stroke="#C2410C" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}

/* 3. UNKNOWN: Big touching wide surprised oval eyes + small round "o" mouth */
function UnknownSurprisedSticker({ uid }: { uid: string }) {
  const faceGrad = `tg-surp-face-${uid}`;

  return (
    <svg
      viewBox="0 0 64 64"
      className="w-full h-full block overflow-visible"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={faceGrad} cx="42%" cy="22%" r="76%">
          <stop offset="0%" stopColor="#FFFDE0" />
          <stop offset="35%" stopColor="#FFF04D" />
          <stop offset="80%" stopColor="#FFD21E" />
          <stop offset="100%" stopColor="#F59E0B" />
        </radialGradient>
      </defs>

      <g className="tg-surp-head">
        {/* Bold orange-outlined glossy yellow face */}
        <circle
          cx="32"
          cy="32"
          r="23"
          fill={`url(#${faceGrad})`}
          stroke="#C2410C"
          strokeWidth="2.3"
        />

        {/* Crisp specular highlight */}
        <ellipse
          cx="28"
          cy="14.5"
          rx="9"
          ry="2.8"
          transform="rotate(-10 28 14.5)"
          fill="#FFFFFF"
          opacity="0.62"
        />

        {/* Big touching oval white eyes with scanning pupils */}
        <g className="tg-surp-eyes">
          <ellipse
            cx="24.2"
            cy="28"
            rx="8.2"
            ry="11.2"
            fill="#FFFFFF"
            stroke="#92400E"
            strokeWidth="1.5"
          />
          <ellipse
            cx="39.8"
            cy="28"
            rx="8.2"
            ry="11.2"
            fill="#FFFFFF"
            stroke="#92400E"
            strokeWidth="1.5"
          />

          <g className="tg-surp-pupils">
            <ellipse cx="26.2" cy="30.2" rx="4.2" ry="6.2" fill="#17120E" />
            <ellipse cx="37.8" cy="30.2" rx="4.2" ry="6.2" fill="#17120E" />
            <circle cx="27.5" cy="27.5" r="1.2" fill="#FFFFFF" />
            <circle cx="39.1" cy="27.5" r="1.2" fill="#FFFFFF" />
          </g>
        </g>

        {/* Cute small round surprised "o" mouth */}
        <ellipse
          className="tg-surp-mouth"
          cx="32"
          cy="45.8"
          rx="3.9"
          ry="3.1"
          fill="#78350F"
        />
      </g>
    </svg>
  );
}
