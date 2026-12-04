import type { MediaItem, PaletteColor, SortMode } from './types';

/** Formats a byte count into human-readable units. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exp;
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

/** Formats seconds into MM:SS or HH:MM:SS timecode. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Formats epoch milliseconds into a compact local date string. */
export function formatDate(epochMs: number): string {
  if (!epochMs) return '—';
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

/** Quotes a POSIX file path safely for zsh/bash shells. */
export function shellQuotePath(filePath: string): string {
  return `'${filePath.replace(/'/g, `'\\''`)}'`;
}

/** Converts a POSIX file path into a properly encoded file:// URL. */
export function toFileUrl(filePath: string): string {
  const encoded = filePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `file://${encoded.startsWith('/') ? encoded : `/${encoded}`}`;
}

/** Extracts the parent directory from a POSIX file path. */
export function dirnameOf(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx <= 0 ? '/' : filePath.slice(0, idx);
}

/** Sorts media items cleanly without mutating the source array. */
export function sortMediaItems(items: MediaItem[], mode: SortMode): MediaItem[] {
  const copy = [...items];
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  copy.sort((a, b) => {
    switch (mode) {
      case 'name-asc':
        return collator.compare(a.name, b.name);
      case 'name-desc':
        return collator.compare(b.name, a.name);
      case 'date-desc':
        return b.modifiedMs - a.modifiedMs || collator.compare(a.name, b.name);
      case 'size-desc':
        return b.size - a.size || collator.compare(a.name, b.name);
      case 'kind-asc':
        return a.kind.localeCompare(b.kind) || collator.compare(a.name, b.name);
    }
  });
  return copy;
}

/** Converts RGB channels into uppercase #RRGGBB hex. */
export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/** Extracts up to 5 distinct dominant colors from an HTMLImageElement using fast downsampling. */
export function extractColorPalette(img: HTMLImageElement, count = 5): PaletteColor[] {
  try {
    const sampleSize = 36;
    const canvas = document.createElement('canvas');
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

    const buckets = new Map<string, { r: number; g: number; b: number; weight: number }>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const qr = Math.round(r / 28) * 28;
      const qg = Math.round(g / 28) * 28;
      const qb = Math.round(b / 28) * 28;
      const key = `${qr},${qg},${qb}`;
      const existing = buckets.get(key);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const weight = 1 + sat / 120;
      if (existing) {
        existing.r += r * weight;
        existing.g += g * weight;
        existing.b += b * weight;
        existing.weight += weight;
      } else {
        buckets.set(key, { r: r * weight, g: g * weight, b: b * weight, weight });
      }
    }

    const sorted = [...buckets.values()].sort((a, b) => b.weight - a.weight);
    const selected: PaletteColor[] = [];
    for (const bucket of sorted) {
      const rgb: [number, number, number] = [
        Math.round(bucket.r / bucket.weight),
        Math.round(bucket.g / bucket.weight),
        Math.round(bucket.b / bucket.weight),
      ];
      const tooClose = selected.some((prev) => colorDistance(prev.rgb, rgb) < 48);
      if (!tooClose) {
        selected.push({ hex: rgbToHex(rgb[0], rgb[1], rgb[2]), rgb });
        if (selected.length >= count) break;
      }
    }
    return selected;
  } catch {
    return [];
  }
}

function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Captures the current rendered frame of an HTMLVideoElement as a base64 PNG data URL. */
export function captureVideoFramePng(video: HTMLVideoElement): string | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
