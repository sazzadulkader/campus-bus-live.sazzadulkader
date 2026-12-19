import {
  claimInitialBoardPin,
  getBoardAdminStatus,
  getBoardRoutes,
  loginBoardAdmin,
  revokeBearerToken,
  updateBoardRouteEntry,
} from '../lib/boardStore.ts';

const PUT_RATE_WINDOW_MS = 10 * 60 * 1000;
const PUT_RATE_MAX = 60;
const putLimits = new Map<string, { count: number; resetAt: number }>();

function checkPutLimit(key: string): boolean {
  const now = Date.now();
  const entry = putLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    putLimits.set(key, { count: 1, resetAt: now + PUT_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= PUT_RATE_MAX) {
    return false;
  }
  entry.count++;
  return true;
}

interface ServerlessRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  setHeader: (name: string, value: string) => void;
  json: (body: unknown) => void;
  end: () => void;
}

function getHeader(req: ServerlessRequest, name: string): string | undefined {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  return Array.isArray(raw) ? raw[0] : raw;
}

function getQueryParam(req: ServerlessRequest, name: string): string {
  const raw = req.query?.[name];
  return (Array.isArray(raw) ? raw[0] : raw) ?? '';
}

/**
 * Vercel Serverless API Route: /api/board-routes
 * - GET: Returns merged Google Sheet + admin board route overrides
 * - GET ?admin=status: Returns passcode configuration status (never leaks secret)
 * - POST ?action=claim|login|logout: Passcode setup/login/logout
 * - PUT: Updates or clears a bus destination (requires Bearer session token)
 */
export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, PUT, OPTIONS');
    res.status(204).end();
    return;
  }

  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET') {
    if (getQueryParam(req, 'admin') === 'status') {
      res.status(200).json(getBoardAdminStatus());
      return;
    }
    const forceRefresh = getQueryParam(req, 'refresh') === '1';
    if (!forceRefresh) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=0, s-maxage=45, stale-while-revalidate=60'
      );
    }
    const payload = await getBoardRoutes(forceRefresh);
    res.status(200).json(payload);
    return;
  }

  if (method === 'POST') {
    const action = getQueryParam(req, 'action');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const clientIp =
      getHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

    if (action === 'claim') {
      const result = claimInitialBoardPin(body.pin);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(200).json({ token: result.token, expiresAt: result.expiresAt });
      return;
    }

    if (action === 'login') {
      const result = loginBoardAdmin(body.pin, clientIp);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(200).json({ token: result.token, expiresAt: result.expiresAt });
      return;
    }

    if (action === 'logout') {
      revokeBearerToken(getHeader(req, 'authorization'));
      res.status(200).json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Unknown action' });
    return;
  }

  if (method === 'PUT') {
    const clientIp =
      getHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkPutLimit(clientIp)) {
      res.status(429).json({ error: 'Too many board updates recently. Please wait a minute.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = updateBoardRouteEntry({
      busId: body.busId,
      destination: body.destination,
      note: body.note,
      routePath: body.routePath,
      pickupPoints: body.pickupPoints,
      driverName: body.driverName,
      driverPhone: body.driverPhone,
      conductorName: body.conductorName,
      conductorPhone: body.conductorPhone,
      lat: body.lat,
      lng: body.lng,
      clear: body.clear,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const payload = await getBoardRoutes(false);
    res.status(200).json({ ...result, board: payload });
    return;
  }

  res.setHeader('Allow', 'GET, POST, PUT, OPTIONS');
  res.status(405).json({ error: 'Method not allowed' });
}
