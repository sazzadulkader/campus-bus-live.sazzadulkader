import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { APP_CONFIG } from '../config/busConfig';

interface TickerItem {
  id: string;
  text: string;
  source: 'announcement' | 'news' | 'fallback';
  url?: string;
  date?: string;
}

type TickerStatus = 'live' | 'cached' | 'offline';

interface TickerCachePayload {
  items: TickerItem[];
  status: TickerStatus;
  fetchedAt: number;
}

const TICKER_STORAGE_KEY = `${APP_CONFIG.storageKeyPrefix}_buft_ticker_v1`;
const CLIENT_CACHE_TTL_MS = 20 * 60 * 1000;

const DEFAULT_FALLBACK_ITEMS: TickerItem[] = [
  {
    id: 'offline-1',
    text: 'Tap any bus card to mark Active or Inactive and keep Active buses sorted at the top.',
    source: 'fallback',
  },
  {
    id: 'offline-2',
    text: 'Tap See on any bus card to open its direct Bongo IoT live map view.',
    source: 'fallback',
  },
  {
    id: 'offline-3',
    text: 'Use the Locate button on each bus card to compare your GPS position with the bus.',
    source: 'fallback',
  },
  {
    id: 'offline-4',
    text: 'Recently checked buses appear in your Recently Seen bar on this device.',
    source: 'fallback',
  },
];

function isSafeHttpUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) {
    return undefined;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed links
  }
  return undefined;
}

function readCachedTicker(): TickerCachePayload | null {
  try {
    const raw = window.localStorage.getItem(TICKER_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<TickerCachePayload>;
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
      return null;
    }
    const validItems: TickerItem[] = parsed.items
      .filter(
        (item): item is TickerItem =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.text === 'string' &&
          item.text.trim().length > 0
      )
      .map((item) => ({
        id: item.id,
        text: item.text.trim(),
        source:
          item.source === 'announcement' || item.source === 'news'
            ? item.source
            : 'fallback',
        url: isSafeHttpUrl(item.url),
        date: typeof item.date === 'string' ? item.date : undefined,
      }));
    if (validItems.length === 0) {
      return null;
    }
    return {
      items: validItems,
      status: 'cached',
      fetchedAt:
        typeof parsed.fetchedAt === 'number' && Number.isFinite(parsed.fetchedAt)
          ? parsed.fetchedAt
          : 0,
    };
  } catch {
    return null;
  }
}

