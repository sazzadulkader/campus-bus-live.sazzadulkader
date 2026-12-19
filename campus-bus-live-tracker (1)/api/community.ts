import { verifyBearerToken } from '../lib/boardStore.ts';
import {
  createFeedback,
  createIssueReport,
  getRecentFeedback,
  getRecentReports,
  sendNotificationEmail,
} from '../lib/communityStore.ts';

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

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    res.status(204).end();
    return;
  }

  const method = (req.method || 'GET').toUpperCase();
  const type = getQueryParam(req, 'type');

  if (method === 'GET') {
    if (!verifyBearerToken(getHeader(req, 'authorization'))) {
      res.status(401).json({ error: 'Unauthorized. Unlock Board Editor to view submissions.' });
      return;
    }
    res.status(200).json({
      reports: getRecentReports(),
      feedback: getRecentFeedback(),
    });
    return;
  }

  if (method === 'POST') {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const clientIp = getHeader(req, 'x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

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
      res.status(200).json({ ...result, ...emailStatus });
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
      res.status(200).json({ ...result, ...emailStatus });
      return;
    }

    res.status(400).json({ error: 'Invalid submission type.' });
    return;
  }

  res.setHeader('Allow', 'GET, POST, OPTIONS');
  res.status(405).json({ error: 'Method not allowed' });
}
