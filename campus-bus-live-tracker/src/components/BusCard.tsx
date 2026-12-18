import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Focus,
  Maximize2,
  Monitor,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  APP_CONFIG,
  getBusDisplayMeta,
  type BusConfig,
} from '../config/busConfig';

interface BusCardProps {
  bus: BusConfig;
  staggerIndex: number;
  globalRefreshTick: number;
  onExpand: (bus: BusConfig) => void;
}

const EMBED_TIMEOUT_MS = 3500;

export function BusCard({
  bus,
  staggerIndex,
  globalRefreshTick,
  onExpand,
}: BusCardProps) {
  const meta = getBusDisplayMeta(bus);

  // Optional "Try Embed" toggle — off by default to prevent hanging iframes
  const [tryEmbed, setTryEmbed] = useState(false);
  const [staggerReady, setStaggerReady] = useState(false);
  const [embedState, setEmbedState] = useState<'idle' | 'loading' | 'loaded' | 'timed_out'>('idle');
  const [localReloadTick, setLocalReloadTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [zoomMultiplier, setZoomMultiplier] = useState(1);
  const [containerSize, setContainerSize] = useState({ width: 280, height: 192 });

  const scrollViewportRef = useRef<HTMLDivElement | null>(null);

  const { virtualWidth, virtualHeight, sidebarWidthPx, topOffsetPx } =
    APP_CONFIG.quickviewViewport;

  const mapAreaWidth = Math.max(virtualWidth - sidebarWidthPx, 480);
  const baseScale = containerSize.width / mapAreaWidth;
  const effectiveScale = Math.max(0.18, Math.min(1.25, baseScale * zoomMultiplier));

  const scaledWidth = Math.round(virtualWidth * effectiveScale);
  const scaledHeight = Math.round(virtualHeight * effectiveScale);

  // Stagger iframe loading only when user explicitly enables "Try Embed"
  useEffect(() => {
    if (!tryEmbed) {
      setStaggerReady(false);
      setEmbedState('idle');
      return;
    }

    const delay = staggerIndex * APP_CONFIG.staggerDelayMs;
    if (delay === 0) {
      setStaggerReady(true);
      setEmbedState('loading');
      return;
    }

    setStaggerReady(false);
    setEmbedState('loading');
    const timer = window.setTimeout(() => {
      setStaggerReady(true);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [tryEmbed, staggerIndex, globalRefreshTick, localReloadTick]);

  // Short timeout fallback when embed is enabled so it never hangs indefinitely
  useEffect(() => {
    if (!tryEmbed || !staggerReady || embedState !== 'loading') {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setEmbedState((prev) => (prev === 'loading' ? 'timed_out' : prev));
    }, EMBED_TIMEOUT_MS);

    return () => window.clearTimeout(timeoutId);
  }, [tryEmbed, staggerReady, embedState]);

  // Measure embed container width for mobile viewport scaling
  useEffect(() => {
    if (!tryEmbed) {
      return;
    }
    const el = scrollViewportRef.current;
    if (!el) {
      return;
    }

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tryEmbed]);

  const focusMapPane = useCallback(
    (smooth = true) => {
      const el = scrollViewportRef.current;
      if (!el) {
        return;
      }
      const targetLeft = Math.max(0, Math.round(sidebarWidthPx * effectiveScale));
      const targetTop = Math.max(0, Math.round(topOffsetPx * effectiveScale));
      el.scrollTo({
        left: targetLeft,
        top: targetTop,
        behavior: smooth ? 'smooth' : 'auto',
      });
    },
    [effectiveScale, sidebarWidthPx, topOffsetPx]
  );

  useEffect(() => {
    if (tryEmbed && staggerReady && embedState === 'loaded') {
      focusMapPane(false);
    }
  }, [tryEmbed, staggerReady, embedState, effectiveScale, focusMapPane]);

  const handleCopyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(bus.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted WebViews without async clipboard permission
      const textArea = document.createElement('textarea');
      textArea.value = bus.url;
      textArea.style.position = 'fixed';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(textArea);
      }
    }
  }, [bus.url]);

  const handleToggleEmbed = () => {
    setTryEmbed((prev) => {
      const next = !prev;
      if (next) {
        setLocalReloadTick((t) => t + 1);
      }
      return next;
    });
  };

  const handleReloadEmbed = () => {
    setEmbedState('loading');
    setLocalReloadTick((t) => t + 1);
  };

  const combinedVersion = globalRefreshTick + localReloadTick;

  return (
    <article className="flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-colors">
      {/* Card Header: Route Marker + Bus Name + Tracker ID */}
      <div className="px-3 py-3 sm:px-4 border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-lg text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 shadow-xs"
              style={{ backgroundColor: meta.routeColor }}
              aria-label={`Bus ${meta.routeCode}`}
            >
              {meta.routeCode}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate leading-tight">
                {bus.name}
              </h3>
              <p className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                ID {bus.trackerId}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={tryEmbed}
            onClick={handleToggleEmbed}
            title="Toggle optional inline iframe embed"
            className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              tryEmbed
                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Monitor className="w-3 h-3 shrink-0" />
            <span>{tryEmbed ? 'Embed On' : 'Try Embed'}</span>
          </button>
        </div>
      </div>

      {/* Card Body: Clean Status Card (Default) OR Optional Embed Viewer */}
      {!tryEmbed ? (
        <div className="flex-1 flex flex-col justify-between p-3 sm:p-4 gap-3 bg-slate-50/50 dark:bg-slate-950/40">
          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Bongo IoT Live GPS Feed
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Opens the live map, vehicle speed, and driver panel directly in a new tab.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <a
              href={bus.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] w-full px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>Open Live Map</span>
            </a>

            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[44px] w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Link Copied
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col">
          <div className="relative w-full h-44 sm:h-52 bg-slate-100 dark:bg-slate-950 overflow-hidden">
            {embedState === 'timed_out' ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-amber-50/70 dark:bg-amber-950/20">
                <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-400 mb-1.5 shrink-0" />
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Embed Blocked or Slow
                </p>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-snug max-w-[220px]">
                  Bongo IoT may block iframe embedding in this browser.
                </p>
                <a
                  href={bus.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2.5 min-h-[40px] px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Open Live Map</span>
                </a>
              </div>
            ) : staggerReady ? (
              <>
                <div
                  ref={scrollViewportRef}
                  className="w-full h-full overflow-auto touch-pan-x touch-pan-y overscroll-contain scroll-smooth"
                >
                  <div
                    style={{
                      width: `${scaledWidth}px`,
                      height: `${scaledHeight}px`,
                    }}
                    className="relative overflow-hidden"
                  >
                    <iframe
                      key={`${bus.id}-${combinedVersion}`}
                      src={bus.url}
                      title={`${bus.name} (${bus.trackerId}) live tracker`}
                      allow="geolocation"
                      referrerPolicy="no-referrer-when-downgrade"
                      onLoad={() => {
                        setEmbedState('loaded');
                        focusMapPane(false);
                      }}
                      style={{
                        width: `${virtualWidth}px`,
                        height: `${virtualHeight}px`,
                        transform: `scale(${effectiveScale})`,
                        transformOrigin: 'top left',
                      }}
                      className="border-0 bg-slate-100 dark:bg-slate-950 block"
                    />
                  </div>
                </div>

                {/* Pan/Zoom & Map Focus Overlay Controls */}
                <div className="absolute right-2 bottom-2 z-10 flex items-center gap-1 p-0.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 shadow-sm backdrop-blur-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setZoomMultiplier((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))
                    }
                    aria-label={`Zoom out ${bus.name} map`}
                    className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setZoomMultiplier((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))))
                    }
                    aria-label={`Zoom in ${bus.name} map`}
                    className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoomMultiplier(1);
                      focusMapPane(true);
                    }}
                    aria-label={`Focus ${bus.name} map`}
                    className="w-7 h-7 rounded-md flex items-center justify-center text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors"
                  >
                    <Focus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {embedState === 'loading' && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-100/90 dark:bg-slate-900/90 backdrop-blur-[1px] pointer-events-none">
                    <RotateCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Checking embed...
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-100 dark:bg-slate-950">
                <RotateCw className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Starting embed...
                </span>
              </div>
            )}
          </div>

          {/* Embed Action Strip */}
          <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleReloadEmbed}
              className="min-h-[44px] px-2 flex items-center justify-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <RotateCw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span>Retry</span>
            </button>

            <button
              type="button"
              onClick={() => onExpand(bus)}
              className="min-h-[44px] px-2 flex items-center justify-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" />
              <span>Full Screen</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
