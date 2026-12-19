import fs from 'fs';
import net from 'net';
import path from 'path';

export interface BlackboardPhotoPayload {
  imageUrl: string | null;
  caption: string;
  uploadedAt: number | null;
  source: 'upload' | 'url' | 'env' | 'none';
  storageMode: 'file' | 'memory';
}

interface StoredBlackboard {
  caption: string;
  uploadedAt: number;
  source: 'upload' | 'url';
  imageUrl?: string;
  filename?: string;
  mimeType?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const META_FILE = path.resolve(DATA_DIR, 'blackboard.json');
const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

let memoryMeta: StoredBlackboard | null = null;
let memoryImage: { buffer: Buffer; mimeType: string } | null = null;
let metaLoaded = false;
let storageMode: 'file' | 'memory' = 'file';

function isConfinedPath(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function cleanCaption(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function isSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return null;
    }
    const lower = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      lower === 'localhost' ||
      lower.endsWith('.localhost') ||
      lower.endsWith('.local') ||
      lower.endsWith('.internal') ||
      lower === 'metadata.google.internal'
    ) {
      return null;
    }
    if (net.isIP(lower) === 4) {
      const [a, b] = lower.split('.').map(Number);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168)
      ) {
        return null;
      }
    }
    if (net.isIP(lower) === 6 && (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:'))) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) {
    return null;
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function loadMeta(): StoredBlackboard | null {
  if (metaLoaded) {
    return memoryMeta;
  }
  metaLoaded = true;
  if (!isConfinedPath(META_FILE, DATA_DIR)) {
    storageMode = 'memory';
    return null;
  }
  try {
    if (fs.existsSync(META_FILE)) {
      const raw = fs.readFileSync(META_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredBlackboard>;
      if (
        (parsed.source === 'upload' || parsed.source === 'url') &&
        typeof parsed.uploadedAt === 'number' &&
        Number.isFinite(parsed.uploadedAt)
      ) {
        memoryMeta = {
          caption: cleanCaption(parsed.caption),
          uploadedAt: parsed.uploadedAt,
          source: parsed.source,
          imageUrl: parsed.source === 'url' ? isSafeHttpsUrl(parsed.imageUrl) ?? undefined : undefined,
          filename:
            parsed.source === 'upload' &&
            typeof parsed.filename === 'string' &&
            /^blackboard\.(jpg|png|webp)$/.test(parsed.filename)
              ? parsed.filename
              : undefined,
          mimeType:
            parsed.source === 'upload' &&
            typeof parsed.mimeType === 'string' &&
            parsed.mimeType in MIME_TO_EXT
              ? parsed.mimeType
              : undefined,
        };
      }
    }
  } catch {
    storageMode = 'memory';
  }
  return memoryMeta;
}

function persistMeta(meta: StoredBlackboard | null): 'file' | 'memory' {
  if (!isConfinedPath(META_FILE, DATA_DIR)) {
    storageMode = 'memory';
    return 'memory';
  }
  try {
    if (!meta) {
      if (fs.existsSync(META_FILE)) {
        fs.unlinkSync(META_FILE);
      }
      storageMode = 'file';
      return 'file';
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = path.resolve(DATA_DIR, `blackboard.${process.pid}.${Date.now()}.tmp`);
    if (!isConfinedPath(tmpFile, DATA_DIR)) {
      storageMode = 'memory';
      return 'memory';
    }
    fs.writeFileSync(tmpFile, JSON.stringify(meta, null, 2), 'utf8');
    fs.renameSync(tmpFile, META_FILE);
    storageMode = 'file';
    return 'file';
  } catch {
    storageMode = 'memory';
    return 'memory';
  }
}

export function getBlackboardPhoto(): BlackboardPhotoPayload {
  const meta = loadMeta();
  if (meta) {
    if (meta.source === 'upload' && meta.filename) {
      return {
        imageUrl: `/api/blackboard?image=1&v=${meta.uploadedAt}`,
        caption: meta.caption,
        uploadedAt: meta.uploadedAt,
        source: 'upload',
        storageMode,
      };
    }
    if (meta.source === 'url' && meta.imageUrl) {
      return {
        imageUrl: meta.imageUrl,
        caption: meta.caption,
        uploadedAt: meta.uploadedAt,
        source: 'url',
        storageMode,
      };
    }
  }

  const envUrl = isSafeHttpsUrl(process.env.BLACKBOARD_IMAGE_URL);
  if (envUrl) {
    return {
      imageUrl: envUrl,
      caption: cleanCaption(process.env.BLACKBOARD_CAPTION) || "Today's notice board",
      uploadedAt: null,
      source: 'env',
      storageMode,
    };
  }

  return {
    imageUrl: null,
    caption: '',
    uploadedAt: null,
    source: 'none',
    storageMode,
  };
}

export function readBlackboardImageBuffer(): { buffer: Buffer; mimeType: string } | null {
  const meta = loadMeta();
  if (meta?.source === 'upload' && meta.filename && meta.mimeType) {
    const filePath = path.resolve(UPLOADS_DIR, meta.filename);
    if (isConfinedPath(filePath, UPLOADS_DIR)) {
      try {
        if (fs.existsSync(filePath)) {
          return {
            buffer: fs.readFileSync(filePath),
            mimeType: meta.mimeType,
          };
        }
      } catch {
        // Fallback to memory buffer
      }
    }
  }
  return memoryImage;
}

export function saveBlackboardPhotoDataUrl(
  rawDataUrl: unknown,
  rawCaption: unknown
): { ok: true; payload: BlackboardPhotoPayload } | { ok: false; status: number; error: string } {
  if (typeof rawDataUrl !== 'string') {
    return { ok: false, status: 400, error: 'Missing image data.' };
  }
  const match = rawDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { ok: false, status: 400, error: 'Only JPEG, PNG, or WebP images are supported.' };
  }
  const claimedMime = match[1];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return { ok: false, status: 413, error: 'Image must be smaller than 3 MB.' };
  }

  const realMime = detectImageMimeFromMagicBytes(buffer);
  if (!realMime || realMime !== claimedMime) {
    return { ok: false, status: 400, error: 'Invalid image file content.' };
  }

  const ext = MIME_TO_EXT[realMime];
  const filename = `blackboard.${ext}`;
  const uploadedAt = Date.now();
  const caption = cleanCaption(rawCaption);

  memoryImage = { buffer, mimeType: realMime };
  let mode: 'file' | 'memory' = 'memory';

  if (isConfinedPath(path.resolve(UPLOADS_DIR, filename), UPLOADS_DIR)) {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const targetFile = path.resolve(UPLOADS_DIR, filename);
      const tmpFile = path.resolve(UPLOADS_DIR, `blackboard.${process.pid}.${uploadedAt}.tmp`);
      if (isConfinedPath(tmpFile, UPLOADS_DIR)) {
        fs.writeFileSync(tmpFile, buffer);
        fs.renameSync(tmpFile, targetFile);
        mode = 'file';
      }
    } catch {
      mode = 'memory';
    }
  }

  const meta: StoredBlackboard = {
    caption,
    uploadedAt,
    source: 'upload',
    filename,
    mimeType: realMime,
  };
  memoryMeta = meta;
  metaLoaded = true;
  const metaMode = persistMeta(meta);
  storageMode = mode === 'file' && metaMode === 'file' ? 'file' : 'memory';

  return { ok: true, payload: getBlackboardPhoto() };
}

export function saveBlackboardPhotoUrl(
  rawUrl: unknown,
  rawCaption: unknown
): { ok: true; payload: BlackboardPhotoPayload } | { ok: false; status: number; error: string } {
  const safeUrl = isSafeHttpsUrl(rawUrl);
  if (!safeUrl) {
    return {
      ok: false,
      status: 400,
      error: 'Please provide a valid public HTTPS image URL.',
    };
  }
  const uploadedAt = Date.now();
  const caption = cleanCaption(rawCaption);
  memoryImage = null;
  const meta: StoredBlackboard = {
    caption,
    uploadedAt,
    source: 'url',
    imageUrl: safeUrl,
  };
  memoryMeta = meta;
  metaLoaded = true;
  persistMeta(meta);
  return { ok: true, payload: getBlackboardPhoto() };
}

export function clearBlackboardPhoto(): BlackboardPhotoPayload {
  memoryImage = null;
  memoryMeta = null;
  metaLoaded = true;
  persistMeta(null);
  return getBlackboardPhoto();
}
