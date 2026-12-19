import { getAllBusLocations, getBusLocationById } from '../lib/bongoProxy.ts';

interface ServerlessRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
  end: () => void;
}

/**
 * Vercel Serverless API Route: GET /api/bus-locations
 * Proxies Bongo IoT quickview pages & getVehicleStatus server-side for the
 * 25 allowlisted buses in BUS_LIST with short timeouts and 12s caching.
 */
export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(204).end();
    return;
  }

  if (req.method && req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  res.setHeader(
    'Cache-Control',
    'public, s-maxage=12, stale-while-revalidate=15'
  );

  try {
    const rawBusId = req.query?.busId;
    const busId = Array.isArray(rawBusId) ? rawBusId[0] : rawBusId;
    const rawRefresh = req.query?.refresh;
    const refreshVal = Array.isArray(rawRefresh) ? rawRefresh[0] : rawRefresh;
    const forceRefresh = refreshVal === '1';

    if (busId) {
      const bus = await getBusLocationById(String(busId), forceRefresh);
      if (!bus) {
        res.status(404).json({ error: 'Bus not found' });
        return;
      }
      res.status(200).json({ bus, fetchedAt: Date.now() });
      return;
    }

    const payload = await getAllBusLocations(forceRefresh);
    res.status(200).json(payload);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to fetch bus locations';
    res.status(502).json({ error: message, buses: [], fetchedAt: Date.now() });
  }
}