function writeCachedTicker(items: TickerItem[], fetchedAt: number): void {
  try {
    const payload: TickerCachePayload = {
      items,
      status: 'cached',
      fetchedAt,
    };
    window.localStorage.setItem(TICKER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or WebView errors
  }
}

export function BuftAnnouncementTicker() {
  const [items, setItems] = useState<TickerItem[]>(() => {
    const cached = readCachedTicker();
    return cached ? cached.items : DEFAULT_FALLBACK_ITEMS;
  });
  const [status, setStatus] = useState<TickerStatus>(() => {
    const cached = readCachedTicker();
    return cached ? 'cached' : 'offline';
  });
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadTicker = useCallback(async (forceRefresh = false) => {
    if (!forceRefresh) {
      const cached = readCachedTicker();
      if (
        cached &&
        cached.fetchedAt > 0 &&
        Date.now() - cached.fetchedAt < CLIENT_CACHE_TTL_MS &&
        cached.items.some((i) => i.source !== 'fallback')
      ) {
        setItems(cached.items);
        setStatus('cached');
        return;
      }
    }

    setIsRefreshing(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 9000);

    try {
      const endpoint = forceRefresh
        ? '/api/buft-ticker?refresh=1'
        : '/api/buft-ticker';
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Ticker HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        items?: TickerItem[];
        status?: TickerStatus;
        fetchedAt?: number;
      };

      const incoming = Array.isArray(data.items)
        ? data.items.filter(
            (item) => item && typeof item.text === 'string' && item.text.trim().length > 0
          )
        : [];

      if (incoming.length > 0) {
        const nextStatus: TickerStatus =
          data.status === 'live' || data.status === 'cached' || data.status === 'offline'
            ? data.status
            : 'live';
        setItems(incoming);
        setStatus(nextStatus);
        if (nextStatus !== 'offline') {
          writeCachedTicker(
            incoming,
            typeof data.fetchedAt === 'number' ? data.fetchedAt : Date.now()
          );
        }
        return;
      }

      throw new Error('Empty ticker response');
    } catch {
      const cached = readCachedTicker();
      if (cached && cached.items.length > 0) {
        setItems(cached.items);
        setStatus('cached');
      } else {
        setItems(DEFAULT_FALLBACK_ITEMS);
        setStatus('offline');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadTicker(false);
  }, [loadTicker]);

  // Scale scroll duration smoothly with total character count
  const durationSeconds = useMemo(() => {
    const totalChars = items.reduce((acc, item) => acc + item.text.length, 0);
    return Math.max(28, Math.min(95, Math.round(totalChars * 0.16)));
  }, [items]);

  const badgeConfig =
    status === 'live'
      ? {
          label: 'Live',
          className:
            'bg-emerald-500/20 text-emerald-100 border-emerald-400/40',
          dotClass: 'bg-emerald-400',
        }
      : status === 'cached'
      ? {
          label: 'Cached',
          className: 'bg-sky-400/20 text-sky-100 border-sky-300/40',
          dotClass: 'bg-sky-300',
        }
      : {
          label: 'Offline',
          className: 'bg-slate-400/20 text-slate-100 border-slate-300/35',
          dotClass: 'bg-amber-300',
        };

  const renderGroup = (prefix: string, ariaHidden = false) => (
    <div
      className="flex items-center gap-6 pr-6 shrink-0"
      aria-hidden={ariaHidden || undefined}
    >
      {items.map((item) => {
        const safeUrl = isSafeHttpUrl(item.url);
        const content = (
          <span className="inline-flex items-center gap-2 text-[11px] sm:text-xs font-medium text-white whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 shrink-0" />
            <span>{item.text}</span>
          </span>
        );

        return safeUrl ? (
          <a
            key={`${prefix}-${item.id}`}
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={ariaHidden ? -1 : undefined}
            className="hover:underline decoration-sky-200 underline-offset-2 focus:outline-none focus-visible:underline"
          >
            {content}
          </a>
        ) : (
          <span key={`${prefix}-${item.id}`}>{content}</span>
        );
      })}
    </div>
  );

  return (
    <aside
      aria-label="BUFT latest announcements and news ticker"
      className="buft-ticker-bar print:hidden sticky top-0 z-40 pt-safe bg-gradient-to-r from-[#0284C7] via-[#0369A1] to-[#2563EB] text-white border-b border-white/15 shadow-xs"
    >
      <div className="h-8 sm:h-9 px-2 sm:px-4 flex items-center gap-2 overflow-hidden">
        {/* Status Badge */}
        <span
          title={
            status === 'live'
              ? 'Live notices from buft.edu.bd'
              : status === 'cached'
              ? 'Showing cached notices'
              : 'Offline fallback tips'
          }
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold leading-none whitespace-nowrap shrink-0 ${badgeConfig.className}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${badgeConfig.dotClass}`} />
          <span>{badgeConfig.label}</span>
        </span>

        {/* Smooth Right-to-Left Infinite Track (Pauses on Hover) */}
        <div className="relative flex-1 min-w-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_2%,black_98%,transparent)]">
          <div
            className="buft-ticker-track"
            style={{ ['--ticker-duration' as string]: `${durationSeconds}s` }}
          >
            {renderGroup('a', false)}
            {renderGroup('b', true)}
          </div>
        </div>

        {/* Manual Refresh Button */}
        <button
          type="button"
          onClick={() => void loadTicker(true)}
          disabled={isRefreshing}
          aria-label="Refresh BUFT announcements"
          title="Refresh BUFT announcements"
          className="h-6 w-6 rounded-md bg-white/15 hover:bg-white/25 active:scale-95 text-white flex items-center justify-center shrink-0 transition-colors disabled:opacity-60"
        >
          <RefreshCw
            className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`}
          />
        </button>
      </div>
    </aside>
  );
}
