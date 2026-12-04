import { describe, expect, it } from 'vitest';
import {
  dirnameOf,
  formatBytes,
  formatDuration,
  rgbToHex,
  shellQuotePath,
  sortMediaItems,
  toFileUrl,
} from './utils';
import type { MediaItem } from './types';

describe('Velox utilities', () => {
  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('formats durations into timecodes', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(65)).toBe('01:05');
    expect(formatDuration(3661)).toBe('1:01:01');
  });

  it('quotes POSIX paths safely for shell', () => {
    expect(shellQuotePath("/Users/ko/My Photos/it's 1.png")).toBe("'/Users/ko/My Photos/it'\\''s 1.png'");
  });

  it('converts POSIX paths to file:// URLs', () => {
    expect(toFileUrl('/Users/ko/My Photos/shot 01.png')).toBe('file:///Users/ko/My%20Photos/shot%2001.png');
    expect(dirnameOf('/Users/ko/Photos/a.png')).toBe('/Users/ko/Photos');
  });

  it('sorts media items naturally by name and by size', () => {
    const items: MediaItem[] = [
      { path: '/a/img10.png', name: 'img10.png', extension: 'png', kind: 'image', mime: 'image/png', size: 100, modifiedMs: 2, createdMs: 2 },
      { path: '/a/img2.png', name: 'img2.png', extension: 'png', kind: 'image', mime: 'image/png', size: 900, modifiedMs: 1, createdMs: 1 },
    ];
    expect(sortMediaItems(items, 'name-asc').map((i) => i.name)).toEqual(['img2.png', 'img10.png']);
    expect(sortMediaItems(items, 'size-desc').map((i) => i.name)).toEqual(['img2.png', 'img10.png']);
  });

  it('converts RGB to uppercase HEX', () => {
    expect(rgbToHex(245, 166, 35)).toBe('#F5A623');
    expect(rgbToHex(56, 189, 248)).toBe('#38BDF8');
  });
});
