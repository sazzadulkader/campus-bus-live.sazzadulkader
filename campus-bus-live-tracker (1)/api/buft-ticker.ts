import { getBuftTicker } from '../lib/buftTickerProxy.ts';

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
 * Vercel Serverless API Route: GET /api/buft-ticker
 * Fetches and parses BUFT announcements & Latest News server-side to avoid CORS.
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

  const rawRefresh = req.query?.refresh;
  const refreshVal = Array.isArray(rawRefresh) ? rawRefresh[0] : rawRefresh;
  const forceRefresh = refreshVal === '1';

  res.setHeader(
    'Cache-Control',
    forceRefresh
      ? 'no-store'
      : 'public, max-age=0, s-maxage=1200, stale-while-revalidate=600'
  );

  const payload = await getBuftTicker(forceRefresh);
  res.status(200).json(payload);
}
