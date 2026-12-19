import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, MessageSquareHeart, Star, X } from 'lucide-react';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CATEGORIES = ['Feature idea', 'Bug', 'Design', 'General'];

export function FeedbackModal({ isOpen, onClose }: FeedbackModalProps) {
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState('Feature idea');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedState, setSubmittedState] = useState<{
    id: string;
    emailed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setRating(5);
    setCategory('Feature idea');
    setMessage('');
    setError(null);
    setSubmittedState(null);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const cleanMessage = message.trim();
    if (cleanMessage.length < 3) {
      setError('Please write a short note or suggestion.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/community?type=feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          category,
          message: cleanMessage,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        feedback?: { id?: string };
        emailed?: boolean;
      };
      if (!res.ok) {
        setError(data.error || 'Could not submit feedback.');
        return;
      }
      setSubmittedState({
        id: data.feedback?.id || 'THANKS',
        emailed: Boolean(data.emailed),
      });
    } catch {
      setError('Network error — please try again shortly.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Give feedback"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquareHeart className="w-4 h-4 text-[#16A34A] dark:text-emerald-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Give Feedback
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4">
          {submittedState ? (
            <div className="py-6 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Thank you for your feedback!
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {submittedState.emailed
                  ? 'Your message has been delivered privately to the team.'
                  : 'Your message has been received and saved privately.'}
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Reference ID: <span className="font-mono font-semibold">{submittedState.id}</span>
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-3 min-h-[40px] px-5 rounded-xl bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Rate your experience
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} out of 5 stars`}
                      className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
                    >
                      <Star
                        className={`w-6 h-6 ${
                          star <= rating
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Category
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-2.5 py-1 rounded-full border text-xs font-semibold transition-colors ${
                        category === cat
                          ? 'bg-[#0284C7] border-[#0284C7] text-white'
                          : 'bg-[#F8FAFC] dark:bg-slate-800 border-[#E2E8F0] dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="feedback-msg" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Suggestion or comment
                </label>
                <textarea
                  id="feedback-msg"
                  rows={3}
                  maxLength={500}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Share a feature idea or let us know how to make tracking easier..."
                  className="w-full p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              {error && <p className="text-xs font-medium text-[#DC2626]">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-emerald-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {busy ? 'Sending...' : 'Send Feedback'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
