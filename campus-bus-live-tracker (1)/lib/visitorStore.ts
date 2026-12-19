import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const COUNTER_FILE = path.resolve(DATA_DIR, 'visitors.json');

let memoryCount = 0;
let loadedFromDisk = false;

function isConfinedPath(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function loadCount(): number {
  if (loadedFromDisk) {
    return memoryCount;
  }
  loadedFromDisk = true;
  if (!isConfinedPath(COUNTER_FILE, DATA_DIR)) {
    return memoryCount;
  }
  try {
    if (fs.existsSync(COUNTER_FILE)) {
      const raw = fs.readFileSync(COUNTER_FILE, 'utf8');
      const parsed = JSON.parse(raw) as { count?: unknown };
      if (
        typeof parsed?.count === 'number' &&
        Number.isSafeInteger(parsed.count) &&
        parsed.count >= 0
      ) {
        memoryCount = parsed.count;
      }
    }
  } catch {
    // Fallback gracefully to in-memory counter on read-only or missing store
  }
  return memoryCount;
}

function persistCount(count: number): void {
  if (!isConfinedPath(COUNTER_FILE, DATA_DIR)) {
    return;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = path.resolve(DATA_DIR, `visitors.${process.pid}.tmp`);
    if (!isConfinedPath(tmpFile, DATA_DIR)) {
      return;
    }
    fs.writeFileSync(tmpFile, JSON.stringify({ count }), 'utf8');
    fs.renameSync(tmpFile, COUNTER_FILE);
  } catch {
    // Ignore disk write errors on read-only serverless filesystems
  }
}

export function getVisitorCount(): number {
  return loadCount();
}

export function incrementVisitorCount(): number {
  const next = loadCount() + 1;
  memoryCount = Number.isSafeInteger(next) ? next : loadCount();
  persistCount(memoryCount);
  return memoryCount;
}
