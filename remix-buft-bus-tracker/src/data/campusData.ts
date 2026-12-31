import type { BusRoute, BusStatus, BusVehicle, NoticeItem, StudentRoutineRecord } from '../types/app.ts';
import { BONGOIOT_FEED_BY_FLEET_ID } from './bongoiotFeeds.ts';

export const BUFT_TRACKING_PORTAL_URL = 'https://sms.buft.ac.bd/index.php?ctg=tracking';

// Real proximity alerts require a fresh (< 3 min) GPS timestamp from an active moving bus
export const TELEMETRY_FRESH_MS = 3 * 60 * 1000;
// Map markers require fresh telemetry (3 min for Active/Running, 30 min for Stopped/Idle)
export const MAP_FRESH_INACTIVE_MS = 30 * 60 * 1000;

// Exact official Google Maps Place coordinates for BGMEA University of Fashion & Technology (BUFT)
// Source: buft.edu.bd/contact embed (0x3755c393782983bb:0x497bb1b7c3630bd0)
export const BUFT_CAMPUS = {
  name: 'BGMEA University of Fashion & Technology (BUFT)',
  shortName: 'BUFT Campus',
  nameBn: 'বিইউএফটি স্থায়ী ক্যাম্পাস',
  address: 'Beribadh, Nishatnagar, Turag, Dhaka 1230',
  lat: 23.8846779,
  lng: 90.361286,
};

export function getStatusColor(status: BusStatus): string {
  switch (status) {
    case 'Active':
      return '#16A34A'; // Green (verified live moving)
    case 'Inactive':
      return '#DC2626'; // Red (verified inactive / stopped today)
    case 'Unknown':
    default:
      return '#6B7280'; // Ash / Slate Grey (pending link sync / stale)
  }
}

export function hasRealCoords(bus: Pick<BusVehicle, 'telemetrySource' | 'lat' | 'lng'>): boolean {
  return (
    bus.telemetrySource !== 'none' &&
    typeof bus.lat === 'number' &&
    typeof bus.lng === 'number' &&
    Number.isFinite(bus.lat) &&
    Number.isFinite(bus.lng)
  );
}

// Strict map plotting rule: ONLY render a marker when valid live lat/lng arrived within the freshness window
export function hasPlottableTelemetry(
  bus: Pick<BusVehicle, 'telemetrySource' | 'telemetryTimestamp' | 'lat' | 'lng' | 'status'>,
  now = Date.now()
): boolean {
  if (!hasRealCoords(bus) || bus.telemetryTimestamp === null) return false;
  if (bus.status === 'Unknown') return false;
  const ageMs = now - bus.telemetryTimestamp;
  if (bus.status === 'Active') {
    return ageMs >= -60_000 && ageMs <= TELEMETRY_FRESH_MS;
  }
  return ageMs >= -60_000 && ageMs <= MAP_FRESH_INACTIVE_MS;
}

export function getStatusLabel(
  bus: Pick<BusVehicle, 'status' | 'rawStatus' | 'telemetrySource' | 'telemetryTimestamp' | 'lat' | 'lng'>,
  now = Date.now()
): string {
  if (bus.telemetrySource === 'none' || bus.telemetryTimestamp === null) {
    return 'Pending Link Sync';
  }
  const ageMin = Math.max(0, Math.round((now - bus.telemetryTimestamp) / 60000));
  if (!hasPlottableTelemetry(bus, now)) {
    return 'Pending Link Sync';
  }
  if (bus.rawStatus === 'Running' && bus.status === 'Active') {
    return ageMin <= 3 ? 'Running (Live)' : `Running (${ageMin}m ago)`;
  }
  if (bus.rawStatus === 'Stopped') {
    return 'Stopped (Live)';
  }
  if (bus.rawStatus === 'Idle') {
    return 'Idle (Live)';
  }
  if (bus.status === 'Active') return 'Verified Active';
  if (bus.status === 'Inactive') return 'Verified Stopped';
  return 'Pending Link Sync';
}

