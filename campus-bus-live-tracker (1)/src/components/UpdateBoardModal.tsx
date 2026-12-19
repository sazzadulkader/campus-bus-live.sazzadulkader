import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Cloud,
  MapPin,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { BUS_LIST } from '../config/busConfig';
import {
  formatRelativeTime,
  type BoardRoutesPayload,
  type BusBoardEntry,
} from '../types/bus';

interface UpdateBoardModalProps {
  isOpen: boolean;
  onClose: () => void;
  boardMap: Record<number, BusBoardEntry>;
  boardPayload: BoardRoutesPayload | null;
  nowTick: number;
  onBoardSynced: (payload: BoardRoutesPayload) => void;
  onSaveLocalOverride: (entry: { busId: number; destination: string; note?: string }) => void;
  onClearLocalOverride: (busId: number) => void;
}

const QUICK_STOP_CHIPS = [
  'Uttara',
  'Azampur',
  'House Building',
  'Kuril',
  'Mirpur 10',
  'Badda',
  'Farmgate',
  'Motijheel',
  'Gazipur',
  'Campus',
];

export function UpdateBoardModal({
  isOpen,
  onClose,
  boardMap,
  boardPayload,
  nowTick,
  onBoardSynced,
  onSaveLocalOverride,
  onClearLocalOverride,
}: UpdateBoardModalProps) {
  const [selectedBusId, setSelectedBusId] = useState<number>(1);
  const [destinationInput, setDestinationInput] = useState('');
  const [routePathInput, setRoutePathInput] = useState('');
  const [pickupPointsInput, setPickupPointsInput] = useState('');
  const [driverNameInput, setDriverNameInput] = useState('');
  const [driverPhoneInput, setDriverPhoneInput] = useState('');
  const [conductorNameInput, setConductorNameInput] = useState('');
  const [conductorPhoneInput, setConductorPhoneInput] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setSaveError(null);
    setSaveSuccess(null);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const existing = boardMap[selectedBusId];
    if (existing && existing.source !== 'default') {
      setDestinationInput(existing.destination);
      setRoutePathInput(existing.routePath ?? '');
      setPickupPointsInput(existing.pickupPoints?.join(', ') ?? '');
      setDriverNameInput(existing.driverName ?? '');
      setDriverPhoneInput(existing.driverPhone ?? '');
      setConductorNameInput(existing.conductorName ?? '');
      setConductorPhoneInput(existing.conductorPhone ?? '');
      setLatInput(existing.lat !== null && existing.lat !== undefined ? String(existing.lat) : '');
      setLngInput(existing.lng !== null && existing.lng !== undefined ? String(existing.lng) : '');
      setNoteInput(existing.note ?? '');
    } else {
      setDestinationInput('');
      setRoutePathInput('');
      setPickupPointsInput('');
      setDriverNameInput('');
      setDriverPhoneInput('');
      setConductorNameInput('');
      setConductorPhoneInput('');
      setLatInput('');
      setLngInput('');
      setNoteInput('');
    }
    setSaveError(null);
    setSaveSuccess(null);
  }, [selectedBusId, isOpen]);

  const activeEntries = useMemo(() => {
    return Object.values(boardMap)
      .filter((entry) => entry.destination.trim().length > 0 && entry.source !== 'default')
      .sort((a, b) => a.busId - b.busId);
  }, [boardMap]);

  const dynamicChips = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const entry of activeEntries) {
      const trimmed = entry.destination.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        list.push(trimmed);
      }
    }
    for (const chip of QUICK_STOP_CHIPS) {
      const key = chip.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(chip);
      }
    }
    return list.slice(0, 12);
  }, [activeEntries]);

  if (!isOpen) {
    return null;
  }

  const handleSaveRoute = async (event: FormEvent) => {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    const destination = destinationInput.trim();
    const note = noteInput.trim();
    const routePath = routePathInput.trim();
    const pickupPoints = pickupPointsInput.trim();
    const driverName = driverNameInput.trim();
    const driverPhone = driverPhoneInput.trim();
    const conductorName = conductorNameInput.trim();
    const conductorPhone = conductorPhoneInput.trim();
    const lat = latInput.trim();
    const lng = lngInput.trim();

    if (
      !destination &&
      !routePath &&
      !pickupPoints &&
      !driverName &&
      !driverPhone &&
      !conductorName &&
      !conductorPhone &&
      (!lat || !lng)
    ) {
      setSaveError('Please enter a destination, route path, or staff info.');
      return;
    }

    setSaveBusy(true);
    try {
      const res = await fetch('/api/board-routes', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          busId: selectedBusId,
          destination,
          note,
          routePath,
          pickupPoints,
          driverName,
          driverPhone,
          conductorName,
          conductorPhone,
          lat: lat ? Number(lat) : null,
          lng: lng ? Number(lng) : null,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        storageMode?: 'file' | 'memory';
        board?: BoardRoutesPayload;
      };
      if (!res.ok) {
        setSaveError(data.error || 'Could not save route update.');
        return;
      }
      if (data.board) {
        onBoardSynced(data.board);
      }
      onClearLocalOverride(selectedBusId);
      const padded = String(selectedBusId).padStart(2, '0');
      setSaveSuccess(
        data.storageMode === 'memory'
          ? `Bus ${padded} updated for everyone (server memory).`
          : `Bus ${padded} saved and visible to everyone.`
      );
    } catch {
      onSaveLocalOverride({
        busId: selectedBusId,
        destination: destination || routePath,
        ...(note ? { note } : {}),
      });
      setSaveSuccess(
        `Offline — saved Bus ${String(selectedBusId).padStart(2, '0')} locally on this device.`
      );
    } finally {
      setSaveBusy(false);
    }
  };

  const handleClearBus = async (busId: number) => {
    setSaveError(null);
    setSaveSuccess(null);
    setSaveBusy(true);
    try {
      const res = await fetch('/api/board-routes', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ busId, clear: true }),
      });
      const data = (await res.json()) as {
        error?: string;
        board?: BoardRoutesPayload;
      };
      if (!res.ok) {
        setSaveError(data.error || 'Could not clear route.');
        return;
      }
      if (data.board) {
        onBoardSynced(data.board);
      }
      onClearLocalOverride(busId);
      if (busId === selectedBusId) {
        setDestinationInput('');
        setRoutePathInput('');
        setPickupPointsInput('');
        setDriverNameInput('');
        setDriverPhoneInput('');
        setConductorNameInput('');
        setConductorPhoneInput('');
        setLatInput('');
        setLngInput('');
        setNoteInput('');
      }
      setSaveSuccess(`Cleared Bus ${String(busId).padStart(2, '0')} board route.`);
    } catch {
      onClearLocalOverride(busId);
      setSaveSuccess(`Cleared local copy for Bus ${String(busId).padStart(2, '0')}.`);
    } finally {
      setSaveBusy(false);
    }
  };

  const effectiveStorageMode = boardPayload?.storageMode ?? 'file';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Update Today's Board Route"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#F0F9FF] dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800/70 text-[#0284C7] dark:text-sky-400 flex items-center justify-center shrink-0">
              <Pencil className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Update Today&apos;s Board
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Open editor · changes show for everyone
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close board editor"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Sync Mode Banner */}
          <div
            className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
              effectiveStorageMode === 'memory'
                ? 'border-sky-200 dark:border-sky-800/70 bg-[#F0F9FF] dark:bg-sky-950/40 text-sky-900 dark:text-sky-200'
                : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <Cloud className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="leading-snug">
              {effectiveStorageMode === 'memory' ? (
                <>
                  <strong>Shared server memory:</strong> Live for all visitors now; may reset after a cold restart. Connect{' '}
                  <code className="font-mono text-[11px]">BOARD_SHEET_URL</code> for permanent Google Sheet sync.
                </>
              ) : (
                <>
                  <strong>Shared for everyone:</strong> Saved updates appear immediately for all students.
                </>
              )}
            </p>
          </div>

          {/* Quick Edit Form */}
          <form onSubmit={handleSaveRoute} className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="board-bus-select"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Select Bus
              </label>
              <select
                id="board-bus-select"
                value={selectedBusId}
                onChange={(e) => setSelectedBusId(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/35 focus:border-[#0284C7]"
              >
                {BUS_LIST.map((bus) => {
                  const entry = boardMap[bus.id];
                  const suffix =
                    entry && entry.destination && entry.source !== 'default'
                      ? ` — ${entry.destination}`
                      : '';
                  return (
                    <option key={bus.id} value={bus.id}>
                      {bus.name}
                      {suffix}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="board-destination-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Today&apos;s Destination (from blackboard)
              </label>
              <input
                id="board-destination-input"
                type="text"
                maxLength={80}
                value={destinationInput}
                onChange={(e) => setDestinationInput(e.target.value)}
                placeholder="e.g. Uttara → Airport → Kuril"
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/35 focus:border-[#0284C7]"
              />

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {dynamicChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDestinationInput(chip)}
                    className="px-2 py-1 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-sky-950/40 text-[11px] font-medium text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="board-note-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Optional Note (time or bus type)
              </label>
              <input
                id="board-note-input"
                type="text"
                maxLength={120}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="e.g. Departs 4:15 PM · Hired bus"
                className="w-full min-h-[40px] px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0284C7]/35 focus:border-[#0284C7]"
              />
            </div>

            <details className="rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/40 p-2.5 space-y-2.5">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200 select-none">
                Route path, pickup stops, staff &amp; GPS (optional)
              </summary>
              <div className="pt-2 space-y-2">
                <input
                  type="text"
                  maxLength={220}
                  value={routePathInput}
                  onChange={(e) => setRoutePathInput(e.target.value)}
                  placeholder="Road path (e.g. Azampur → Airport → Khilkhet → Kuril → Campus)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  maxLength={220}
                  value={pickupPointsInput}
                  onChange={(e) => setPickupPointsInput(e.target.value)}
                  placeholder="Pickup points (comma-separated: Azampur, Khilkhet, Kuril)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    maxLength={60}
                    value={driverNameInput}
                    onChange={(e) => setDriverNameInput(e.target.value)}
                    placeholder="Driver name"
                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="tel"
                    maxLength={24}
                    value={driverPhoneInput}
                    onChange={(e) => setDriverPhoneInput(e.target.value)}
                    placeholder="Driver phone"
                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    maxLength={60}
                    value={conductorNameInput}
                    onChange={(e) => setConductorNameInput(e.target.value)}
                    placeholder="Conductor name"
                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="tel"
                    maxLength={24}
                    value={conductorPhoneInput}
                    onChange={(e) => setConductorPhoneInput(e.target.value)}
                    placeholder="Conductor phone"
                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="number"
                    step="any"
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                    placeholder="Latitude (e.g. 23.8513)"
                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="number"
                    step="any"
                    value={lngInput}
                    onChange={(e) => setLngInput(e.target.value)}
                    placeholder="Longitude (e.g. 90.4084)"
                    className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </details>

            {saveError && (
              <p className="text-xs font-medium text-[#DC2626] dark:text-red-400">
                {saveError}
              </p>
            )}
            {saveSuccess && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16A34A] dark:text-emerald-400">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{saveSuccess}</span>
              </p>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="submit"
                disabled={saveBusy}
                className="col-span-2 min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-emerald-700 active:scale-[0.98] text-white text-sm font-semibold transition-all disabled:opacity-60"
              >
                {saveBusy ? 'Saving...' : 'Save Route'}
              </button>
              <button
                type="button"
                disabled={saveBusy}
                onClick={() => void handleClearBus(selectedBusId)}
                className="min-h-[44px] rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/30 text-slate-700 dark:text-slate-200 hover:text-[#DC2626] text-xs font-semibold transition-colors disabled:opacity-60"
              >
                Clear
              </button>
            </div>
          </form>

          {/* Current Posted Board Routes List */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Posted Board Routes ({activeEntries.length})
              </h3>
              {boardPayload?.sheetConfigured && (
                <span className="text-[10px] font-semibold text-[#0284C7] dark:text-sky-400">
                  Google Sheet connected
                </span>
              )}
            </div>

            {activeEntries.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                No board destinations posted yet. Pick a bus above and tap Save Route.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                {activeEntries.map((entry) => (
                  <div
                    key={entry.busId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 px-2.5 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedBusId(entry.busId)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 font-mono">
                          Bus {String(entry.busId).padStart(2, '0')}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-sky-400 truncate">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">{entry.destination}</span>
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {entry.note ? `${entry.note} · ` : ''}
                        {formatRelativeTime(entry.updatedAt, nowTick)} ·{' '}
                        {entry.source === 'sheet'
                          ? 'Sheet'
                          : entry.source === 'local'
                          ? 'Local only'
                          : 'Shared'}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleClearBus(entry.busId)}
                      aria-label={`Clear Bus ${entry.busId} board route`}
                      className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
