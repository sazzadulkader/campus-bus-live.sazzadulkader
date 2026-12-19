import {
  clearBlackboardPhoto,
  getBlackboardPhoto,
  readBlackboardImageBuffer,
  saveBlackboardPhotoDataUrl,
  saveBlackboardPhotoUrl,
} from '../lib/blackboardStore.ts';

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
  send?: (body: unknown) => void;
  end: () => void;
}

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_WRITES = 20;
const writeLimits = new Map<string, { count: number; resetAt: number }>();

function checkWriteLimit(key: string): boolean {
  const now = Date.now();
  const entry = writeLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    writeLimits.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX_WRITES) {
    return false;
  }
  entry.count++;
  return true;
}

function getHeader(req: ServerlessRequest, name: string): string | undefined {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  return Array.isArray(raw) ? raw[0] : raw;
}

function getQueryParam(req: ServerlessRequest, name: string): string {
  const raw = req.query?.[name];
  return (Array.isArray(raw) ? raw[0] : raw) ?? '';
}

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
    res.status(204).end();
    return;
  }

  const method = (req.method || 'GET').toUpperCase();

  if (method === 'GET') {
    if (getQueryParam(req, 'image') === '1') {
      const img = readBlackboardImageBuffer();
      if (!img) {
        res.status(404).json({ error: 'No uploaded blackboard image found.' });
        return;
      }
      res.setHeader('Content-Type', img.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');
      const response = res.status(200);
      if (typeof response.send === 'function') {
        response.send(img.buffer);
      } else {
        response.json({ error: 'Binary response unsupported' });
      }
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(getBlackboardPhoto());
    return;
  }

  const clientIp =
    getHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

  if (method === 'POST') {
    res.setHeader('Cache-Control', 'no-store');
    if (!checkWriteLimit(clientIp)) {
      res.status(429).json({ error: 'Too many uploads recently. Please wait a few minutes.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result =
      typeof body.dataUrl === 'string' && body.dataUrl.trim()
        ? saveBlackboardPhotoDataUrl(body.dataUrl, body.caption)
        : saveBlackboardPhotoUrl(body.imageUrl, body.caption);

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(200).json(result.payload);
    return;
  }

  if (method === 'DELETE') {
    res.setHeader('Cache-Control', 'no-store');
    if (!checkWriteLimit(clientIp)) {
      res.status(429).json({ error: 'Too many requests recently. Please wait a few minutes.' });
      return;
    }
    res.status(200).json(clearBlackboardPhoto());
    return;
  }

  res.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
  res.status(405).json({ error: 'Method not allowed' });
}
