import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  Edit3,
  ImagePlus,
  Mail,
  MapPin,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { BusVehicle, NoticeCategory, NoticeItem } from '../types/app';

interface NoticeBoardViewProps {
  notices: NoticeItem[];
  buses: BusVehicle[];
  lastSyncedAt: string;
  preselectedReportBus?: BusVehicle | null;
  onClearPreselectedBus?: () => void;
  onAddNotice: (payload: {
    title: string;
    content: string;
    category: NoticeCategory;
    author: string;
    authorEmail: string;
    authorIdNumber: string;
    imageDataUrl?: string;
    pinned?: boolean;
    isUserReport?: boolean;
    busId?: string;
    busLabel?: string;
    reportLocation?: string;
  }) => Promise<void>;
  onUpdateNotice: (
    id: string,
    payload: {
      title: string;
      content: string;
      category: NoticeCategory;
      author: string;
      authorEmail: string;
      authorIdNumber: string;
      imageDataUrl?: string;
      removeImage?: boolean;
      pinned?: boolean;
    }
  ) => Promise<void>;
  onDeleteNotice: (id: string) => Promise<void>;
}

const CATEGORIES: NoticeCategory[] = ['Sighting', 'Bus', 'Academic', 'Exam', 'Urgent'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STUDENT_ID_RE = /^\d{3}-\d{3}-\d{3}$/;
const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_COMPRESSED_CHARS = 440_000;

function formatStudentId(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 9);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Only PNG, JPG, WebP, or GIF images are supported.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Please choose an image smaller than 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });

    const maxWidth = 960;
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is not supported in this browser.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let quality = 0.78;
    let out = canvas.toDataURL('image/jpeg', quality);
    while (out.length > MAX_COMPRESSED_CHARS && quality > 0.4) {
      quality -= 0.12;
      out = canvas.toDataURL('image/jpeg', quality);
    }
    if (out.length > MAX_COMPRESSED_CHARS) {
      const smallCanvas = document.createElement('canvas');
      smallCanvas.width = Math.max(1, Math.round(targetW * 0.65));
      smallCanvas.height = Math.max(1, Math.round(targetH * 0.65));
      const sctx = smallCanvas.getContext('2d');
      if (sctx) {
        sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
        out = smallCanvas.toDataURL('image/jpeg', 0.68);
      }
    }
    if (out.length > MAX_COMPRESSED_CHARS || !SAFE_IMAGE_DATA_URL_RE.test(out)) {
      throw new Error('Compressed image is still too large. Please pick a smaller photo.');
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function formatRelative(iso: string): string {
  const diffMin = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export const NoticeBoardView: React.FC<NoticeBoardViewProps> = ({
  notices,
  buses,
  lastSyncedAt,
  preselectedReportBus,
  onClearPreselectedBus,
  onAddNotice,
  onUpdateNotice,
  onDeleteNotice,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [reportMode, setReportMode] = useState(false);
  const [editingItem, setEditingItem] = useState<NoticeItem | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<NoticeCategory>('Bus');
  const [author, setAuthor] = useState('');
  const [authorEmail, setAuthorEmail] = useState('');
  const [authorIdNumber, setAuthorIdNumber] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [existingImageUrl, setExistingImageUrl] = useState<string>('');
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [selectedBusId, setSelectedBusId] = useState('');
  const [reportLocation, setReportLocation] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetCommonMediaAndAuth = () => {
    setAuthorEmail('');
    setAuthorIdNumber('');
    setImageDataUrl('');
    setExistingImageUrl('');
    setRemoveExistingImage(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  useEffect(() => {
    if (preselectedReportBus) {
      setEditingItem(null);
      setReportMode(true);
      setCategory('Sighting');
      setSelectedBusId(preselectedReportBus.id);
      setReportLocation('');
      setTitle('');
      setContent('');
      setAuthor('');
      resetCommonMediaAndAuth();
      setPinned(false);
      setFormError('');
      setEditorOpen(true);
      onClearPreselectedBus?.();
    }
  }, [preselectedReportBus, onClearPreselectedBus]);

  const openCreate = () => {
    setEditingItem(null);
    setReportMode(false);
    setTitle('');
    setContent('');
    setCategory('Bus');
    setAuthor('');
    resetCommonMediaAndAuth();
    setPinned(false);
    setSelectedBusId('');
    setReportLocation('');
    setFormError('');
    setEditorOpen(true);
  };

  const openEdit = (item: NoticeItem) => {
    setEditingItem(item);
    setReportMode(Boolean(item.isUserReport));
    setTitle(item.title);
    setContent(item.content);
    setCategory(item.category);
    setAuthor(item.author);
    setAuthorEmail('');
    setAuthorIdNumber(item.authorIdNumber || '');
    setImageDataUrl('');
    setExistingImageUrl(
      item.imageDataUrl && SAFE_IMAGE_DATA_URL_RE.test(item.imageDataUrl) ? item.imageDataUrl : ''
    );
    setRemoveExistingImage(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setPinned(Boolean(item.pinned));
    setSelectedBusId(item.busId || '');
    setReportLocation(item.reportLocation || '');
    setFormError('');
    setEditorOpen(true);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setFormError('');
    try {
      const compressed = await compressImageToDataUrl(file);
      setImageDataUrl(compressed);
      setRemoveExistingImage(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to process image.');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanEmail = authorEmail.trim().toLowerCase();
    const cleanId = formatStudentId(authorIdNumber);

    if (!EMAIL_RE.test(cleanEmail)) {
      setFormError('Please enter a valid email address (e.g. name@buft.edu.bd).');
      return;
    }
    if (!STUDENT_ID_RE.test(cleanId)) {
      setFormError('Please enter a valid ID Number in 000-000-000 format.');
      return;
    }

    setSaving(true);
    try {
      if (!editingItem && reportMode) {
        const picked = buses.find((b) => b.id === selectedBusId);
        const loc = reportLocation.trim();
        if (!picked || loc.length < 2) {
          setFormError('Select a vehicle and enter where it was seen (e.g., Abdullahpur).');
          setSaving(false);
          return;
        }
        const computedTitle = `${picked.vehicleName} (${picked.originLabel}) — Seen at ${loc}`;
        const computedContent =
          content.trim() ||
          `Student crowd sighting reported at ${loc}. This is an unverified user report, not official portal GPS.`;
        await onAddNotice({
          title: computedTitle,
          content: computedContent,
          category: 'Sighting',
          author: author.trim() || 'BUFT Student',
          authorEmail: cleanEmail,
          authorIdNumber: cleanId,
          imageDataUrl: imageDataUrl || undefined,
          pinned: false,
          isUserReport: true,
          busId: picked.id,
          busLabel: `${picked.vehicleName} — ${picked.originLabel}`,
          reportLocation: loc,
        });
        setEditorOpen(false);
        return;
      }

      if (title.trim().length < 3 || content.trim().length < 3) {
        setFormError('Please enter both a short title and message (min 3 characters).');
        setSaving(false);
        return;
      }

      if (editingItem) {
        await onUpdateNotice(editingItem.id, {
          title: title.trim(),
          content: content.trim(),
          category,
          author: author.trim() || 'BUFT Student',
          authorEmail: cleanEmail,
          authorIdNumber: cleanId,
          imageDataUrl: imageDataUrl || undefined,
          removeImage: removeExistingImage && !imageDataUrl,
          pinned,
        });
      } else {
        await onAddNotice({
          title: title.trim(),
          content: content.trim(),
          category,
          author: author.trim() || 'BUFT Student',
          authorEmail: cleanEmail,
          authorIdNumber: cleanId,
          imageDataUrl: imageDataUrl || undefined,
          pinned,
          isUserReport: category === 'Sighting',
        });
      }
      setEditorOpen(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save update.');
    } finally {
      setSaving(false);
    }
  };

  const sortedNotices = [...notices].sort(
    (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  );

  const activePreviewUrl = imageDataUrl || (!removeExistingImage ? existingImageUrl : '');

  return (
    <div className="h-full overflow-y-auto custom-scrollbar pb-28 lg:pb-8">
      <div className="max-w-4xl mx-auto px-4 py-4 space-y-4">
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              Black Board
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>Valid Email &amp; ID (000-000-000) required to post or edit</span>
              <span aria-hidden="true">·</span>
              <Clock className="w-3 h-3" />
              <span className="font-mono-num">Refreshed {lastSyncedAt}</span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openCreate}
              className="flex-1 sm:flex-none min-h-[46px] px-4 rounded-2xl bg-[#00875A] hover:bg-[#006B47] text-white text-xs sm:text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
            >
              <Edit3 className="w-4 h-4" />
              Post Notice
            </button>
          </div>
        </div>

        {/* Notice Cards */}
        {sortedNotices.length === 0 ? (
          <div className="py-14 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No updates on the Black Board yet.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-3 min-h-[44px] px-4 rounded-xl bg-[#00875A] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Post First Notice
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {sortedNotices.map((item) => {
              const isReport = Boolean(item.isUserReport || item.category === 'Sighting');
              const catColor =
                item.category === 'Urgent'
                  ? 'text-red-600 dark:text-red-400'
                  : item.category === 'Sighting' || item.category === 'Bus'
                  ? 'text-[#EA580C] dark:text-orange-400'
                  : item.category === 'Exam'
                  ? 'text-purple-600 dark:text-purple-400'
                  : 'text-[#00875A] dark:text-emerald-400';
              const safeImg =
                item.imageDataUrl && SAFE_IMAGE_DATA_URL_RE.test(item.imageDataUrl)
                  ? item.imageDataUrl
                  : null;

              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-bold ${catColor}`}>{item.category}</span>
                        {isReport && (
                          <span className="font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 rounded-md text-[11px]">
                            User Report (Unverified)
                          </span>
                        )}
                        {item.pinned && (
                          <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 font-medium">
                            <Pin className="w-3 h-3" /> Pinned
                          </span>
                        )}
                        <span className="font-mono-num">{formatRelative(item.updatedAt)}</span>
                      </div>
                      <h2 className="mt-1 text-[15px] font-bold text-slate-900 dark:text-white leading-snug">
                        {item.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-[#00875A] flex items-center justify-center cursor-pointer"
                        aria-label={`Edit notice: ${item.title}`}
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteNotice(item.id)}
                        className="w-9 h-9 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer"
                        aria-label={`Delete notice: ${item.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {item.reportLocation && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <MapPin className="w-3.5 h-3.5 text-[#EA580C]" />
                      <span>Location reported: {item.reportLocation}</span>
                    </div>
                  )}

                  <p className="text-[13.5px] text-slate-700 dark:text-slate-300 leading-relaxed font-bangla whitespace-pre-wrap">
                    {item.content}
                  </p>

                  {safeImg && (
                    <button
                      type="button"
                      onClick={() => setLightboxImage({ src: safeImg, title: item.title })}
                      className="block w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-left cursor-pointer group"
                    >
                      <img
                        src={safeImg}
                        alt={`Attachment for ${item.title}`}
                        className="w-full max-h-64 object-cover group-hover:scale-[1.01] transition-transform"
                        loading="lazy"
                      />
                      <div className="px-2.5 py-1 text-[10.5px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
                        <span>Temporary photo (auto-clears after 24h)</span>
                        <span className="text-[#00875A] dark:text-emerald-400 font-semibold">Tap to view</span>
                      </div>
                    </button>
                  )}

                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                      <span className="truncate">Posted by {item.author}</span>
                      {item.authorIdNumber && (
                        <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                          · ID: {item.authorIdNumber}
                        </span>
                      )}
                      {item.authorEmailMasked && (
                        <span className="inline-flex items-center gap-1 font-mono-num text-[11px]">
                          · <Mail className="w-3 h-3" /> {item.authorEmailMasked}
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num shrink-0">
                      {new Date(item.updatedAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Editor / Sighting Report Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-[850] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={reportMode && !editingItem ? 'Report bus sighting' : 'Post on Black Board'}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-lg animate-sheet-up bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3.5 max-h-[92vh] overflow-y-auto"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingItem
                    ? 'Edit Black Board Update'
                    : reportMode
                    ? 'Report Bus Sighting (Unverified)'
                    : 'Post on Black Board'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bangla">
                  আপডেট বা পোস্ট করতে আপনার সঠিক ইমেইল ও আইডি নম্বর (000-000-000) দিন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                aria-label="Close editor"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-medium">
                {formError}
              </div>
            )}

            {/* Required Poster Verification: Valid Email + ID Number (000-000-000) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-200">
                  Valid Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={authorEmail}
                  onChange={(e) => setAuthorEmail(e.target.value)}
                  maxLength={120}
                  placeholder="student@buft.edu.bd"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-200">
                  ID Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  value={authorIdNumber}
                  onChange={(e) => setAuthorIdNumber(formatStudentId(e.target.value))}
                  maxLength={11}
                  placeholder="000-000-000"
                  pattern="\d{3}-\d{3}-\d{3}"
                  title="Enter your 9-digit ID in 000-000-000 format"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40"
                />
              </div>
            </div>

            {!editingItem && reportMode ? (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Which Bus? / কোন বাস?
                  </label>
                  <select
                    value={selectedBusId}
                    onChange={(e) => setSelectedBusId(e.target.value)}
                    className="w-full min-h-[46px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40"
                  >
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.vehicleName} — {b.originLabel} ({b.driverName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Where did you see it? / কোথায় দেখেছেন?
                  </label>
                  <input
                    type="text"
                    value={reportLocation}
                    onChange={(e) => setReportLocation(e.target.value)}
                    maxLength={80}
                    placeholder="e.g. Abdullahpur, Mirpur-10, Dhour Bridge"
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#EA580C]/40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Extra note (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    maxLength={400}
                    placeholder="e.g. Heading toward campus, moderate traffic"
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#EA580C]/40 resize-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Your Name / Batch (optional)
                  </label>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    maxLength={50}
                    placeholder="e.g. Tanvir · AMT 232"
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Headline / শিরোনাম
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={120}
                    placeholder="e.g. Room change notice or bus update"
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40 focus:border-[#00875A]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Details / বিস্তারিত তথ্য
                  </label>
                  <textarea
                    rows={3}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    maxLength={600}
                    placeholder="Write notice details in Bangla or English..."
                    className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40 focus:border-[#00875A] resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Category
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={`min-h-[38px] rounded-xl text-xs font-semibold transition cursor-pointer ${
                            category === cat
                              ? 'bg-[#00875A] text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Your Name / Batch (optional)
                      </label>
                      <input
                        type="text"
                        value={author}
                        onChange={(e) => setAuthor(e.target.value)}
                        maxLength={50}
                        placeholder="e.g. Rafiq · CSE 241"
                        className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#00875A]/40"
                      />
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={pinned}
                        onChange={(e) => setPinned(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#EA580C]"
                      />
                      Pin update to top of board
                    </label>
                  </div>
                </div>
              </>
            )}

            {/* Temporary Picture Upload Option */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Attach Photo (Temporary · 24h)
                </label>
                {activePreviewUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageDataUrl('');
                      setRemoveExistingImage(true);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Remove Photo
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleImagePick}
                className="hidden"
              />

              {activePreviewUrl ? (
                <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                  <img
                    src={activePreviewUrl}
                    alt="Selected temporary attachment preview"
                    className="w-full max-h-44 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute bottom-2 right-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 text-white text-[11px] font-semibold cursor-pointer hover:bg-slate-900"
                  >
                    Change Photo
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[46px] px-3 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#00875A] bg-slate-50 dark:bg-slate-800/40 text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
                >
                  <ImagePlus className="w-4 h-4 text-[#00875A]" />
                  {uploadingImage
                    ? 'Preparing photo...'
                    : 'Upload Picture (JPG, PNG, WebP · auto-removed in 24h)'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="flex-1 min-h-[48px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingImage}
                className={`flex-1 min-h-[48px] rounded-2xl disabled:opacity-60 text-white text-sm font-semibold cursor-pointer ${
                  reportMode && !editingItem
                    ? 'bg-[#EA580C] hover:bg-orange-700'
                    : 'bg-[#00875A] hover:bg-[#006B47]'
                }`}
              >
                {saving
                  ? 'Publishing...'
                  : editingItem
                  ? 'Save Changes'
                  : reportMode
                  ? 'Post Unverified Report'
                  : 'Publish Notice'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fullscreen Photo Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[920] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.title}
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-3xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute -top-12 right-0 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
              aria-label="Close photo preview"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.title}
              className="w-full max-h-[82vh] object-contain rounded-2xl shadow-2xl bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