export function hasFreshTelemetry(
  bus: Pick<BusVehicle, 'telemetrySource' | 'telemetryTimestamp' | 'lat' | 'lng'>,
  now = Date.now()
): boolean {
  return (
    hasRealCoords(bus) &&
    bus.telemetryTimestamp !== null &&
    now - bus.telemetryTimestamp < TELEMETRY_FRESH_MS
  );
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearing(from: { lat: number; lng: number }, to: { lat: number; lng: number }): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function polylineLengthKm(pts: Array<{ lat: number; lng: number }>): number {
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    total += haversineKm(pts[i].lat, pts[i].lng, pts[i + 1].lat, pts[i + 1].lng);
  }
  return Number(total.toFixed(1));
}

// Reference Dhaka / Gazipur / Ashulia / Dhamrai corridor paths matching official BUFT origins
const RAW_ROUTES: Array<Omit<BusRoute, 'distanceKm'>> = [
  {
    id: 'azampur',
    name: 'Azampur',
    areaGroup: 'Uttara / Dhaka-Mymensingh Hwy',
    color: '#00875A',
    origin: 'Azampur',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Azampur', lat: 23.8685, lng: 90.4003 },
      { name: 'House Building', lat: 23.8742, lng: 90.4007 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'Dhour Bridge', lat: 23.8860, lng: 90.3785 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.8685, lng: 90.4003 },
      { lat: 23.8715, lng: 90.4005 },
      { lat: 23.8742, lng: 90.4007 },
      { lat: 23.8768, lng: 90.4006 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8828, lng: 90.3910 },
      { lat: 23.8860, lng: 90.3785 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'girls-hostel',
    name: 'BUFT, Girls Hostel',
    areaGroup: 'Nishatnagar / Local Shuttle',
    color: '#0D9488',
    origin: 'BUFT, Girls Hostel',
    destination: 'BUFT Campus',
    stops: [
      { name: 'BUFT Girls Hostel Area', lat: 23.8920, lng: 90.3620 },
      { name: 'Nishatnagar Road', lat: 23.8902, lng: 90.3662 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.8920, lng: 90.3620 },
      { lat: 23.8902, lng: 90.3662 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'mirpur-10',
    name: 'Mirpur-10',
    areaGroup: 'Mirpur',
    color: '#2563EB',
    origin: 'Mirpur-10',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Mirpur-10', lat: 23.8069, lng: 90.3687 },
      { name: 'Mirpur-12', lat: 23.8286, lng: 90.3646 },
      { name: 'Mirpur DOHS / Diabari', lat: 23.8515, lng: 90.3690 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.8069, lng: 90.3687 },
      { lat: 23.8180, lng: 90.3665 },
      { lat: 23.8286, lng: 90.3646 },
      { lat: 23.8410, lng: 90.3662 },
      { lat: 23.8515, lng: 90.3690 },
      { lat: 23.8710, lng: 90.3692 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'mirpur-14',
    name: 'Mirpur-14 (Via Metro)',
    areaGroup: 'Mirpur',
    color: '#1D4ED8',
    origin: 'Mirpur-14 (Via Metro)',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Mirpur-14', lat: 23.7985, lng: 90.3872 },
      { name: 'ECB Chattar', lat: 23.8165, lng: 90.3910 },
      { name: 'Kalshi', lat: 23.8219, lng: 90.3756 },
      { name: 'Diabari Metro', lat: 23.8682, lng: 90.3681 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.7985, lng: 90.3872 },
      { lat: 23.8165, lng: 90.3910 },
      { lat: 23.8219, lng: 90.3756 },
      { lat: 23.8460, lng: 90.3702 },
      { lat: 23.8682, lng: 90.3681 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'mirpur-commerce',
    name: 'Mirpur Commerce College',
    areaGroup: 'Mirpur',
    color: '#3B82F6',
    origin: 'Mirpur Commerce College',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Mirpur Commerce College', lat: 23.8027, lng: 90.3547 },
      { name: 'Mirpur-10', lat: 23.8069, lng: 90.3687 },
      { name: 'Kalshi', lat: 23.8219, lng: 90.3756 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.8027, lng: 90.3547 },
      { lat: 23.8069, lng: 90.3687 },
      { lat: 23.8219, lng: 90.3756 },
      { lat: 23.8540, lng: 90.3712 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'kalshi',
    name: 'Kalshi',
    areaGroup: 'Mirpur / ECB',
    color: '#0284C7',
    origin: 'Kalshi',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Kalshi', lat: 23.8219, lng: 90.3756 },
      { name: 'Mirpur DOHS', lat: 23.8380, lng: 90.3715 },
      { name: 'Diabari', lat: 23.8682, lng: 90.3681 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.8219, lng: 90.3756 },
      { lat: 23.8380, lng: 90.3715 },
      { lat: 23.8682, lng: 90.3681 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'shiya-moszid',
    name: 'Shiya Moszid',
    areaGroup: 'Mohammadpur / Beribadh',
    color: '#0F766E',
    origin: 'Shiya Moszid',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Shiya Moszid', lat: 23.7662, lng: 90.3589 },
      { name: 'Gabtoli', lat: 23.7837, lng: 90.3442 },
      { name: 'Beribadh', lat: 23.8160, lng: 90.3440 },
      { name: 'Ashulia', lat: 23.8760, lng: 90.3540 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.7662, lng: 90.3589 },
      { lat: 23.7837, lng: 90.3442 },
      { lat: 23.8160, lng: 90.3440 },
      { lat: 23.8510, lng: 90.3470 },
      { lat: 23.8760, lng: 90.3540 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'gulistan',
    name: 'Gulistan',
    areaGroup: 'Central / Airport Hwy',
    color: '#7C3AED',
    origin: 'Gulistan',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Gulistan', lat: 23.7252, lng: 90.4126 },
      { name: 'Moghbazar / Rampura', lat: 23.7618, lng: 90.4203 },
      { name: 'Kuril', lat: 23.8204, lng: 90.4196 },
      { name: 'Airport', lat: 23.8513, lng: 90.4084 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.7252, lng: 90.4126 },
      { lat: 23.7618, lng: 90.4203 },
      { lat: 23.7920, lng: 90.4230 },
      { lat: 23.8204, lng: 90.4196 },
      { lat: 23.8350, lng: 90.4150 },
      { lat: 23.8513, lng: 90.4084 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8860, lng: 90.3785 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'kamlapur-rampura',
    name: 'Kamlapur (Rampura Bridge)',
    areaGroup: 'Central / Airport Hwy',
    color: '#6D28D9',
    origin: 'Kamlapur (Rampura Bridge)',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Kamlapur', lat: 23.7330, lng: 90.4265 },
      { name: 'Rampura Bridge', lat: 23.7618, lng: 90.4203 },
      { name: 'Kuril', lat: 23.8204, lng: 90.4196 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.7330, lng: 90.4265 },
      { lat: 23.7618, lng: 90.4203 },
      { lat: 23.8204, lng: 90.4196 },
      { lat: 23.8513, lng: 90.4084 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'gazipura-27',
    name: 'Gazipura-27',
    areaGroup: 'Gazipur (North)',
    color: '#EA580C',
    origin: 'Gazipura-27',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Gazipura-27', lat: 23.9278, lng: 90.3895 },
      { name: 'Tongi', lat: 23.8998, lng: 90.4021 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.9278, lng: 90.3895 },
      { lat: 23.9130, lng: 90.3960 },
      { lat: 23.8998, lng: 90.4021 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8860, lng: 90.3785 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'shibbari-gazipur',
    name: 'Shibbari, Gazipur',
    areaGroup: 'Gazipur (North)',
    color: '#C2410C',
    origin: 'Shibbari, Gazipur',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Shibbari, Gazipur', lat: 23.9970, lng: 90.4220 },
      { name: 'Gazipur Chowrasta', lat: 23.9885, lng: 90.3812 },
      { name: 'Tongi', lat: 23.8998, lng: 90.4021 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.9970, lng: 90.4220 },
      { lat: 23.9885, lng: 90.3812 },
      { lat: 23.9472, lng: 90.3827 },
      { lat: 23.8998, lng: 90.4021 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'shafipur-gazipur',
    name: 'Shafipur, Gazipur',
    areaGroup: 'Gazipur (North-West)',
    color: '#D97706',
    origin: 'Shafipur, Gazipur',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Shafipur, Gazipur', lat: 24.0285, lng: 90.3120 },
      { name: 'Konabari', lat: 23.9975, lng: 90.3260 },
      { name: 'Gazipur Chowrasta', lat: 23.9885, lng: 90.3812 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 24.0285, lng: 90.3120 },
      { lat: 23.9975, lng: 90.3260 },
      { lat: 23.9885, lng: 90.3812 },
      { lat: 23.9278, lng: 90.3895 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'mawna-chowrasta',
    name: 'Mawna Chowrasta',
    areaGroup: 'Gazipur (Far North)',
    color: '#B45309',
    origin: 'Mawna Chowrasta',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Mawna Chowrasta', lat: 24.0920, lng: 90.3920 },
      { name: 'Gazipur Chowrasta', lat: 23.9885, lng: 90.3812 },
      { name: 'Tongi', lat: 23.8998, lng: 90.4021 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 24.0920, lng: 90.3920 },
      { lat: 23.9885, lng: 90.3812 },
      { lat: 23.9278, lng: 90.3895 },
      { lat: 23.8998, lng: 90.4021 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'pubail-station',
    name: 'Pubail Station',
    areaGroup: 'Gazipur (East)',
    color: '#9A3412',
    origin: 'Pubail Station',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Pubail Station', lat: 23.9495, lng: 90.4480 },
      { name: 'Tongi Station Road', lat: 23.8998, lng: 90.4021 },
      { name: 'Abdullahpur', lat: 23.8794, lng: 90.4005 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.9495, lng: 90.4480 },
      { lat: 23.9210, lng: 90.4220 },
      { lat: 23.8998, lng: 90.4021 },
      { lat: 23.8794, lng: 90.4005 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'zirani',
    name: 'Zirani',
    areaGroup: 'Nabinagar-Chandra Hwy (West)',
    color: '#B91C1C',
    origin: 'Zirani',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Zirani', lat: 23.9480, lng: 90.2490 },
      { name: 'Ashulia Highway', lat: 23.9100, lng: 90.3100 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.9480, lng: 90.2490 },
      { lat: 23.9100, lng: 90.3100 },
      { lat: 23.8960, lng: 90.3420 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'palli-biduth',
    name: 'Palli Biduth',
    areaGroup: 'Nabinagar-Chandra Hwy (West)',
    color: '#DC2626',
    origin: 'Palli Biduth',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Palli Biduth', lat: 23.9380, lng: 90.2680 },
      { name: 'Ashulia Bazar', lat: 23.8960, lng: 90.3420 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.9380, lng: 90.2680 },
      { lat: 23.9150, lng: 90.3080 },
      { lat: 23.8960, lng: 90.3420 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
  {
    id: 'islampur-dhamrai',
    name: 'Islampur (Dhamrai)',
    areaGroup: 'Dhamrai / West Hwy',
    color: '#991B1B',
    origin: 'Islampur (Dhamrai)',
    destination: 'BUFT Campus',
    stops: [
      { name: 'Islampur (Dhamrai)', lat: 23.9120, lng: 90.2215 },
      { name: 'Nabinagar / Ashulia Hwy', lat: 23.9100, lng: 90.2900 },
      { name: 'Ashulia Bazar', lat: 23.8960, lng: 90.3420 },
      { name: 'BUFT Campus', lat: 23.8846779, lng: 90.361286 },
    ],
    waypoints: [
      { lat: 23.9120, lng: 90.2215 },
      { lat: 23.9100, lng: 90.2900 },
      { lat: 23.8960, lng: 90.3420 },
      { lat: 23.8846779, lng: 90.361286 },
    ],
  },
];

export const BUS_ROUTES: BusRoute[] = RAW_ROUTES.map((r) => ({
  ...r,
  distanceKm: polylineLengthKm(r.waypoints),
}));

// Exact 26 verified BUFT vehicle records from https://sms.buft.ac.bd/index.php?ctg=tracking
// ZERO fake statuses or fake GPS coordinates — all default strictly to Unknown ("Unverified / Offline Sync")
export const REAL_BUFT_FLEET_SEED: Array<{
  id: string;
  label: string;
  vehicleName: string;
  originLabel: string;
  driverName: string;
  driverPhone: string;
  routeId: string;
}> = [
  // Azampur / Uttara (8 numbered buses + 2 Hire Vehicles)
  { id: 'bus-03', label: '03', vehicleName: 'Bus 03', originLabel: 'Azampur', driverName: 'Md. Obaidur', driverPhone: '01916-293091', routeId: 'azampur' },
  { id: 'bus-02', label: '02', vehicleName: 'Bus 02', originLabel: 'Azampur', driverName: 'Md. Minhaj', driverPhone: '01725874981', routeId: 'azampur' },
  { id: 'bus-04', label: '04', vehicleName: 'Bus 04', originLabel: 'Azampur', driverName: 'Md. Khairul', driverPhone: '01739-156668', routeId: 'azampur' },
  { id: 'bus-07', label: '07', vehicleName: 'Bus 07', originLabel: 'Azampur', driverName: 'Md.Mojnu', driverPhone: '0921155005', routeId: 'azampur' },
  { id: 'bus-08', label: '08', vehicleName: 'Bus 08', originLabel: 'Azampur', driverName: 'Md. Shahid', driverPhone: '01728632813', routeId: 'azampur' },
  { id: 'bus-10', label: '10', vehicleName: 'Bus 10', originLabel: 'Azampur', driverName: 'Md. Rayhan Kazi', driverPhone: '01735742300', routeId: 'azampur' },
  { id: 'bus-16', label: '16', vehicleName: 'Bus 16', originLabel: 'Azampur', driverName: 'Mr. Gautam', driverPhone: '01735195121', routeId: 'azampur' },
  { id: 'bus-17', label: '17', vehicleName: 'Bus 17', originLabel: 'Azampur', driverName: 'Md. Jahangir', driverPhone: '01409599679', routeId: 'azampur' },
  { id: 'hire-nahid', label: 'Hire', vehicleName: 'Hire Vehicle', originLabel: 'Azampur', driverName: 'Md. Nahid', driverPhone: '01607366053', routeId: 'azampur' },
  { id: 'hire-khalekh', label: 'Hire', vehicleName: 'Hire Vehicle', originLabel: 'Azampur', driverName: 'Md. Khalekh', driverPhone: '01710008537', routeId: 'azampur' },

  // Local Hostel Shuttle (Nishatnagar)
  { id: 'bus-06', label: '06', vehicleName: 'Bus 06', originLabel: 'BUFT, Girls Hostel', driverName: 'Md. Ali Akbar', driverPhone: '01724221389', routeId: 'girls-hostel' },

  // Gazipur North / East corridor
  { id: 'bus-14', label: '14', vehicleName: 'Bus 14', originLabel: 'Gazipura-27', driverName: 'Md. Moin Uddin', driverPhone: '01817687347', routeId: 'gazipura-27' },
  { id: 'bus-05', label: '05', vehicleName: 'Bus 05', originLabel: 'Pubail Station', driverName: 'Md. Abu Bakkar', driverPhone: '01710218470', routeId: 'pubail-station' },
  { id: 'bus-15', label: '15', vehicleName: 'Bus 15', originLabel: 'Shibbari, Gazipur', driverName: 'Md. Jakir Bepary', driverPhone: '01817056088', routeId: 'shibbari-gazipur' },
  { id: 'bus-26', label: '26', vehicleName: 'Bus 26', originLabel: 'Shafipur, Gazipur', driverName: 'Md. Tuhin', driverPhone: '01924-505948', routeId: 'shafipur-gazipur' },
  { id: 'hire-jamal', label: 'Hire', vehicleName: 'Hire Vehicle', originLabel: 'Mawna Chowrasta', driverName: 'Md. Jamal', driverPhone: '01782638375', routeId: 'mawna-chowrasta' },

  // Central Dhaka / Airport Hwy
  { id: 'bus-12', label: '12', vehicleName: 'Bus 12', originLabel: 'Gulistan', driverName: 'Md. Akter', driverPhone: '01937-071583', routeId: 'gulistan' },
  { id: 'hire-imran', label: 'Hire', vehicleName: 'Hire Vehicle', originLabel: 'Kamlapur (Rampura Bridge)', driverName: 'Md. Imran', driverPhone: '01617-873676', routeId: 'kamlapur-rampura' },

  // Mirpur / Kalshi / ECB
  { id: 'bus-25', label: '25', vehicleName: 'Bus 25', originLabel: 'Kalshi', driverName: 'Badol Miah', driverPhone: '01711019293', routeId: 'kalshi' },
  { id: 'bus-23', label: '23', vehicleName: 'Bus 23', originLabel: 'Mirpur Commerce College', driverName: 'Md. Sumon', driverPhone: '01647-177280', routeId: 'mirpur-commerce' },
  { id: 'bus-24', label: '24', vehicleName: 'Bus 24', originLabel: 'Mirpur-10', driverName: 'Md, Kalam', driverPhone: '01739-125987', routeId: 'mirpur-10' },
  { id: 'bus-11', label: '11', vehicleName: 'Bus 11', originLabel: 'Mirpur-14 (Via Metro)', driverName: 'Md. Ibrahim', driverPhone: '01689715599', routeId: 'mirpur-14' },

  // Mohammadpur / Beribadh
  { id: 'bus-09', label: '09', vehicleName: 'Bus 09', originLabel: 'Shiya Moszid', driverName: 'Md. Sobuj', driverPhone: '01965350220', routeId: 'shiya-moszid' },

  // West Hwy: Nabinagar-Chandra / Dhamrai / Ashulia
  { id: 'bus-13', label: '13', vehicleName: 'Bus 13', originLabel: 'Zirani', driverName: 'Md. Kawser Ali', driverPhone: '01912295770', routeId: 'zirani' },
  { id: 'bus-18', label: '18', vehicleName: 'Bus 18', originLabel: 'Palli Biduth', driverName: 'Md. Masum', driverPhone: '01773875647', routeId: 'palli-biduth' },
  { id: 'bus-01', label: '01', vehicleName: 'Bus 01', originLabel: 'Islampur (Dhamrai)', driverName: 'Md. Sattar', driverPhone: '01726629024', routeId: 'islampur-dhamrai' },
];

export function createInitialFleet(): BusVehicle[] {
  return REAL_BUFT_FLEET_SEED.map((spec) => {
    const route = BUS_ROUTES.find((r) => r.id === spec.routeId) || BUS_ROUTES[0];
    const originStop = route.stops[0] || { lat: BUFT_CAMPUS.lat, lng: BUFT_CAMPUS.lng };
    const bongo = BONGOIOT_FEED_BY_FLEET_ID[spec.id];
    const resolvedUrl = bongo?.url || BUFT_TRACKING_PORTAL_URL;

    return {
      id: spec.id,
      label: spec.label,
      vehicleName: spec.vehicleName,
      originLabel: spec.originLabel,
      trackingUrl: resolvedUrl,
      sourceUrl: resolvedUrl,
      bongoIotLinkId: bongo?.linkId,
      plateLabel: bongo?.plateHint,
      routeId: route.id,
      routeName: spec.originLabel,
      routeOriginLat: originStop.lat,
      routeOriginLng: originStop.lng,
      // Strict telemetry truthfulness: null until real tracking link / portal response arrives
      lat: null,
      lng: null,
      heading: null,
      speedKmh: null,
      status: 'Unknown',
      statusLabel: 'Pending Link Sync',
      direction: null,
      driverName: spec.driverName,
      driverPhone: spec.driverPhone,
      telemetrySource: 'none',
      telemetryTimestamp: null,
      lastUpdated: bongo ? 'Waiting for live feed' : 'Pending link sync',
      nextStop: null,
      distanceCampusKm: null,
      etaCampusMin: null,
    };
  });
}

// Sample demo routine entries (AI must NEVER invent routines for unlisted rolls)
export const STUDENT_ROUTINES: StudentRoutineRecord[] = [
  {
    roll: '105',
    studentName: 'Nusrat Jahan (Sample)',
    department: 'B.Sc. in Apparel Manufacture & Technology (AMT)',
    departmentBn: 'অ্যাপারেল ম্যানুফ্যাকচার অ্যান্ড টেকনোলজি (এএমটি)',
    batch: 'Batch 232',
    section: 'Section B',
    recommendedBus: 'Bus 07 (Azampur · Md.Mojnu · 0921155005)',
    classes: [
      { time: '08:30 – 10:00 AM', courseCode: 'AMT 3101', courseTitle: 'Apparel Production Engineering', room: 'Room 501', building: 'Academic Building B', teacher: 'Prof. Dr. Kamrul Ahsan', type: 'Lecture' },
      { time: '10:15 – 11:45 AM', courseCode: 'AMT 3104', courseTitle: 'Pattern Making & Grading', room: 'Studio 214', building: 'Textile Block', teacher: 'Sadia Afrin', type: 'Studio' },
    ],
  },
  {
    roll: '2401',
    studentName: 'Rafiqul Haque (Sample)',
    department: 'B.Sc. in Computer Science & Engineering (CSE)',
    departmentBn: 'কম্পিউটার সায়েন্স অ্যান্ড ইঞ্জিনিয়ারিং (সিএসই)',
    batch: 'Batch 241',
    section: 'Section B',
    recommendedBus: 'Bus 03 (Azampur · Md. Obaidur · 01916-293091)',
    classes: [
      { time: '08:30 – 10:00 AM', courseCode: 'CSE 1101', courseTitle: 'Structured Programming (C)', room: 'Room 401', building: 'Academic Building A', teacher: 'Asif Mahmud', type: 'Lecture' },
      { time: '10:15 – 11:45 AM', courseCode: 'PHY 1103', courseTitle: 'Physics for Engineers', room: 'Room 204', building: 'Academic Building A', teacher: 'Dr. Nazmul Huda', type: 'Lecture' },
    ],
  },
];

export const INITIAL_NOTICES: NoticeItem[] = [
  {
    id: 'notice-seed-1',
    title: 'Post unverified bus sighting reports here',
    content: 'পোর্টাল থেকে লাইভ জিপিএস না পাওয়া গেলে "Report Bus Sighting" বাটনে ক্লিক করে বাস কোথায় দেখেছেন (যেমন: Abdullahpur) তা সময়সহ শেয়ার করুন। সব ইউজার রিপোর্ট "User Report (Unverified)" হিসেবে দেখানো হবে।',
    category: 'Bus',
    author: 'BUFT Community',
    pinned: true,
    createdAt: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
  },
  {
    id: 'notice-seed-2',
    title: 'Official tracking portal reference',
    content: 'Verify live GPS directly on the university portal: https://sms.buft.ac.bd/index.php?ctg=tracking — Fleet tab contains verified route origins, driver names, and phone numbers.',
    category: 'Academic',
    author: 'System Note',
    createdAt: new Date(Date.now() - 1000 * 60 * 60).toISOString(),
    updatedAt: new Date(Date.now() - 1000 * 60 * 60).toISOString(),
  },
];

export function normalizeDigits(input: string): string {
  const bn = '০১২৩৪৫৬৭৮৯';
  return input.replace(/[০-৯]/g, (d) => String(bn.indexOf(d)));
}

export function toBanglaDigits(num: number | string): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/[0-9]/g, (d) => bn[Number(d)]);
}
