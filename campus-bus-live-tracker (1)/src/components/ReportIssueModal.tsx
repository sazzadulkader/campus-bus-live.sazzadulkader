import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { BUS_LIST } from '../config/busConfig';

interface ReportIssueModalProps {
  isOpen: boolean;
  defaultBusId: number | null;
  onClose: () => void;
}

const ISSUE_TYPES = [
  'Delayed',
  'Wrong route',
  'Tracker broken',
  'Wrong driver info',
  'Other',
];

export function ReportIssueModal({
  isOpen,
  defaultBusId,
  onClose,
}: ReportIssueModalProps) {
  const [busId, setBusId] = useState<string>(defaultBusId ? String(defaultBusId) : '');
  const [issueType, setIssueType] = useState<string>('Delayed');
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptState, setReceiptState] = useState<{
    id: string;
    emailed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setBusId(defaultBusId ? String(defaultBusId) : '');
    setIssueType('Delayed');
    setDescription('');
    setContact('');
    setError(null);
    setReceiptState(null);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, defaultBusId, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (description.trim().length < 5) {
      setError('Please describe the issue briefly (at least 5 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/community?type=report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          busId: busId ? Number(busId) : null,
          issueType,
          description: description.trim(),
          contact: contact.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        report?: { id?: string };
        emailed?: boolean;
      };
      if (!res.ok) {
        setError(data.error || 'Could not submit issue report.');
        return;
      }
      setReceiptState({
        id: data.report?.id || 'RECEIVED',
        emailed: Boolean(data.emailed),
      });
    } catch {
      setError('Network error — please try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Report a bus issue"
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
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Report Issue
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4">
          {receiptState ? (
            <div className="py-6 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Report submitted!
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {receiptState.emailed
                  ? 'Your report has been delivered privately to the team.'
                  : 'Your report has been received and saved privately.'}
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Reference ID: <span className="font-mono font-semibold">{receiptState.id}</span>
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-3 min-h-[40px] px-5 rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-xs font-semibold transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor="report-bus" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Bus
                  </label>
                  <select
                    id="report-bus"
                    value={busId}
                    onChange={(e) => setBusId(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">General / All</option>
                    {BUS_LIST.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="report-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Issue Type
                  </label>
                  <select
                    id="report-type"
                    value={issueType}
                    onChange={(e) => setIssueType(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {ISSUE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="report-desc" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  What happened?
                </label>
                <textarea
                  id="report-desc"
                  rows={3}
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Bus 04 board says Kuril but heading toward Mirpur..."
                  className="w-full p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="report-contact" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Optional Contact / Student ID
                </label>
                <input
                  id="report-contact"
                  type="text"
                  maxLength={80}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Optional"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              {error && <p className="text-xs font-medium text-[#DC2626]">{error}</p>}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-[#0284C7] hover:bg-[#2563EB] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {busy ? 'Submitting...' : 'Submit Report'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
