import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  clearBlackboardPhoto,
  getBlackboardPhoto,
  readBlackboardImageBuffer,
  saveBlackboardPhotoDataUrl,
  saveBlackboardPhotoUrl,
} from './lib/blackboardStore.ts';
import {
  claimInitialBoardPin,
  getBoardAdminStatus,
  getBoardRoutes,
  loginBoardAdmin,
  revokeBearerToken,
  updateBoardRouteEntry,
  verifyBearerToken,
} from './lib/boardStore.ts';
import { getAllBusLocations, getBusLocationById } from './lib/bongoProxy.ts';
import { getBuftTicker } from './lib/buftTickerProxy.ts';
import {
  createFeedback,
  createIssueReport,
  getRecentFeedback,
  getRecentReports,
  sendNotificationEmail,
} from './lib/communityStore.ts';
import { getVisitorCount, incrementVisitorCount } from './lib/visitorStore.ts';

const PUBLIC_WRITE_WINDOW_MS = 10 * 60 * 1000;
const publicWriteLimits = new Map<string, { count: number; resetAt: number }>();

function checkPublicWriteLimit(key: string, maxRequests: number): boolean {
  const now = Date.now();
  const entry = publicWriteLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    publicWriteLimits.set(key, { count: 1, resetAt: now + PUBLIC_WRITE_WINDOW_MS });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count++;
  return true;
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  return (
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '') ||
    req.socket.remoteAddress ||
    'unknown'
  );
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function handleBusLocations(
  req: express.Request,
  res: express.Response
) {
  const busId = typeof req.query.busId === 'string' ? req.query.busId.trim() : '';
  const forceRefresh = req.query.refresh === '1';

  res.setHeader(
    'Cache-Control',
    'public, max-age=0, s-maxage=12, stale-while-revalidate=15'
  );

  try {
    if (busId) {
      if (!/^\d{1,3}$/.test(busId)) {
        res.status(400).json({ error: 'Invalid bus ID' });
        return;
      }
      const bus = await getBusLocationById(busId, forceRefresh);
      if (!bus) {
        res.status(404).json({ error: 'Bus not found' });
        return;
      }
      res.json({ bus, fetchedAt: Date.now() });
      return;
    }

    const payload = await getAllBusLocations(forceRefresh);
    res.json(payload);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to fetch bus locations';
    res.status(502).json({ error: message, buses: [], fetchedAt: Date.now() });
  }
}

