export interface LiveBusTelemetry {
  id: string;
  name: string;
  routeCode: string;
  routeName: string;
  routeColor: string;
  trackingUrl: string;
  schedule: string;
  configuredActive: boolean;
  vehicleNo: string;
  imeiNo: string;
  status: string;
  since: string;
  speed: number;
  speedUnit: string;
  latitude: number | null;
  longitude: number | null;
  angle: number;
  location: string;
  lastUpdated: string;
  driverName: string;
  driverMobile: string;
  fetchedAt: number;
  error: string | null;
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceLabel(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m away`;
  }
  return `${km.toFixed(1)} km away`;
}
