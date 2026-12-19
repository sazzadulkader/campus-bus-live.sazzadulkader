export interface BuftTickerItem {
  id: string;
  text: string;
  source: 'announcement' | 'news' | 'fallback';
  url?: string;
  date?: string;
}

export interface BuftTickerPayload {
  items: BuftTickerItem[];
  status: 'live' | 'cached' | 'offline';
  fetchedAt: number;
  sourceUrl: string;
  cacheTtlMinutes: number;
}

const DEFAULT_BUFT_SOURCE_URL = 'https://buft.edu.bd/page/login';
const ALLOWED_BUFT_HOSTS = new Set(['buft.edu.bd', 'www.buft.edu.bd']);
const CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const FETCH_TIMEOUT_MS = 6500;
const MIN_ANNOUNCEMENTS_BEFORE_NEWS = 4;

const FALLBACK_ITEMS: BuftTickerItem[] = [
  {
    id: 'fallback-1',
    text: 'Tap any bus card to mark Active or Inactive and keep Active buses sorted at the top.',
    source: 'fallback',
  },
  {
    id: 'fallback-2',
    text: 'Tap See on any bus card to open its direct Bongo IoT live map view.',
    source: 'fallback',
  },
  {
    id: 'fallback-3',
    text: 'Use the Locate button inside each bus card to compare your GPS position with the bus route.',
    source: 'fallback',
  },
  {
    id: 'fallback-4',
    text: 'Recently checked buses stay pinned in your Recently Seen bar on this device.',
    source: 'fallback',
  },
];

let cachedPayload: BuftTickerPayload | null = null;
let inflightFetch: Promise<BuftTickerPayload> | null = null;

function resolveSourceUrl(): string {
  const configured = (process.env.BUFT_SOURCE_URL || '').trim();
  const candidate = configured || DEFAULT_BUFT_SOURCE_URL;
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol === 'https:' &&
      ALLOWED_BUFT_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return parsed.toString();
    }
  } catch {
    // Fall back to default URL
  }
  return DEFAULT_BUFT_SOURCE_URL;
}

function isSafeHttpUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl, 'https://buft.edu.bd');
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed URLs
  }
  return undefined;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    });
}

