import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { DirectoryScanResult, MediaItem, ServerInfo } from './types';

export const isTauriRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let cachedServer: ServerInfo | null = null;

export async function initBridge(): Promise<ServerInfo | null> {
  if (!isTauriRuntime()) return null;
  cachedServer = await invoke<ServerInfo>('get_server_info');
  return cachedServer;
}

export function buildMediaUrl(item: MediaItem): string {
  if (item.previewUrl) return item.previewUrl;
  if (!cachedServer) return '';
  return `http://127.0.0.1:${cachedServer.port}/media?token=${cachedServer.token}&path=${encodeURIComponent(item.path)}`;
}

export function buildThumbUrl(item: MediaItem): string {
  if (item.previewUrl) return item.previewUrl;
  if (!cachedServer) return '';
  return `http://127.0.0.1:${cachedServer.port}/thumb?token=${cachedServer.token}&path=${encodeURIComponent(item.path)}`;
}

export async function takeInitialPath(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>('take_initial_path');
}

export async function scanDirectory(targetPath: string): Promise<DirectoryScanResult> {
  return invoke<DirectoryScanResult>('scan_directory', { targetPath });
}

export async function pickPathDialog(directory: boolean): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const result = await openDialog({
    directory,
    multiple: false,
    filters: directory
      ? undefined
      : [
          {
            name: 'Multimedia',
            extensions: [
              'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'svg', 'bmp', 'ico', 'tiff', 'tif', 'heic',
              'mp4', 'mov', 'webm', 'm4v', 'mkv', 'ogv',
              'mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus',
            ],
          },
        ],
  });
  return typeof result === 'string' ? result : null;
}

export async function copyTextNative(text: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('copy_text_to_clipboard', { text });
    return;
  }
  await navigator.clipboard.writeText(text);
}

export async function copyFileNative(path: string): Promise<void> {
  if (!isTauriRuntime()) {
    await navigator.clipboard.writeText(path);
    return;
  }
  await invoke('copy_file_to_clipboard', { path });
}

export async function copyImageNative(path: string): Promise<void> {
  if (!isTauriRuntime()) {
    await navigator.clipboard.writeText(path);
    return;
  }
  await invoke('copy_image_to_clipboard', { path });
}

export async function copyPngBase64Native(pngBase64: string): Promise<void> {
  if (!isTauriRuntime()) {
    await navigator.clipboard.writeText('[PNG Frame Captured]');
    return;
  }
  await invoke('copy_png_base64_to_clipboard', { pngBase64 });
}

export async function revealInFinderNative(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reveal_in_finder', { path });
}

export async function openWithDefaultNative(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('open_with_default', { path });
}

export async function moveToTrashNative(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('move_to_trash', { path });
}

export async function toggleFullscreenNative(): Promise<void> {
  if (!isTauriRuntime()) {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => undefined);
    } else {
      await document.exitFullscreen().catch(() => undefined);
    }
    return;
  }
  const win = getCurrentWindow();
  const isFull = await win.isFullscreen();
  await win.setFullscreen(!isFull);
}

export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (isTauriRuntime()) {
    await getCurrentWindow().setTitle(title).catch(() => undefined);
  }
}

export async function subscribeNativeFileEvents(
  onOpenPath: (path: string) => void,
  onHoverChange: (hovering: boolean) => void,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await listen<string>('velox:open-path', (event) => {
    if (event.payload) onOpenPath(event.payload);
  });
  await getCurrentWindow().onDragDropEvent((event) => {
    if (event.payload.type === 'enter' || event.payload.type === 'over') {
      onHoverChange(true);
    } else if (event.payload.type === 'leave') {
      onHoverChange(false);
    } else if (event.payload.type === 'drop') {
      onHoverChange(false);
      const firstPath = event.payload.paths[0];
      if (firstPath) onOpenPath(firstPath);
    }
  });
}
