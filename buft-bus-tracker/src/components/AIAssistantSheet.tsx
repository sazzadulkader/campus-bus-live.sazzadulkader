import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Lock, Send, Sparkles, X } from 'lucide-react';
import { toBanglaDigits } from '../data/campusData';
import type { ChatMessage } from '../types/app';

const DAILY_LIMIT = 10;

interface AIAssistantSheetProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  usedCount: number;
  sending: boolean;
  onSendMessage: (text: string) => void;
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
}

const STARTER_PROMPTS = [
  'Which BUFT bus is nearest to me?',
  'Bus 05 driver contact & route',
];

export const AIAssistantSheet: React.FC<AIAssistantSheetProps> = ({
  open,
  onClose,
  messages,
  usedCount,
  sending,
  onSendMessage,
  initialPrompt,
  onClearInitialPrompt,
}) => {
  const [input, setInput] = useState('');
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const remaining = Math.max(0, DAILY_LIMIT - usedCount);
  const limitReached = remaining <= 0;

  useEffect(() => {
    if (open) {
      setTimeout(() => listEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
    }
  }, [open, messages.length, sending]);

  useEffect(() => {
    if (open && initialPrompt && !limitReached && !sending) {
      onSendMessage(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [open, initialPrompt, limitReached, sending, onSendMessage, onClearInitialPrompt]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || limitReached || sending) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const progressPct = Math.min(100, Math.round((usedCount / DAILY_LIMIT) * 100));

  return (
    <div
      className="fixed inset-0 z-[900] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="BUFT AI Assistant"
    >
      <div className="w-full sm:max-w-lg h-[86vh] sm:h-[640px] max-h-[92vh] animate-sheet-up bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
        {/* Header with strict 10-message daily limit counter */}
        <div className="shrink-0 bg-[#00875A] text-white px-4 pt-3 pb-3">
          <div className="w-10 h-1 bg-white/35 rounded-full mx-auto mb-2 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-orange-200" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-bold leading-tight truncate">
                  Ask AI
                </h2>
                <p className="text-[11px] text-emerald-100 truncate">
                  Bus Contacts · Roll Routine · Bangla & English
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Close AI Assistant"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Explicit Daily Free Limit Counter */}
          <div className="mt-2.5 rounded-xl bg-black/18 px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold">
              <span className="font-mono-num">
                Daily Free Limit: {remaining}/{DAILY_LIMIT} messages remaining
              </span>
              <span className="font-bangla text-emerald-100 text-[11px] hidden sm:inline">
                (প্রতিদিন সর্বোচ্চ ১০টি মেসেজ)
              </span>
            </div>
            <div className="text-[10.5px] font-bangla text-emerald-100/95 sm:hidden mt-0.5">
              প্রতিদিন সর্বোচ্চ ১০টি মেসেজ পাঠানো যাবে ({toBanglaDigits(remaining)}/১০ বাকি)
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-white/20 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  remaining <= 2 ? 'bg-[#EA580C]' : 'bg-white'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Messages Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 py-3 space-y-3 bg-slate-50 dark:bg-slate-950/60">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words font-bangla ${
                  msg.role === 'user'
                    ? 'bg-[#00875A] text-white rounded-br-sm'
                    : msg.error
                    ? 'bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-800/60 rounded-bl-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 shadow-sm rounded-bl-sm'
                }`}
              >
                {msg.error && (
                  <div className="flex items-center gap-1.5 text-xs font-bold mb-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Notice
                  </div>
                )}
                {msg.text}
                <div
                  className={`mt-1 text-[10px] font-mono-num ${
                    msg.role === 'user' ? 'text-emerald-100 text-right' : 'text-slate-400'
                  }`}
                >
                  {msg.timestamp}
                </div>
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-3 shadow-sm flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#00875A] animate-bounce [animation-delay:-0.2s]" />
                <span className="w-2 h-2 rounded-full bg-[#00875A] animate-bounce [animation-delay:-0.1s]" />
                <span className="w-2 h-2 rounded-full bg-[#00875A] animate-bounce" />
              </div>
            </div>
          )}

          {/* Starter quick prompts when conversation is fresh */}
          {messages.length <= 1 && !limitReached && (
            <div className="pt-1 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Quick bus prompts:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => onSendMessage(prompt)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-600/25 dark:border-emerald-500/30 hover:border-[#00875A] text-xs font-medium text-slate-800 dark:text-slate-200 font-bangla text-left transition cursor-pointer disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={listEndRef} />
        </div>

        {/* Daily Limit Reached Notice */}
        {limitReached && (
          <div className="shrink-0 mx-3 mb-2 p-3 rounded-2xl bg-orange-50 dark:bg-orange-950/50 border border-orange-200 dark:border-orange-800/70 flex items-start gap-2.5 text-xs text-orange-900 dark:text-orange-100">
            <Lock className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Daily Free Limit Reached (10/10 messages used today)</p>
              <p className="font-bangla mt-0.5 text-orange-800 dark:text-orange-200">
                আপনি আজকের সর্বোচ্চ ১০টি ফ্রি মেসেজ ব্যবহার করেছেন। অনুগ্রহ করে আগামীকাল আবার চেষ্টা করুন।
              </p>
            </div>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 px-3 py-2.5 pb-safe bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            disabled={limitReached || sending}
            onChange={(e) => setInput(e.target.value)}
            maxLength={800}
            placeholder={
              limitReached
                ? 'Daily limit reached (10/10 used today)'
                : 'Type Roll (e.g. 105 / ২৪০১) or ask about buses...'
            }
            className="flex-1 min-h-[48px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00875A]/45 disabled:opacity-60 disabled:cursor-not-allowed font-bangla"
          />
          <button
            type="submit"
            disabled={limitReached || sending || !input.trim()}
            className="w-12 h-12 rounded-2xl bg-[#00875A] hover:bg-[#006B47] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white flex items-center justify-center shrink-0 active:scale-95 transition cursor-pointer disabled:cursor-not-allowed"
            aria-label="Send message"
          >
            <Send className="w-5 h-5" />
          </button>
        </form>
      </div>
    </div>
  );
};