function stripTagsAndNormalize(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForDedup(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function extractAnnouncementItems(html: string): BuftTickerItem[] {
  const results: BuftTickerItem[] = [];

  // Target the primary .announcement-bar marquee block (skip aria-hidden duplicate)
  const barMatch = html.match(
    /<div[^>]*class=["'][^"']*announcement-bar[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>/i
  );

  let rawBlock = '';
  let linkUrl: string | undefined;

  if (barMatch) {
    const firstContent = barMatch[1].match(
      /<div[^>]*class=["'][^"']*marquee-content[^"']*["'](?![^>]*aria-hidden=["']true["'])[^>]*>([\s\S]*?)<\/div>/i
    );
    rawBlock = firstContent ? firstContent[1] : barMatch[1];
  } else {
    // Generic fallback: look for any <marquee> or top span containing "||"
    const marqueeMatch = html.match(/<marquee[^>]*>([\s\S]*?)<\/marquee>/i);
    if (marqueeMatch) {
      rawBlock = marqueeMatch[1];
    } else {
      const bodyStart = html.indexOf('<body');
      const bodyHtml = bodyStart >= 0 ? html.slice(bodyStart) : html;
      const pipeSpan = bodyHtml.match(/<a[^>]*>[^<]*\|\|[^<]*<\/a>/i);
      if (pipeSpan) {
        rawBlock = pipeSpan[0];
      }
    }
  }

  if (!rawBlock) {
    return results;
  }

  const hrefMatch = rawBlock.match(/<a[^>]*href=["']([^"']+)["']/i);
  if (hrefMatch) {
    linkUrl = isSafeHttpUrl(hrefMatch[1]);
  }

  const plainText = stripTagsAndNormalize(rawBlock);
  if (!plainText) {
    return results;
  }

  const segments = plainText
    .split(/\s*\|\|\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  segments.forEach((segment, idx) => {
    results.push({
      id: `announcement-${idx + 1}`,
      text: segment,
      source: 'announcement',
      url: linkUrl,
    });
  });

  return results;
}

function extractLatestNewsItems(html: string): BuftTickerItem[] {
  const results: BuftTickerItem[] = [];
  const articleRegex =
    /<article[^>]*class=["'][^"']*post-news[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;

  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = articleRegex.exec(html)) !== null && idx < 6) {
    const block = match[1];
    const headingMatch = block.match(
      /<h[4-6][^>]*>[\s\S]*?<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i
    );
    if (!headingMatch) {
      continue;
    }
    const url = isSafeHttpUrl(headingMatch[1]);
    const title = stripTagsAndNormalize(headingMatch[2]);
    const dateMatch = block.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const date = dateMatch ? dateMatch[1] : undefined;

    if (!title) {
      continue;
    }

    idx++;
    results.push({
      id: `news-${idx}`,
      text: date ? `${title} (${date})` : title,
      source: 'news',
      url,
      date,
    });
  }

  return results;
}

function deduplicateItems(items: BuftTickerItem[]): BuftTickerItem[] {
  const seen = new Set<string>();
  const deduped: BuftTickerItem[] = [];

  for (const item of items) {
    const key = normalizeForDedup(item.text);
    if (!key || seen.has(key)) {
      continue;
    }
    // Also guard against back-to-back identical entries
    const prevKey =
      deduped.length > 0
        ? normalizeForDedup(deduped[deduped.length - 1].text)
        : '';
    if (key === prevKey) {
      continue;
    }
    seen.add(key);
    deduped.push(item);
  }

  return deduped;
}

export function parseBuftNoticesHtml(html: string): BuftTickerItem[] {
  const announcements = extractAnnouncementItems(html);
  const combined: BuftTickerItem[] = [...announcements];

  if (announcements.length < MIN_ANNOUNCEMENTS_BEFORE_NEWS) {
    const newsItems = extractLatestNewsItems(html);
    combined.push(...newsItems);
  }

  return deduplicateItems(combined);
}

export async function getBuftTicker(
  forceRefresh = false
): Promise<BuftTickerPayload> {
  const sourceUrl = resolveSourceUrl();
  const now = Date.now();

  if (
    !forceRefresh &&
    cachedPayload &&
    cachedPayload.status !== 'offline' &&
    now - cachedPayload.fetchedAt < CACHE_TTL_MS
  ) {
    return {
      ...cachedPayload,
      status: 'cached',
    };
  }

  if (inflightFetch && !forceRefresh) {
    return inflightFetch;
  }

  const fetchPromise = (async (): Promise<BuftTickerPayload> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(sourceUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; BUFTBusTracker/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!res.ok) {
        throw new Error(`Upstream HTTP ${res.status}`);
      }
      const html = await res.text();
      const parsedItems = parseBuftNoticesHtml(html);

      if (parsedItems.length === 0) {
        throw new Error('No announcement or news items found');
      }

      const livePayload: BuftTickerPayload = {
        items: parsedItems,
        status: 'live',
        fetchedAt: Date.now(),
        sourceUrl,
        cacheTtlMinutes: Math.round(CACHE_TTL_MS / 60000),
      };
      cachedPayload = livePayload;
      return livePayload;
    } catch {
      if (cachedPayload && cachedPayload.items.length > 0) {
        return {
          ...cachedPayload,
          status: 'cached',
        };
      }
      return {
        items: FALLBACK_ITEMS,
        status: 'offline',
        fetchedAt: Date.now(),
        sourceUrl,
        cacheTtlMinutes: Math.round(CACHE_TTL_MS / 60000),
      };
    } finally {
      clearTimeout(timeoutId);
      inflightFetch = null;
    }
  })();

  inflightFetch = fetchPromise;
  return fetchPromise;
}
