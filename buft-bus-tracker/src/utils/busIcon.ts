import L from 'leaflet';
import { getStatusColor } from '../data/campusData';
import type { BusVehicle } from '../types/app';

function escapeSvgText(input: string): string {
  return input.replace(/[<>&"']/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

/**
 * Overhead realistic transit/coach bus icon inspired by real aerial fleet photography:
 * sleek rectangular coach silhouette, twin forward-projecting wing mirrors, curved panoramic
 * windshield, raised front roof AC pod with 4 circular cooling fans, molded roof seams,
 * rear escape/vent hatch, and flat tail with brake lamps.
 */
export function createCoachBusIcon(
  bus: BusVehicle,
  options: {
    isSelected?: boolean;
    isReal?: boolean;
    showCachedDot?: boolean;
  } = {}
): L.DivIcon {
  const { isSelected = false, isReal = true, showCachedDot = true } = options;
  const safeLabel = escapeSvgText(bus.label);
  const isHire = bus.label === 'Hire';
  const heading = isReal && bus.heading !== null && Number.isFinite(bus.heading) ? Math.round(bus.heading) : 0;

  const effectiveStatus = isReal ? bus.status : 'Unknown';
  const bodyColor = getStatusColor(effectiveStatus);
  const palette =
    effectiveStatus === 'Active'
      ? {
          roofBase: '#1EB958',
          roofTop: '#4ADE80',
          roofSide: '#15803D',
          acPod: '#16A34A',
          acRim: '#0F6B33',
          hatch: '#22C55E',
          glow: 'rgba(22,163,74,0.32)',
          headlight: '#FEF08A',
          brake: '#F87171',
        }
      : effectiveStatus === 'Inactive'
      ? {
          roofBase: '#DC2626',
          roofTop: '#F87171',
          roofSide: '#991B1B',
          acPod: '#C81E1E',
          acRim: '#7F1D1D',
          hatch: '#EF4444',
          glow: 'rgba(220,38,38,0.22)',
          headlight: '#F8FAFC',
          brake: '#FCA5A5',
        }
      : {
          roofBase: '#64748B',
          roofTop: '#94A3B8',
          roofSide: '#475569',
          acPod: '#5A677A',
          acRim: '#334155',
          hatch: '#7C8BA1',
          glow: 'rgba(100,116,139,0.2)',
          headlight: '#E2E8F0',
          brake: '#991B1B',
        };

  // Unique gradient ID per bus marker so SVG defs never collide across the 26 icons
  const gradId = `buft-roof-${escapeSvgText(bus.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const scale = isSelected ? 1.13 : 1;
  const opacity = isReal ? (bus.isCached ? 0.94 : effectiveStatus === 'Unknown' ? 0.92 : 1) : 0.85;
  const pulseHtml = isReal && effectiveStatus === 'Active' ? '<div class="buft-active-pulse-ring"></div>' : '';

  const ringHtml = isSelected
    ? `<div style="position:absolute;top:50%;left:50%;width:58px;height:58px;transform:translate(-50%,-50%);border-radius:9999px;border:2.6px solid #0F172A;box-shadow:0 0 0 3.5px rgba(255,255,255,0.95),0 6px 14px rgba(15,23,42,0.32);pointer-events:none;"></div>`
    : `<div style="position:absolute;top:50%;left:50%;width:48px;height:48px;transform:translate(-50%,-50%);border-radius:9999px;background:${palette.glow};pointer-events:none;"></div>`;

  const cachedDotHtml =
    showCachedDot && bus.isCached
      ? '<span title="Cached / Not Live" style="position:absolute;top:4px;right:8px;width:9px;height:9px;border-radius:9999px;background:#F59E0B;border:1.8px solid #FFFFFF;box-shadow:0 1px 3px rgba(0,0,0,0.4);"></span>'
      : '';

  const html = `
    <div style="position:relative;width:62px;height:66px;transform:scale(${scale});opacity:${opacity};transform-origin:center center;">
      ${pulseHtml}
      ${ringHtml}
      <!-- Overhead realistic coach/transit bus rotated by live GPS heading -->
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg);transform-origin:center center;transition:transform 0.4s cubic-bezier(0.2,0.8,0.2,1);filter:drop-shadow(0 4px 6px rgba(15,23,42,0.42));">
        <svg width="34" height="60" viewBox="0 0 40 70" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="${gradId}" x1="7" y1="0" x2="33" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="${palette.roofSide}"/>
              <stop offset="20%" stop-color="${palette.roofBase}"/>
              <stop offset="50%" stop-color="${palette.roofTop}"/>
              <stop offset="80%" stop-color="${palette.roofBase}"/>
              <stop offset="100%" stop-color="${palette.roofSide}"/>
            </linearGradient>
          </defs>

          <!-- Twin forward-projecting commercial bus wing mirrors -->
          <path d="M8.5 11L2.8 8.4L2.2 10.1L7.8 13.1" fill="#0F172A"/>
          <rect x="1" y="7.1" width="2.4" height="4.8" rx="1" fill="#1E293B" stroke="#475569" stroke-width="0.4"/>
          <path d="M31.5 11L37.2 8.4L37.8 10.1L32.2 13.1" fill="#0F172A"/>
          <rect x="36.6" y="7.1" width="2.4" height="4.8" rx="1" fill="#1E293B" stroke="#475569" stroke-width="0.4"/>

          <!-- Subtle rubber tire peeks tucked under sleek coach body -->
          <rect x="5.4" y="16" width="2.2" height="7" rx="1" fill="#0F172A"/>
          <rect x="32.4" y="16" width="2.2" height="7" rx="1" fill="#0F172A"/>
          <rect x="5.4" y="45" width="2.2" height="7.5" rx="1" fill="#0F172A"/>
          <rect x="32.4" y="45" width="2.2" height="7.5" rx="1" fill="#0F172A"/>

          <!-- Full-length rectangular coach body with slight front curve & crisp white outline -->
          <path d="M6.8 9.2C6.8 4.4 10.6 2 20 2C29.4 2 33.2 4.4 33.2 9.2V62.8C33.2 65.8 31.3 67.6 28.4 67.6H11.6C8.7 67.6 6.8 65.8 6.8 62.8V9.2Z" fill="url(#${gradId})" stroke="#FFFFFF" stroke-width="1.6"/>

          <!-- Front bumper bevel & corner headlights -->
          <path d="M9.6 4.4C12.2 3.1 15.8 2.6 20 2.6C24.2 2.6 27.8 3.1 30.4 4.4" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="0.9" stroke-linecap="round"/>
          <ellipse cx="11.2" cy="4.8" rx="2.1" ry="1.05" fill="${palette.headlight}"/>
          <ellipse cx="28.8" cy="4.8" rx="2.1" ry="1.05" fill="${palette.headlight}"/>

          <!-- Curved panoramic dark front windshield -->
          <path d="M8.6 9.8C8.6 6.5 12.2 5.2 20 5.2C27.8 5.2 31.4 6.5 31.4 9.8L30.8 14.3H9.2L8.6 9.8Z" fill="#0B1220"/>
          <!-- Windshield sky glare -->
          <path d="M10.8 7.1H21.2L17.4 12.6H9.9L10.8 7.1Z" fill="#FFFFFF" fill-opacity="0.28"/>
          <path d="M24.2 7.1H28.8L29.6 12.6H26.4L24.2 7.1Z" fill="#FFFFFF" fill-opacity="0.14"/>

          <!-- Longitudinal roof rain-gutter seams -->
          <line x1="9.4" y1="15.5" x2="9.4" y2="61.5" stroke="#000000" stroke-opacity="0.18" stroke-width="0.9"/>
          <line x1="30.6" y1="15.5" x2="30.6" y2="61.5" stroke="#000000" stroke-opacity="0.18" stroke-width="0.9"/>

          <!-- Raised Front Roof AC Pod with iconic 4 circular cooling fans (from photo) -->
          <rect x="11.4" y="16.4" width="17.2" height="10.2" rx="2.4" fill="${palette.acPod}" stroke="${palette.acRim}" stroke-width="0.9"/>
          <rect x="12.6" y="17.4" width="14.8" height="2.4" rx="1" fill="#FFFFFF" fill-opacity="0.22"/>
          <!-- 4 circular AC fan grilles in a horizontal row -->
          <circle cx="14.1" cy="22.8" r="1.75" fill="#0F172A" stroke="#334155" stroke-width="0.45"/>
          <circle cx="18.0" cy="22.8" r="1.75" fill="#0F172A" stroke="#334155" stroke-width="0.45"/>
          <circle cx="22.0" cy="22.8" r="1.75" fill="#0F172A" stroke="#334155" stroke-width="0.45"/>
          <circle cx="25.9" cy="22.8" r="1.75" fill="#0F172A" stroke="#334155" stroke-width="0.45"/>
          <!-- Subtle fan cross blades -->
          <path d="M14.1 21.5V24.1M12.8 22.8H15.4M18.0 21.5V24.1M16.7 22.8H19.3M22.0 21.5V24.1M20.7 22.8H23.3M25.9 21.5V24.1M24.6 22.8H27.2" stroke="#64748B" stroke-width="0.35"/>

          <!-- Mid-roof molded structural ribs -->
          <rect x="12" y="29.4" width="16" height="17.2" rx="2" fill="#FFFFFF" fill-opacity="0.1" stroke="${palette.acRim}" stroke-opacity="0.35" stroke-width="0.7"/>
          <line x1="12" y1="38" x2="28" y2="38" stroke="#000000" stroke-opacity="0.14" stroke-width="0.7"/>

          <!-- Raised Rear Ventilation / Emergency Escape Hatch (from photo) -->
          <rect x="14.2" y="49" width="11.6" height="9.4" rx="2" fill="${palette.hatch}" stroke="${palette.acRim}" stroke-width="0.85"/>
          <rect x="16.4" y="51" width="7.2" height="5.4" rx="1.1" fill="${palette.roofBase}" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="0.6"/>
          <line x1="17.6" y1="53.7" x2="22.4" y2="53.7" stroke="#0F172A" stroke-opacity="0.4" stroke-width="0.65"/>

          <!-- Flat coach rear glass & tail lights -->
          <rect x="10.2" y="61.2" width="19.6" height="3.2" rx="1" fill="#0B1220"/>
          <rect x="12.2" y="62.0" width="15.6" height="0.9" rx="0.4" fill="#FFFFFF" fill-opacity="0.18"/>
          <rect x="9.6" y="65.4" width="4.8" height="1.35" rx="0.6" fill="${palette.brake}"/>
          <rect x="25.6" y="65.4" width="4.8" height="1.35" rx="0.6" fill="${palette.brake}"/>
          <rect x="17.2" y="65.5" width="5.6" height="1.05" rx="0.5" fill="#DC2626" fill-opacity="0.85"/>
        </svg>
      </div>

      <!-- Compact upright bus number pill anchored cleanly on mid-roof -->
      <div style="position:absolute;top:52%;left:50%;transform:translate(-50%,-50%);min-width:${isHire ? '32px' : '24px'};height:17px;padding:0 ${isHire ? '4px' : '3px'};border-radius:9999px;background:#FFFFFF;color:#0F172A;border:1.8px solid ${bodyColor};font-family:'JetBrains Mono',ui-monospace,monospace;font-size:${isHire ? '8.5px' : '10px'};font-weight:800;display:flex;align-items:center;justify-content:center;line-height:1;box-shadow:0 2px 5px rgba(15,23,42,0.34);letter-spacing:-0.02em;white-space:nowrap;">
        ${safeLabel}
      </div>
      ${cachedDotHtml}
    </div>
  `;

  return L.divIcon({
    className: 'buft-bus-div-icon',
    html,
    iconSize: [62, 66],
    iconAnchor: [31, 33],
  });
}
