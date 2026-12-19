/**
 * ============================================================================
 * CAMPUS BUS LIVE TRACKER — CENTRAL CONFIGURATION
 * ============================================================================
 * Exact 25 Bongo IoT campus bus tracker entries (`BUS_LIST`) and app-wide
 * viewport / geolocation settings (`APP_CONFIG`).
 */

export type BusStatus = 'active' | 'inactive' | 'unknown';

export interface BusConfig {
  id: number;
  name: string;
  trackerId: string;
  url: string;
  initialStatus: BusStatus;
  defaultRoute?: string;
  routePath?: string;
  pickupPoints?: string[];
  driverName?: string;
  driverPhone?: string;
  conductorName?: string;
  conductorPhone?: string;
  lat?: number | null;
  lng?: number | null;
  lastSeenAt?: number;
}

export interface BusDisplayMeta {
  routeCode: string;
  routeColor: string;
  schedule: string;
}

export interface QuickviewViewportSettings {
  /** Virtual desktop width used to render desktop-layout Bongo IoT pages cleanly */
  virtualWidth: number;
  /** Virtual desktop height used inside card previews */
  virtualHeight: number;
  /** Approximate width (px) of Bongo IoT's left driver/speed sidebar to skip in card Map Focus */
  sidebarWidthPx: number;
  /** Approximate height (px) of Bongo IoT's top bar to tuck above the card crop */
  topOffsetPx: number;
}

export interface AppSettings {
  appTitle: string;
  officialBusWebsiteUrl: string;
  busesPerPage: number;
  staggerDelayMs: number;
  defaultMapCenter: [number, number];
  defaultMapZoom: number;
  geolocationOptions: PositionOptions;
  storageKeyPrefix: string;
  defaultTheme: 'light' | 'dark';
  quickviewViewport: QuickviewViewportSettings;
}

export const APP_CONFIG: AppSettings = {
  appTitle: 'BUFT Live Bus Tracker',
  officialBusWebsiteUrl: 'https://buft.edu.bd/',
  busesPerPage: 4,
  staggerDelayMs: 400,
  defaultMapCenter: [23.845, 90.405],
  defaultMapZoom: 12,
  geolocationOptions: {
    enableHighAccuracy: true,
    maximumAge: 5000,
    timeout: 15000,
  },
  storageKeyPrefix: 'campus_bus_tracker_v1',
  defaultTheme: 'light',
  quickviewViewport: {
    virtualWidth: 1080,
    virtualHeight: 720,
    sidebarWidthPx: 295,
    topOffsetPx: 44,
  },
};

export const BUS_LIST: BusConfig[] = [
  { id: 1, name: "Bus 01", trackerId: "415636", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM2JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 2, name: "Bus 02", trackerId: "415635", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM1JkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==", initialStatus: "unknown" },
  { id: 3, name: "Bus 03", trackerId: "415637", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM3JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 4, name: "Bus 04", trackerId: "415642", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQyJkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==", initialStatus: "unknown" },
  { id: 5, name: "Bus 05", trackerId: "415643", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQzJkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==", initialStatus: "unknown" },
  { id: 6, name: "Bus 06", trackerId: "415653", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUzJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 7, name: "Bus 07", trackerId: "415654", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU0JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 8, name: "Bus 08", trackerId: "415675", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1Njc1JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 9, name: "Bus 09", trackerId: "415677", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1Njc3JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 10, name: "Bus 10", trackerId: "415641", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQxJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 11, name: "Bus 11", trackerId: "415651", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUxJkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==", initialStatus: "unknown" },
  { id: 12, name: "Bus 12", trackerId: "415649", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQ5JkRlZmF1bHQmRU4mc2VydmVyUHVzaEZsYWc9dHJ1ZQ==", initialStatus: "unknown" },
  { id: 13, name: "Bus 13", trackerId: "415634", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM0JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 14, name: "Bus 14", trackerId: "415690", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjkwJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 15, name: "Bus 15", trackerId: "415681", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjgxJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 16, name: "Bus 16", trackerId: "415683", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjgzJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 17, name: "Bus 17", trackerId: "415656", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU2JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 18, name: "Bus 18", trackerId: "415657", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU3JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 19, name: "Bus 19", trackerId: "415648", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQ4JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 20, name: "Bus 20", trackerId: "415655", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU1JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 21, name: "Bus 21", trackerId: "415639", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjM5JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 22, name: "Bus 22", trackerId: "415658", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjU4JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 23, name: "Bus 23", trackerId: "415652", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUyJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 24, name: "Bus 24", trackerId: "415646", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjQ2JkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" },
  { id: 25, name: "Bus 25", trackerId: "415650", url: "https://app.bongoiot.com/jsp/quickview.jsp?param=NDE1NjUwJkJ1cyZFTiZzZXJ2ZXJQdXNoRmxhZz10cnVl", initialStatus: "unknown" }
];

const ROUTE_PALETTE = [
  '#0284c7',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#e11d48',
  '#0d9488',
  '#2563eb',
  '#ca8a04',
];

export function getBusDisplayMeta(bus: BusConfig): BusDisplayMeta {
  return {
    routeCode: String(bus.id).padStart(2, '0'),
    routeColor: ROUTE_PALETTE[(bus.id - 1) % ROUTE_PALETTE.length],
    schedule: 'Live Push',
  };
}
