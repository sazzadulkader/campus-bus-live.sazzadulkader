import {
  ClipboardList,
  Edit3,
  RefreshCw,
} from 'lucide-react';
import {
  formatRelativeTime,
  type BoardRoutesPayload,
} from '../types/bus';

interface TodayBoardBannerProps {
  boardPayload: BoardRoutesPayload | null;
  postedCount: number;
  totalBuses: number;
  hasLocalOverrides: boolean;
  lastUpdatedAt: number | null;
  isRefreshing: boolean;
  nowTick: number;
  onRefresh: () => void;
  onOpenEditor: () => void;
}

export function TodayBoardBanner({
  boardPayload,
  postedCount,
  totalBuses,
  hasLocalOverrides,
  lastUpdatedAt,
  isRefreshing,
  nowTick,
  onRefresh,
  onOpenEditor,
}: TodayBoardBannerProps) {
  const isSheetError = boardPayload?.sheetStatus === 'error' && postedCount === 0;
  const isSynced =
    !hasLocalOverrides &&
    (boardPayload?.status === 'synced' || postedCount > 0);

  const badge = hasLocalOverrides
    ? {
        label: 'Local only',
        className:
          'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
        dotClass: 'bg-amber-500',
      }
    : isSheetError
    ? {
        label: 'Fallback',
        className:
          'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
        dotClass: 'bg-amber-500',
      }
    : isSynced
    ? {
        label: 'Board synced',
        className:
          'bg-emerald-50 dark:bg-emerald-950/50 text-[#16A34A] dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
        dotClass: 'bg-[#10B981]',
      }
    : {
        label: 'Board ready',
        className:
          'bg-[#F0F9FF] dark:bg-sky-950/50 text-[#0284C7] dark:text-sky-300 border-sky-200 dark:border-sky-800/70',
        dotClass: 'bg-[#0284C7]',
      };

  const sourceNote = hasLocalOverrides
    ? 'Includes device-only edits'
    : boardPayload?.sheetStatus === 'live'
    ? 'Google Sheet live'
    : boardPayload?.sheetStatus === 'cached'
    ? 'Google Sheet cached'
    : boardPayload?.sheetStatus === 'error'
    ? 'Sheet unreachable · using fallback'
    : postedCount > 0
    ? 'Shared campus board'
    : 'Static fallback';

  return (
    <section
      aria-label="Today's board route status"
      className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl px-3 py-2.5 sm:px-4 sm:py-3 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <ClipboardList className="w-4 h-4 text-[#0284C7] dark:text-sky-400 shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Today&apos;s Board Route
          </h2>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold leading-none whitespace-nowrap ${badge.className}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${badge.dotClass}`} />
            <span>{badge.label}</span>
          </span>
        </div>

        <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
          <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
            {postedCount}/{totalBuses} posted
          </span>
          <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span>
            {lastUpdatedAt
              ? `Board updated ${formatRelativeTime(lastUpdatedAt, nowTick)}`
              : 'No board update yet'}
          </span>
          <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span>{sourceNote}</span>
        </p>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-label="Refresh today's board routes"
          className="min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 active:scale-[0.98] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap disabled:opacity-60"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
          />
          <span>Refresh</span>
        </button>

        <button
          type="button"
          onClick={onOpenEditor}
          aria-label="Open Update Board editor"
          className="min-h-[38px] px-3 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap shadow-xs"
        >
          <Edit3 className="w-3.5 h-3.5 shrink-0" />
          <span>Update Board</span>
        </button>
      </div>
    </section>
  );
}
