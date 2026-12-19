import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface IssueReportRecord {
  id: string;
  busId: number | null;
  issueType: string;
  description: string;
  contact: string;
  createdAt: number;
}

export interface FeedbackRecord {
  id: string;
  rating: number;
  category: string;
  message: string;
  createdAt: number;
}

const DEFAULT_NOTIFICATION_EMAIL = 'sazzadul@duck.com';

export function getNotificationRecipient(): string {
  const configured = process.env.FEEDBACK_TO_EMAIL?.trim() || '';
  if (configured && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(configured)) {
    return configured;
  }
  return DEFAULT_NOTIFICATION_EMAIL;
}

export async function sendNotificationEmail(
  subject: string,
  textBody: string
): Promise<{ emailed: boolean }> {
  const recipient = getNotificationRecipient();
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  if (!apiKey) {
    return { emailed: false };
  }

  const fromEmail =
    process.env.RESEND_FROM_EMAIL?.trim() ||
    'Campus Bus Tracker <onboarding@resend.dev>';
  const safeSubject = subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 140);
  const safeText = textBody.replace(/\u0000/g, '').trim().slice(0, 2000);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipient],
        subject: safeSubject,
        text: safeText,
      }),
      signal: controller.signal,
    });
    return { emailed: res.ok };
  } catch {
    return { emailed: false };
  } finally {
    clearTimeout(timeoutId);
  }
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const REPORTS_FILE = path.resolve(DATA_DIR, 'reports.json');
const FEEDBACK_FILE = path.resolve(DATA_DIR, 'feedback.json');
const MAX_RECORDS = 200;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_SUBMISSIONS = 12;

const ALLOWED_ISSUE_TYPES = new Set([
  'Delayed',
  'Wrong route',
  'Tracker broken',
  'Wrong driver info',
  'Other',
]);

const ALLOWED_FEEDBACK_CATEGORIES = new Set([
  'Feature idea',
  'Bug',
  'Design',
  'General',
]);

let memoryReports: IssueReportRecord[] = [];
let reportsLoaded = false;

let memoryFeedback: FeedbackRecord[] = [];
let feedbackLoaded = false;

const submitLimits = new Map<string, { count: number; resetAt: number }>();

function isConfinedPath(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const rec = submitLimits.get(key);
  if (!rec || rec.resetAt <= now) {
    submitLimits.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (rec.count >= RATE_MAX_SUBMISSIONS) {
    return false;
  }
  rec.count++;
  return true;
}

function readJsonList<T>(filePath: string): T[] {
  if (!isConfinedPath(filePath, DATA_DIR)) {
    return [];
  }
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as T[];
      }
    }
  } catch {
    // Fallback cleanly
  }
  return [];
}

function writeJsonList<T>(filePath: string, items: T[]): 'file' | 'memory' {
  if (!isConfinedPath(filePath, DATA_DIR)) {
    return 'memory';
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = path.resolve(
      DATA_DIR,
      `${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
    );
    if (!isConfinedPath(tmpFile, DATA_DIR)) {
      return 'memory';
    }
    fs.writeFileSync(tmpFile, JSON.stringify(items, null, 2), 'utf8');
    fs.renameSync(tmpFile, filePath);
    return 'file';
  } catch {
    return 'memory';
  }
}

export function createIssueReport(
  input: {
    busId?: unknown;
    issueType?: unknown;
    description?: unknown;
    contact?: unknown;
  },
  clientKey: string
):
  | { ok: true; report: IssueReportRecord; storageMode: 'file' | 'memory' }
  | { ok: false; status: number; error: string } {
  if (!checkRateLimit(`report:${clientKey}`)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many reports submitted recently. Please try again in a few minutes.',
    };
  }

  const issueType = cleanText(input.issueType, 40);
  if (!ALLOWED_ISSUE_TYPES.has(issueType)) {
    return { ok: false, status: 400, error: 'Please select a valid issue type.' };
  }

  const description = cleanText(input.description, 400);
  if (description.length < 5) {
    return {
      ok: false,
      status: 400,
      error: 'Please enter a short description (at least 5 characters).',
    };
  }

  let busId: number | null = null;
  if (input.busId !== null && input.busId !== undefined && input.busId !== '') {
    const n = Number(input.busId);
    if (!Number.isInteger(n) || n < 1 || n > 25) {
      return { ok: false, status: 400, error: 'Invalid bus selection.' };
    }
    busId = n;
  }

  const contact = cleanText(input.contact, 80);

  if (!reportsLoaded) {
    memoryReports = readJsonList<IssueReportRecord>(REPORTS_FILE);
    reportsLoaded = true;
  }

  const record: IssueReportRecord = {
    id: crypto.randomBytes(4).toString('hex').toUpperCase(),
    busId,
    issueType,
    description,
    contact,
    createdAt: Date.now(),
  };

  memoryReports = [record, ...memoryReports].slice(0, MAX_RECORDS);
  const storageMode = writeJsonList(REPORTS_FILE, memoryReports);
  return { ok: true, report: record, storageMode };
}

export function createFeedback(
  input: {
    rating?: unknown;
    category?: unknown;
    message?: unknown;
  },
  clientKey: string
):
  | { ok: true; feedback: FeedbackRecord; storageMode: 'file' | 'memory' }
  | { ok: false; status: number; error: string } {
  if (!checkRateLimit(`feedback:${clientKey}`)) {
    return {
      ok: false,
      status: 429,
      error: 'Too many submissions recently. Please wait a few minutes.',
    };
  }

  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, status: 400, error: 'Please select a rating between 1 and 5.' };
  }

  const category = cleanText(input.category, 40) || 'General';
  if (!ALLOWED_FEEDBACK_CATEGORIES.has(category)) {
    return { ok: false, status: 400, error: 'Please select a valid category.' };
  }

  const message = cleanText(input.message, 500);
  if (message.length < 3) {
    return {
      ok: false,
      status: 400,
      error: 'Please share a quick suggestion or comment.',
    };
  }

  if (!feedbackLoaded) {
    memoryFeedback = readJsonList<FeedbackRecord>(FEEDBACK_FILE);
    feedbackLoaded = true;
  }

  const record: FeedbackRecord = {
    id: crypto.randomBytes(4).toString('hex').toUpperCase(),
    rating,
    category,
    message,
    createdAt: Date.now(),
  };

  memoryFeedback = [record, ...memoryFeedback].slice(0, MAX_RECORDS);
  const storageMode = writeJsonList(FEEDBACK_FILE, memoryFeedback);
  return { ok: true, feedback: record, storageMode };
}

export function getRecentReports(): IssueReportRecord[] {
  if (!reportsLoaded) {
    memoryReports = readJsonList<IssueReportRecord>(REPORTS_FILE);
    reportsLoaded = true;
  }
  return memoryReports.slice(0, 30);
}

export function getRecentFeedback(): FeedbackRecord[] {
  if (!feedbackLoaded) {
    memoryFeedback = readJsonList<FeedbackRecord>(FEEDBACK_FILE);
    feedbackLoaded = true;
  }
  return memoryFeedback.slice(0, 30);
}
