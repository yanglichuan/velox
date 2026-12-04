export type MediaKind = 'image' | 'video' | 'audio';

export type FilterMode = 'all' | MediaKind;

export type SortMode = 'name-asc' | 'name-desc' | 'date-desc' | 'size-desc' | 'kind-asc';

export type ViewMode = 'viewer' | 'grid';

export type AudioVisualizerMode = 'ring' | 'bars' | 'wave';

export interface MediaItem {
  path: string;
  name: string;
  extension: string;
  kind: MediaKind;
  mime: string;
  size: number;
  modifiedMs: number;
  createdMs: number;
  /** Optional direct URL used in browser-only preview fallback. */
  previewUrl?: string;
}

export interface DirectoryScanResult {
  directory: string;
  selectedPath: string | null;
  items: MediaItem[];
}

export interface ServerInfo {
  port: number;
  token: string;
}

export interface PaletteColor {
  hex: string;
  rgb: [number, number, number];
}

export interface CommandAction {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void | Promise<void>;
}
