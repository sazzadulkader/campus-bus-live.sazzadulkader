/**
 * Public Dhaka / BUFT pickup point landmark reference table used for:
 * - Pickup Location Point selector & filtering
 * - Drawing route path polylines on the Combined Fleet Map
 * - Illustrative OpenStreetMap road corridor status overlay
 */

export interface PickupLandmark {
  id: string;
  label: string;
  aliases: string[];
  lat: number;
  lng: number;
}

export const PICKUP_LANDMARKS: PickupLandmark[] = [
  {
    id: 'campus',
    label: 'Campus (Nishatnagar)',
    aliases: ['campus', 'buft', 'nishatnagar', 'turag'],
    lat: 23.8842,
    lng: 90.3863,
  },
  {
    id: 'house-building',
    label: 'House Building',
    aliases: ['house building', 'housebuilding', 'sector 7', 'sector 9'],
    lat: 23.8736,
    lng: 90.4002,
  },
  {
    id: 'uttara',
    label: 'Uttara',
    aliases: ['uttara', 'sector 3', 'sector 4', 'rajlokkhi', 'jashimuddin'],
    lat: 23.8693,
    lng: 90.4001,
  },
  {
    id: 'azampur',
    label: 'Azampur',
    aliases: ['azampur', 'ajampur'],
    lat: 23.8648,
    lng: 90.4007,
  },
  {
    id: 'airport',
    label: 'Airport',
    aliases: ['airport', 'bimanbandar', 'hazrat shahjalal'],
    lat: 23.8513,
    lng: 90.4084,
  },
  {
    id: 'khilkhet',
    label: 'Khilkhet',
    aliases: ['khilkhet'],
    lat: 23.8299,
    lng: 90.4201,
  },
  {
    id: 'kuril',
    label: 'Kuril',
    aliases: ['kuril', 'kuril flyover', 'kuratoli', 'bishwa road'],
    lat: 23.8209,
    lng: 90.4211,
  },
  {
    id: 'banani',
    label: 'Banani',
    aliases: ['banani', 'kakoli', 'chairman bari'],
    lat: 23.7937,
    lng: 90.4066,
  },
  {
    id: 'badda',
    label: 'Badda',
    aliases: ['badda', 'notun bazar', 'madhya badda'],
    lat: 23.7805,
    lng: 90.4267,
  },
  {
    id: 'mirpur',
    label: 'Mirpur',
    aliases: ['mirpur', 'mirpur 10', 'mirpur 11', 'mirpur 12', 'ecb'],
    lat: 23.8069,
    lng: 90.3687,
  },
  {
    id: 'farmgate',
    label: 'Farmgate',
    aliases: ['farmgate', 'bijoy sarani', 'mohakhali'],
    lat: 23.7561,
    lng: 90.3872,
  },
  {
    id: 'motijheel',
    label: 'Motijheel',
    aliases: ['motijheel', 'gulistan', 'shahbag'],
    lat: 23.7330,
    lng: 90.4172,
  },
  {
    id: 'gazipur',
    label: 'Gazipur',
    aliases: ['gazipur', 'tongi', 'board bazar', 'chowrasta'],
    lat: 23.9035,
    lng: 90.3990,
  },
];

export type TrafficLevel = 'clear' | 'moderate' | 'heavy';

export interface TrafficCorridorSegment {
  id: string;
  label: string;
  level: TrafficLevel;
  coords: Array<[number, number]>;
}

/**
 * Major BUFT commuter corridor segments for visual OpenStreetMap overlay
 * (labeled clearly in UI as illustrative corridor indicators unless Google Maps live traffic is enabled).
 */
export const TRAFFIC_CORRIDOR_SEGMENTS: TrafficCorridorSegment[] = [
  {
    id: 'campus-housebuilding',
    label: 'Campus → House Building',
    level: 'clear',
    coords: [
      [23.8842, 90.3863],
      [23.8785, 90.3945],
      [23.8736, 90.4002],
    ],
  },
  {
    id: 'housebuilding-azampur',
    label: 'House Building → Azampur',
    level: 'moderate',
    coords: [
      [23.8736, 90.4002],
      [23.8693, 90.4001],
      [23.8648, 90.4007],
    ],
  },
  {
    id: 'azampur-airport-khilkhet',
    label: 'Azampur → Airport → Khilkhet',
    level: 'heavy',
    coords: [
      [23.8648, 90.4007],
      [23.8513, 90.4084],
      [23.8299, 90.4201],
    ],
  },
  {
    id: 'khilkhet-kuril',
    label: 'Khilkhet → Kuril',
    level: 'moderate',
    coords: [
      [23.8299, 90.4201],
      [23.8209, 90.4211],
    ],
  },
  {
    id: 'kuril-banani',
    label: 'Kuril → Banani',
    level: 'clear',
    coords: [
      [23.8209, 90.4211],
      [23.8065, 90.4135],
      [23.7937, 90.4066],
    ],
  },
  {
    id: 'kuril-badda',
    label: 'Kuril → Badda',
    level: 'moderate',
    coords: [
      [23.8209, 90.4211],
      [23.8010, 90.4235],
      [23.7805, 90.4267],
    ],
  },
  {
    id: 'banani-mirpur',
    label: 'Banani ↔ Mirpur 10',
    level: 'heavy',
    coords: [
      [23.7937, 90.4066],
      [23.8055, 90.3910],
      [23.8069, 90.3687],
    ],
  },
];

export function resolveRoutePolyline(
  routePath?: string,
  pickupPoints?: string[]
): Array<[number, number]> {
  const tokens: string[] = [];
  if (routePath) {
    tokens.push(...routePath.split(/[→>,;|/]+/).map((t) => t.trim().toLowerCase()));
  } else if (pickupPoints && pickupPoints.length > 0) {
    tokens.push(...pickupPoints.map((t) => t.trim().toLowerCase()));
  }

  const coords: Array<[number, number]> = [];
  const added = new Set<string>();

  for (const token of tokens) {
    if (!token) {
      continue;
    }
    const found = PICKUP_LANDMARKS.find(
      (lm) =>
        lm.label.toLowerCase() === token ||
        lm.id === token ||
        lm.aliases.some((alias) => token.includes(alias))
    );
    if (found && !added.has(found.id)) {
      added.add(found.id);
      coords.push([found.lat, found.lng]);
    }
  }

  return coords;
}
