import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { formatRelativeTime, type BlackboardPhotoPayload } from '../types/bus';

interface BlackboardPhotoCardProps {
  photo: BlackboardPhotoPayload | null;
  nowTick: number;
  onPhotoUpdated: (payload: BlackboardPhotoPayload) => void;
}

export function BlackboardPhotoCard({
  photo,
  nowTick,
  onPhotoUpdated,
}: BlackboardPhotoCardProps) {
  const [isExpanded, setIsExpanded] = useState(Boolean(photo?.imageUrl));
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);

  const [captionInput, setCaptionInput] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [selectedDataUrl, setSelectedDataUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasImage = Boolean(photo?.imageUrl);
  const formattedTime =
    photo?.uploadedAt
      ? new Date(photo.uploadedAt).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : null;

  const handleOpenUpload = () => {
    setCaptionInput(photo?.caption || '');
    setImageUrlInput('');
    setSelectedDataUrl(null);
    setSelectedFileName(null);
    setError(null);
    setSuccess(null);
    setIsUploadOpen(true);
    setIsExpanded(true);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please pick a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError('Image must be smaller than 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedDataUrl(reader.result);
        setSelectedFileName(file.name);
        setImageUrlInput('');
      }
    };
    reader.onerror = () => setError('Could not read selected file.');
    reader.readAsDataURL(file);
  };

  const handleSubmitUpload = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!selectedDataUrl && !imageUrlInput.trim()) {
      setError('Select a photo file or paste an HTTPS image URL.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/blackboard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          selectedDataUrl
            ? { dataUrl: selectedDataUrl, caption: captionInput.trim() }
            : { imageUrl: imageUrlInput.trim(), caption: captionInput.trim() }
        ),
      });
      const data = (await res.json()) as BlackboardPhotoPayload & { error?: string };
      if (!res.ok) {
        setError(data.error || 'Upload failed.');
        return;
      }
      onPhotoUpdated(data);
      setSuccess('Blackboard photo published!');
      setSelectedDataUrl(null);
      setSelectedFileName(null);
      setImageUrlInput('');
      setIsUploadOpen(false);
      setIsExpanded(true);
    } catch {
      setError('Network error while uploading photo.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearPhoto = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/blackboard', {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = (await res.json()) as BlackboardPhotoPayload;
        onPhotoUpdated(data);
        setIsUploadOpen(false);
        setSuccess('Blackboard photo removed.');
      }
    } catch {
      setError('Could not remove photo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section
        aria-label="Today's blackboard photo"
        className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs"
      >
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="min-w-0 flex-1 flex items-center gap-2 text-left"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-[#16A34A] dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                Today&apos;s Blackboard Photo
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {hasImage
                  ? formattedTime
                    ? `Uploaded ${formatRelativeTime(photo!.uploadedAt!, nowTick)} (${formattedTime})`
                    : 'Synced notice board photo'
                  : 'No photo uploaded yet today'}
              </p>
            </div>
            <span className="shrink-0 text-slate-400 dark:text-slate-500">
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenUpload}
            className="min-h-[36px] px-2.5 sm:px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 hover:bg-[#F0F9FF] dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-[#0284C7] shrink-0" />
            <span>Upload Photo</span>
          </button>
        </div>

        {isExpanded && (
          <div className="px-3 pb-3 sm:px-4 sm:pb-4 border-t border-slate-100 dark:border-slate-800 pt-3 space-y-3">
            {hasImage ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setIsLightboxOpen(true)}
                  className="group relative block w-full overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-slate-100 dark:bg-slate-950"
                >
                  <img
                    src={photo!.imageUrl!}
                    alt={photo!.caption || "Today's campus bus blackboard schedule"}
                    className="w-full max-h-64 object-contain mx-auto block"
                  />
                  <span className="absolute right-2 bottom-2 px-2 py-1 rounded-lg bg-slate-900/75 text-white text-[10px] font-semibold inline-flex items-center gap-1">
                    <ZoomIn className="w-3 h-3" />
                    Tap to zoom
                  </span>
                </button>
                {photo?.caption && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                    {photo.caption}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/50 p-4 text-center space-y-1">
                <ImageIcon className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  No blackboard photo posted yet.
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tap <strong>Upload Photo</strong> to post today&apos;s blackboard photo for everyone.
                </p>
              </div>
            )}

            {isUploadOpen && (
              <form
                onSubmit={handleSubmitUpload}
                className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-[#F0F9FF]/70 dark:bg-sky-950/30 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Publish New Blackboard Photo
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsUploadOpen(false)}
                    className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    aria-label="Cancel upload"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#0284C7]" />
                    <span>{selectedFileName ? selectedFileName : 'Pick Photo (max 3MB)'}</span>
                  </button>
                </div>

                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => {
                    setImageUrlInput(e.target.value);
                    if (e.target.value.trim()) {
                      setSelectedDataUrl(null);
                      setSelectedFileName(null);
                    }
                  }}
                  placeholder="Or paste HTTPS image URL (Cloudinary / Drive / etc.)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />

                <input
                  type="text"
                  maxLength={140}
                  value={captionInput}
                  onChange={(e) => setCaptionInput(e.target.value)}
                  placeholder="Optional caption (e.g. Afternoon shift updated at 3:45 PM)"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />

                {error && <p className="text-xs font-medium text-[#DC2626]">{error}</p>}
                {success && <p className="text-xs font-semibold text-[#16A34A]">{success}</p>}

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-h-[38px] rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {busy ? 'Uploading...' : 'Publish Photo'}
                  </button>
                  {hasImage && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClearPhoto()}
                      aria-label="Remove blackboard photo"
                      className="min-h-[38px] px-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-800 text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {isLightboxOpen && hasImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Zoomed blackboard photo"
          className="fixed inset-0 z-50 bg-slate-950/90 p-3 sm:p-6 flex flex-col items-center justify-center gap-3"
          onClick={() => setIsLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setIsLightboxOpen(false)}
            aria-label="Close zoomed photo"
            className="self-end w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={photo!.imageUrl!}
            alt={photo!.caption || "Today's blackboard photo"}
            className="max-w-full max-h-[80vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          {formattedTime && (
            <div className="text-xs text-slate-200">
              {photo?.caption ? `${photo.caption} · ` : ''}Uploaded {formattedTime}
            </div>
          )}
        </div>
      )}
    </>
  );
}