async function startServer() {
  const app = express();
  app.use('/api/blackboard', express.json({ limit: '5mb' }));
  app.use(express.json({ limit: '256kb' }));

  // Live Bongo IoT server-side proxy endpoints
  app.get('/api/bus-locations', handleBusLocations);
  app.get('/api/buses/live', handleBusLocations);

  // Shared visitor counter endpoints
  app.get('/api/visitors', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ count: getVisitorCount() });
  });
  app.post('/api/visitors', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ count: incrementVisitorCount() });
  });

  // Live BUFT announcement ticker proxy endpoint
  app.get('/api/buft-ticker', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    res.setHeader(
      'Cache-Control',
      forceRefresh
        ? 'no-store'
        : 'public, max-age=0, s-maxage=1200, stale-while-revalidate=600'
    );
    const payload = await getBuftTicker(forceRefresh);
    res.json(payload);
  });

  // Shared "Today's Board Route" endpoints (Google Sheets CSV/JSON + PIN-protected overrides)
  app.get('/api/board-routes', async (req, res) => {
    if (req.query.admin === 'status') {
      res.setHeader('Cache-Control', 'no-store');
      res.json(getBoardAdminStatus());
      return;
    }
    const forceRefresh = req.query.refresh === '1';
    res.setHeader(
      'Cache-Control',
      forceRefresh
        ? 'no-store'
        : 'public, max-age=0, s-maxage=45, stale-while-revalidate=60'
    );
    const payload = await getBoardRoutes(forceRefresh);
    res.json(payload);
  });

  app.post('/api/board-routes', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const action = typeof req.query.action === 'string' ? req.query.action : '';
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '') ||
      req.socket.remoteAddress ||
      'unknown';

    if (action === 'claim') {
      const result = claimInitialBoardPin(body.pin);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ token: result.token, expiresAt: result.expiresAt });
      return;
    }

    if (action === 'login') {
      const result = loginBoardAdmin(body.pin, clientIp);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ token: result.token, expiresAt: result.expiresAt });
      return;
    }

    if (action === 'logout') {
      revokeBearerToken(req.headers.authorization);
      res.json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Unknown action' });
  });

  app.put('/api/board-routes', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!checkPublicWriteLimit(`board:${getClientIp(req)}`, 60)) {
      res.status(429).json({ error: 'Too many board updates recently. Please wait a minute.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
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
    const board = await getBoardRoutes(false);
    res.json({ ...result, board });
  });

  // Daily Blackboard Photo endpoints (open upload/URL + public view, validated & rate-limited)
  app.get('/api/blackboard', (req, res) => {
    if (req.query.image === '1') {
      const img = readBlackboardImageBuffer();
      if (!img) {
        res.status(404).json({ error: 'No uploaded blackboard image found.' });
        return;
      }
      res.setHeader('Content-Type', img.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(img.buffer);
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(getBlackboardPhoto());
  });

  app.post('/api/blackboard', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!checkPublicWriteLimit(`blackboard:${getClientIp(req)}`, 20)) {
      res.status(429).json({ error: 'Too many uploads recently. Please wait a few minutes.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result =
      typeof body.dataUrl === 'string' && body.dataUrl.trim()
        ? saveBlackboardPhotoDataUrl(body.dataUrl, body.caption)
        : saveBlackboardPhotoUrl(body.imageUrl, body.caption);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result.payload);
  });

  app.delete('/api/blackboard', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!checkPublicWriteLimit(`blackboard:${getClientIp(req)}`, 20)) {
      res.status(429).json({ error: 'Too many requests recently. Please wait a few minutes.' });
      return;
    }
    res.json(clearBlackboardPhoto());
  });

  // Student Issue Reports & Feedback endpoints
  app.get('/api/community', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyBearerToken(req.headers.authorization)) {
      res.status(401).json({ error: 'Unauthorized. Unlock Board Editor to view submissions.' });
      return;
    }
    res.json({
      reports: getRecentReports(),
      feedback: getRecentFeedback(),
    });
  });

  app.post('/api/community', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const type = typeof req.query.type === 'string' ? req.query.type : '';
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const clientIp = getClientIp(req);

    if (type === 'report') {
      const result = createIssueReport(body, clientIp);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      const { report } = result;
      const busLabel = report.busId ? `Bus ${String(report.busId).padStart(2, '0')}` : 'General / All';
      const emailStatus = await sendNotificationEmail(
        `[BUFT Bus Report] ${busLabel} — ${report.issueType}`,
        [
          `Reference ID: ${report.id}`,
          `Bus: ${busLabel}`,
          `Issue Type: ${report.issueType}`,
          `Description: ${report.description}`,
          `Contact / Student ID: ${report.contact || 'Not provided'}`,
          `Submitted: ${new Date(report.createdAt).toISOString()}`,
        ].join('\n')
      );
      res.json({ ...result, ...emailStatus });
      return;
    }

    if (type === 'feedback') {
      const result = createFeedback(body, clientIp);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      const { feedback } = result;
      const emailStatus = await sendNotificationEmail(
        `[BUFT Bus Feedback] ${feedback.category} (${feedback.rating}/5)`,
        [
          `Reference ID: ${feedback.id}`,
          `Rating: ${feedback.rating}/5`,
          `Category: ${feedback.category}`,
          `Message: ${feedback.message}`,
          `Submitted: ${new Date(feedback.createdAt).toISOString()}`,
        ].join('\n')
      );
      res.json({ ...result, ...emailStatus });
      return;
    }

    res.status(400).json({ error: 'Invalid submission type.' });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Campus Bus Live Tracker server listening on http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
