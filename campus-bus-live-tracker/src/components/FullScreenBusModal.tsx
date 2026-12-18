import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Gauge,
  MapPin,
  Maximize,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  APP_CONFIG,
  getBusDisplayMeta,
  type BusConfig,
} from '../config/busConfig';

interface FullScreenBusModalProps {
  bus: BusConfig | null;
  onClose: () => void;
}

type FullScreenFocus = 'fit' | 'driver' | 'map' | 'native';

export function FullScreenBusModal({ bus, onClose }: FullScreenBusModalProps) {
  const [reloadTick, setReloadTick] = useState(0);
  const [embedState, setEmbedState] = useState<'loading' | 'loaded' | 'timed_out'>('loading');
  const [focusMode, setFocusMode] = useState<FullScreenFocus>('fit');
  const [zoomOffset, setZoomOffset] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 1024, height: 640 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const { virtualWidth, virtualHeight, sidebarWidthPx } = APP_CONFIG.quickviewViewport;

  useEffect(() => {
    if (!bus) {
      return;
    }
    setEmbedState('loading');
    setReloadTick(0);
    setZoomOffset(0);
    setFocusMode(window.innerWidth < 768 ? 'fit' : 'native');

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [bus, onClose]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !bus) {
      return;
    }
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [bus]);

  useEffect(() => {
    if (!bus || embedState !== 'loading') {
      return;
    }
    const timer = window.setTimeout(() => {
      setEmbedState((prev) => (prev === 'loading' ? 'timed_out' : prev));
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [bus, reloadTick, embedState]);

  const computeScale = useCallback(() => {
    if (focusMode === 'native') {
      return 1;
    }
    if (focusMode === 'driver') {
      return Math.min(1.3, viewportSize.width / (sidebarWidthPx + 40) + zoomOffset);
    }
    if (focusMode === 'map') {
      const mapWidth = Math.max(virtualWidth - sidebarWidthPx, 480);
      return Math.min(1.4, viewportSize.width / mapWidth + zoomOffset);
    }
    return Math.max(0.28, Math.min(1.25, viewportSize.width / virtualWidth + zoomOffset));
  }, [focusMode, viewportSize.width, virtualWidth, sidebarWidthPx, zoomOffset]);

  const scale = computeScale();

  const applyFocusScroll = useCallback(
    (targetMode: FullScreenFocus, currentScale: number) => {
      const el = containerRef.current;
      if (!el || targetMode === 'native') {
        return;
      }
      if (targetMode === 'driver') {
        el.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
      } else if (targetMode === 'map') {
        el.scrollTo({
          left: Math.round(sidebarWidthPx * currentScale),
          top: 0,
          behavior: 'smooth',
        });
      } else {
        el.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
      }
    },
    [sidebarWidthPx]
  );

  useEffect(() => {
    if (bus && embedState === 'loaded') {
      applyFocusScroll(focusMode, scale);
    }
  }, [bus, embedState, focusMode, scale, applyFocusScroll]);

  if (!bus) {
    return null;
  }

  const meta = getBusDisplayMeta(bus);
  const targetVirtualHeight = Math.max(
    virtualHeight,
    Math.round(viewportSize.height / Math.max(scale, 0.25))
  );
  const scaledW = Math.round(virtualWidth * scale);
  const scaledH = Math.round(targetVirtualHeight * scale);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${bus.name} full screen live view`}
      className="fixed inset-0 z-50 flex flex-col pt-safe bg-slate-50 dark:bg-slate-950"
    >
      {/* Top Focus Header */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back to All Buses</span>
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-7 h-7 rounded-lg text-white font-mono text-xs font-bold flex items-center justify-center shrink-0"
            style={{ backgroundColor: meta.routeColor }}
          >
            {meta.routeCode}
          </span>
          <div className="min-w-0 hidden sm:block">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {bus.name}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              Tracker ID {bus.trackerId}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEmbedState('loading');
              setReloadTick((n) => n + 1);
            }}
            aria-label={`Reload ${bus.name} feed`}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RotateCw
              className={`w-4 h-4 ${embedState === 'loading' ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">Reload</span>
          </button>

          <a
            href={bus.url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Open Live Map</span>
          </a>
        </div>
      </header>

      {/* Full-Screen Iframe Body or Short-Timeout Fallback */}
      <div
        ref={containerRef}
        className="relative flex-1 w-full bg-slate-100 dark:bg-slate-950 overflow-auto touch-pan-x touch-pan-y overscroll-contain"
      >
        {embedState === 'timed_out' ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center">
            <AlertCircle className="w-10 h-10 text-amber-600 dark:text-amber-400 mb-3" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Embedded View Unavailable
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-md">
              Bongo IoT may block iframe embedding in this browser. Open the tracker directly to see the live map, speed, and driver details.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <a
                href={bus.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open Live Map</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setEmbedState('loading');
                  setReloadTick((n) => n + 1);
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Retry Embed
              </button>
            </div>
          </div>
        ) : focusMode === 'native' ? (
          <iframe
            key={`fullscreen-${bus.id}-${reloadTick}`}
            src={bus.url}
            title={`${bus.name} full-screen live tracker`}
            allow="geolocation"
            referrerPolicy="no-referrer-when-downgrade"
            onLoad={() => setEmbedState('loaded')}
            className="w-full h-full border-0 block"
          />
        ) : (
          <div
            style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
            className="relative overflow-hidden"
          >
            <iframe
              key={`fullscreen-scaled-${bus.id}-${reloadTick}`}
              src={bus.url}
              title={`${bus.name} full-screen live tracker`}
              allow="geolocation"
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => setEmbedState('loaded')}
              style={{
                width: `${virtualWidth}px`,
                height: `${targetVirtualHeight}px`,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
              className="border-0 block"
            />
          </div>
        )}

        {embedState === 'loading' && (
          <div className="fixed inset-x-0 top-14 bottom-14 z-20 flex flex-col items-center justify-center gap-2 bg-slate-100/90 dark:bg-slate-950/90 pointer-events-none">
            <RotateCw className="w-6 h-6 text-sky-600 dark:text-sky-400 animate-spin" />
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Checking {bus.name} embed...
            </span>
          </div>
        )}
      </div>

      {/* Bottom Focus Bar */}
      <footer className="px-3 sm:px-5 py-2 pb-safe bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => {
              setZoomOffset(0);
              setFocusMode('fit');
            }}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
              focusMode === 'fit'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Maximize className="w-3.5 h-3.5" />
            <span>Fit View</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomOffset(0);
              setFocusMode('driver');
            }}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
              focusMode === 'driver'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>Driver & Speed</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomOffset(0);
              setFocusMode('map');
            }}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
              focusMode === 'map'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Live Map</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomOffset(0);
              setFocusMode('native');
            }}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              focusMode === 'native'
                ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            1:1
          </button>
        </div>

        {focusMode !== 'native' && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setZoomOffset((z) => Math.max(-0.25, z - 0.15))}
              aria-label="Zoom out"
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setZoomOffset((z) => Math.min(0.6, z + 0.15))}
              aria-label="Zoom in"
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}
