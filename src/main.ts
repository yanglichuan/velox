import { AudioVisualizer } from './audio-visualizer';
import {
  buildMediaUrl,
  buildThumbUrl,
  copyFileNative,
  copyImageNative,
  copyPngBase64Native,
  copyTextNative,
  initBridge,
  moveToTrashNative,
  openWithDefaultNative,
  pickPathDialog,
  revealInFinderNative,
  scanDirectory,
  setWindowTitle,
  subscribeNativeFileEvents,
  takeInitialPath,
  toggleFullscreenNative,
} from './bridge';
import type { CommandAction, FilterMode, MediaItem, PaletteColor, SortMode, ViewMode } from './types';
import {
  captureVideoFramePng,
  dirnameOf,
  extractColorPalette,
  formatBytes,
  formatDate,
  formatDuration,
  shellQuotePath,
  sortMediaItems,
  toFileUrl,
} from './utils';
import { ImageViewport } from './viewport';

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

class VeloxApp {
  private allItems: MediaItem[] = [];
  private visibleItems: MediaItem[] = [];
  private currentIndex = -1;
  private filterMode: FilterMode = 'all';
  private sortMode: SortMode = 'name-asc';
  private searchQuery = '';
  private viewMode: ViewMode = 'viewer';
  private isInspectorOpen = false;
  private isFilmstripOpen = true;
  private isAmbientOn = true;
  private slideshowTimer: number | null = null;
  private currentPalette: PaletteColor[] = [];
  private speedIndex = 2;
  private cmdSelectedIndex = 0;
  private filteredCommands: CommandAction[] = [];
  private preloadedUrls = new Set<string>();
  private gridObserver: IntersectionObserver | null = null;
  private filmObserver: IntersectionObserver | null = null;

  private viewport: ImageViewport;
  private visualizer: AudioVisualizer;

  // Core DOM refs
  private ambientEl = document.getElementById('ambient-backdrop')!;
  private welcomeView = document.getElementById('welcome-view')!;
  private imageStage = document.getElementById('image-stage')!;
  private videoStage = document.getElementById('video-stage')!;
  private audioStage = document.getElementById('audio-stage')!;
  private gridStage = document.getElementById('grid-stage')!;
  private dropOverlay = document.getElementById('drop-overlay')!;

  private mainImage = document.getElementById('main-image') as HTMLImageElement;
  private mainVideo = document.getElementById('main-video') as HTMLVideoElement;
  private mainAudio = document.getElementById('main-audio') as HTMLAudioElement;
  private vinylDisc = document.querySelector('.vinyl-disc') as HTMLElement;

  private fileBadge = document.getElementById('file-badge')!;
  private fileTitle = document.getElementById('file-title')!;
  private fileIndex = document.getElementById('file-index')!;
  private zoomReadout = document.getElementById('zoom-readout')!;
  private searchInput = document.getElementById('search-input') as HTMLInputElement;
  private sortSelect = document.getElementById('sort-select') as HTMLSelectElement;

  private inspectorEl = document.getElementById('inspector')!;
  private filmstripBar = document.getElementById('filmstrip-bar')!;
  private filmstripTrack = document.getElementById('filmstrip-track')!;
  private gridContainer = document.getElementById('grid-container')!;
  private gridSummary = document.getElementById('grid-summary')!;
  private copyPopover = document.getElementById('copy-popover')!;
  private cmdModal = document.getElementById('cmd-modal')!;
  private cmdInput = document.getElementById('cmd-input') as HTMLInputElement;
  private cmdList = document.getElementById('cmd-list')!;
  private helpModal = document.getElementById('help-modal')!;
  private toastContainer = document.getElementById('toast-container')!;

  private navPrev = document.getElementById('nav-prev')!;
  private navNext = document.getElementById('nav-next')!;

  constructor() {
    this.viewport = new ImageViewport(
      document.getElementById('image-canvas-wrap')!,
      this.mainImage,
      document.getElementById('loupe')!,
      document.getElementById('loupe-canvas') as HTMLCanvasElement,
      document.getElementById('loupe-hex')!,
      {
        onZoomChange: (pct) => {
          this.zoomReadout.textContent = `${pct}%`;
        },
        onColorPick: (hex) => {
          void this.copyTextWithToast(hex, `Copied pixel color ${hex}`);
        },
      },
    );

    this.visualizer = new AudioVisualizer(
      document.getElementById('audio-canvas') as HTMLCanvasElement,
      this.mainAudio,
      document.getElementById('vinyl-center')!,
    );

    this.bindUI();
    this.bindMediaEvents();
    this.bindKeyboard();
    this.exposeDemoHook();
  }

  public async bootstrap(): Promise<void> {
    await initBridge();
    await subscribeNativeFileEvents(
      (path) => void this.openTargetPath(path),
      (hovering) => this.dropOverlay.classList.toggle('hidden', !hovering),
    );
    const initial = await takeInitialPath();
    if (initial) {
      await this.openTargetPath(initial);
    }
  }

  private exposeDemoHook(): void {
    // Allows automated visual verification in browser preview mode
    (window as unknown as Record<string, unknown>).__VELOX_LOAD_DEMO__ = (
      items: MediaItem[],
      selectedIndex = 0,
    ) => {
      this.allItems = items;
      this.updateCounts();
      this.rebuildVisibleList(items[selectedIndex]?.path ?? null);
    };
  }

  private async openTargetPath(targetPath: string): Promise<void> {
    try {
      const result = await scanDirectory(targetPath);
      this.allItems = result.items;
      this.updateCounts();
      this.rebuildVisibleList(result.selectedPath);
      if (result.items.length === 0) {
        this.showToast('No supported media files in this folder', 'err');
      }
    } catch (err) {
      this.showToast(`Failed to open: ${String(err)}`, 'err');
    }
  }

  private updateCounts(): void {
    const counts = { all: this.allItems.length, image: 0, video: 0, audio: 0 };
    for (const item of this.allItems) {
      counts[item.kind] += 1;
    }
    document.getElementById('count-all')!.textContent = String(counts.all);
    document.getElementById('count-image')!.textContent = String(counts.image);
    document.getElementById('count-video')!.textContent = String(counts.video);
    document.getElementById('count-audio')!.textContent = String(counts.audio);
  }

  private rebuildVisibleList(preferredPath?: string | null): void {
    const query = this.searchQuery.trim().toLowerCase();
    const filtered = this.allItems.filter((item) => {
      if (this.filterMode !== 'all' && item.kind !== this.filterMode) return false;
      if (query && !item.name.toLowerCase().includes(query)) return false;
      return true;
    });
    this.visibleItems = sortMediaItems(filtered, this.sortMode);

    const targetPath = preferredPath ?? this.getCurrentItem()?.path ?? null;
    const foundIdx = targetPath
      ? this.visibleItems.findIndex((item) => item.path === targetPath)
      : -1;
    this.currentIndex = foundIdx >= 0 ? foundIdx : this.visibleItems.length > 0 ? 0 : -1;

    this.renderFilmstrip();
    if (this.viewMode === 'grid') {
      this.renderGrid();
    }
    this.renderCurrentStage();
  }

  private getCurrentItem(): MediaItem | null {
    return this.currentIndex >= 0 ? this.visibleItems[this.currentIndex] ?? null : null;
  }

  private selectIndex(index: number): void {
    if (this.visibleItems.length === 0) return;
    this.currentIndex = (index + this.visibleItems.length) % this.visibleItems.length;
    this.renderCurrentStage();
    this.syncActiveThumb();
  }

  private renderCurrentStage(): void {
    const item = this.getCurrentItem();
    const hasMedia = item !== null;

    this.welcomeView.classList.toggle('hidden', hasMedia);
    this.navPrev.classList.toggle('hidden', !hasMedia || this.viewMode === 'grid');
    this.navNext.classList.toggle('hidden', !hasMedia || this.viewMode === 'grid');
    this.filmstripBar.classList.toggle('hidden', !hasMedia || !this.isFilmstripOpen || this.viewMode === 'grid');

    if (!item) {
      this.stopActivePlayback();
      this.imageStage.classList.add('hidden');
      this.videoStage.classList.add('hidden');
      this.audioStage.classList.add('hidden');
      this.gridStage.classList.add('hidden');
      this.fileTitle.textContent = 'Velox';
      this.fileIndex.textContent = '';
      void setWindowTitle('Velox');
      return;
    }

    this.fileTitle.textContent = item.name;
    this.fileIndex.textContent = `${this.currentIndex + 1} / ${this.visibleItems.length}`;
    this.fileBadge.textContent = item.extension.toUpperCase();
    this.fileBadge.className = `media-badge ${item.kind}`;
    void setWindowTitle(`${item.name} — Velox`);

    this.updateInspectorBase(item);

    if (this.viewMode === 'grid') {
      this.stopActivePlayback();
      this.imageStage.classList.add('hidden');
      this.videoStage.classList.add('hidden');
      this.audioStage.classList.add('hidden');
      this.gridStage.classList.remove('hidden');
      this.renderGrid();
      return;
    }

    this.gridStage.classList.add('hidden');
    if (item.kind === 'image') {
      this.showImageItem(item);
    } else if (item.kind === 'video') {
      this.showVideoItem(item);
    } else {
      this.showAudioItem(item);
    }
    this.preloadNeighbors();
  }

  private showImageItem(item: MediaItem): void {
    this.stopActivePlayback();
    this.videoStage.classList.add('hidden');
    this.audioStage.classList.add('hidden');
    this.imageStage.classList.remove('hidden');

    this.viewport.reset();
    this.mainImage.crossOrigin = 'anonymous';
    this.mainImage.src = buildMediaUrl(item);
    this.mainImage.alt = item.name;
  }

  private showVideoItem(item: MediaItem): void {
    this.stopAudioPlayback();
    this.imageStage.classList.add('hidden');
    this.audioStage.classList.add('hidden');
    this.videoStage.classList.remove('hidden');

    this.mainVideo.src = buildMediaUrl(item);
    this.mainVideo.playbackRate = PLAYBACK_SPEEDS[this.speedIndex];
    void this.mainVideo.play().catch(() => undefined);
    this.setAmbientFromColors(['#38BDF8', '#0EA5E9']);
  }

  private showAudioItem(item: MediaItem): void {
    this.stopVideoPlayback();
    this.imageStage.classList.add('hidden');
    this.videoStage.classList.add('hidden');
    this.audioStage.classList.remove('hidden');

    document.getElementById('audio-title')!.textContent = item.name.replace(/\.[^.]+$/, '');
    document.getElementById('audio-subtitle')!.textContent = `${item.extension.toUpperCase()} · ${formatBytes(item.size)}`;
    document.getElementById('audio-format-badge')!.textContent = item.extension.toUpperCase();

    this.mainAudio.src = buildMediaUrl(item);
    this.visualizer.start();
    void this.mainAudio.play().catch(() => undefined);
    this.setAmbientFromColors(['#F5A623', '#8B5CF6']);
  }

  private stopVideoPlayback(): void {
    if (!this.mainVideo.paused) this.mainVideo.pause();
  }

  private stopAudioPlayback(): void {
    if (!this.mainAudio.paused) this.mainAudio.pause();
    this.visualizer.stop();
    this.vinylDisc.classList.remove('playing');
  }

  private stopActivePlayback(): void {
    this.stopVideoPlayback();
    this.stopAudioPlayback();
  }

  private preloadNeighbors(): void {
    const offsets = [-2, -1, 1, 2];
    for (const offset of offsets) {
      const idx = this.currentIndex + offset;
      if (idx < 0 || idx >= this.visibleItems.length) continue;
      const item = this.visibleItems[idx];
      if (item.kind !== 'image') continue;
      const url = buildMediaUrl(item);
      if (this.preloadedUrls.has(url)) continue;
      this.preloadedUrls.add(url);
      const loader = new Image();
      loader.decoding = 'async';
      loader.src = url;
      void loader.decode().catch(() => undefined);
    }
  }

  private renderFilmstrip(): void {
    this.filmObserver?.disconnect();
    this.filmObserver = new IntersectionObserver(
      (entries, obs) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const img = entry.target as HTMLImageElement;
          const src = img.dataset.src;
          if (src) {
            img.src = src;
            delete img.dataset.src;
          }
          obs.unobserve(img);
        }
      },
      { root: this.filmstripTrack, rootMargin: '0px 320px 0px 320px' },
    );

    const frag = document.createDocumentFragment();
    this.visibleItems.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.className = `film-item${idx === this.currentIndex ? ' active' : ''}`;
      btn.title = item.name;
      btn.dataset.index = String(idx);
      if (item.kind === 'image') {
        const img = document.createElement('img');
        img.decoding = 'async';
        img.dataset.src = buildThumbUrl(item);
        img.alt = item.name;
        this.filmObserver!.observe(img);
        btn.appendChild(img);
      } else {
        const badge = document.createElement('div');
        badge.className = `film-badge ${item.kind}`;
        badge.textContent = item.kind === 'video' ? `▶ ${item.extension.toUpperCase()}` : `♫ ${item.extension.toUpperCase()}`;
        btn.appendChild(badge);
      }
      btn.addEventListener('click', () => this.selectIndex(idx));
      frag.appendChild(btn);
    });
    this.filmstripTrack.replaceChildren(frag);
    this.syncActiveThumb();
  }

  private syncActiveThumb(): void {
    const children = this.filmstripTrack.children;
    for (let i = 0; i < children.length; i++) {
      const el = children[i] as HTMLElement;
      const isActive = i === this.currentIndex;
      el.classList.toggle('active', isActive);
      if (isActive) {
        el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    }
  }

  private renderGrid(): void {
    this.gridObserver?.disconnect();
    this.gridObserver = new IntersectionObserver(
      (entries, obs) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const img = entry.target as HTMLImageElement;
          const src = img.dataset.src;
          if (src) {
            img.src = src;
            delete img.dataset.src;
          }
          obs.unobserve(img);
        }
      },
      { root: this.gridContainer, rootMargin: '480px 0px 480px 0px' },
    );

    this.gridSummary.textContent = `${this.visibleItems.length} item${this.visibleItems.length === 1 ? '' : 's'}`;
    const frag = document.createDocumentFragment();
    this.visibleItems.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = `grid-card${idx === this.currentIndex ? ' active' : ''}`;
      if (item.kind === 'image') {
        const img = document.createElement('img');
        img.className = 'grid-thumb';
        img.decoding = 'async';
        img.dataset.src = buildThumbUrl(item);
        img.alt = item.name;
        this.gridObserver!.observe(img);
        card.appendChild(img);
      } else {
        const ph = document.createElement('div');
        ph.className = `grid-placeholder ${item.kind}`;
        ph.textContent = item.kind === 'video' ? `▶ VIDEO · ${item.extension.toUpperCase()}` : `♫ AUDIO · ${item.extension.toUpperCase()}`;
        card.appendChild(ph);
      }

      const cap = document.createElement('div');
      cap.className = 'grid-caption';
      const nameEl = document.createElement('span');
      nameEl.className = 'grid-name';
      nameEl.textContent = item.name;
      const sizeEl = document.createElement('span');
      sizeEl.className = 'grid-size mono';
      sizeEl.textContent = formatBytes(item.size);
      cap.append(nameEl, sizeEl);
      card.appendChild(cap);

      card.addEventListener('click', () => {
        this.viewMode = 'viewer';
        document.getElementById('btn-grid')!.classList.remove('active');
        this.selectIndex(idx);
      });
      frag.appendChild(card);
    });
    this.gridContainer.replaceChildren(frag);
  }

  private updateInspectorBase(item: MediaItem): void {
    document.getElementById('ins-name')!.textContent = item.name;
    document.getElementById('ins-path')!.textContent = item.path;
    document.getElementById('ins-format')!.textContent = item.extension.toUpperCase();
    document.getElementById('ins-size')!.textContent = formatBytes(item.size);
    document.getElementById('ins-date')!.textContent = formatDate(item.modifiedMs);
    document.getElementById('ins-dims')!.textContent = '—';
  }

  private renderPalette(colors: PaletteColor[]): void {
    this.currentPalette = colors;
    const container = document.getElementById('ins-palette')!;
    const section = document.getElementById('ins-palette-section')!;
    section.classList.toggle('hidden', colors.length === 0);
    container.replaceChildren();
    for (const swatch of colors) {
      const btn = document.createElement('button');
      btn.className = 'swatch-btn';
      btn.style.background = swatch.hex;
      btn.title = `Copy ${swatch.hex}`;
      btn.addEventListener('click', () => void this.copyTextWithToast(swatch.hex, `Copied ${swatch.hex}`));
      container.appendChild(btn);
    }
    if (colors.length >= 2) {
      this.setAmbientFromColors([colors[0].hex, colors[1].hex]);
    }
  }

  private setAmbientFromColors(hexes: [string, string]): void {
    this.ambientEl.style.background = `radial-gradient(circle at 28% 30%, ${hexes[0]}55, transparent 58%), radial-gradient(circle at 75% 70%, ${hexes[1]}44, transparent 58%)`;
  }

  private async executeAction(actionId: string): Promise<void> {
    const item = this.getCurrentItem();
    this.copyPopover.classList.add('hidden');

    switch (actionId) {
      case 'open-file': {
        const picked = await pickPathDialog(false);
        if (picked) await this.openTargetPath(picked);
        return;
      }
      case 'open-folder': {
        const picked = await pickPathDialog(true);
        if (picked) await this.openTargetPath(picked);
        return;
      }
      case 'zoom-in':
        this.viewport.zoomBy(1.25);
        return;
      case 'zoom-out':
        this.viewport.zoomBy(0.8);
        return;
      case 'zoom-fit':
        this.viewport.fitToWindow();
        return;
      case 'zoom-actual':
        this.viewport.zoomActualSize();
        return;
      case 'rotate-cw':
        this.viewport.rotate(90);
        return;
      case 'flip-h':
        this.viewport.flipHorizontal();
        return;
      case 'toggle-loupe': {
        const active = this.viewport.toggleLoupe();
        document.getElementById('btn-loupe')!.classList.toggle('active', active);
        this.showToast(active ? 'Pixel Loupe active — click to copy HEX' : 'Pixel Loupe off');
        return;
      }
      case 'toggle-slideshow':
        this.toggleSlideshow();
        return;
      case 'toggle-grid':
        this.viewMode = this.viewMode === 'grid' ? 'viewer' : 'grid';
        document.getElementById('btn-grid')!.classList.toggle('active', this.viewMode === 'grid');
        this.renderCurrentStage();
        return;
      case 'toggle-inspector':
        this.isInspectorOpen = !this.isInspectorOpen;
        this.inspectorEl.classList.toggle('hidden', !this.isInspectorOpen);
        document.getElementById('btn-inspector')!.classList.toggle('active', this.isInspectorOpen);
        return;
      case 'toggle-filmstrip':
        this.isFilmstripOpen = !this.isFilmstripOpen;
        this.renderCurrentStage();
        return;
      case 'toggle-ambient':
        this.isAmbientOn = !this.isAmbientOn;
        this.ambientEl.classList.toggle('off', !this.isAmbientOn);
        this.showToast(this.isAmbientOn ? 'Ambient glow enabled' : 'Ambient glow disabled');
        return;
      case 'toggle-fullscreen':
        await toggleFullscreenNative();
        return;
    }

    if (!item) {
      this.showToast('Open a media file first', 'err');
      return;
    }

    try {
      switch (actionId) {
        case 'copy-smart':
          if (item.kind === 'image') {
            await copyImageNative(item.path);
            this.showToast('Copied image to clipboard', 'ok');
          } else if (item.kind === 'video') {
            const png = captureVideoFramePng(this.mainVideo);
            if (!png) throw new Error('Video frame not ready');
            await copyPngBase64Native(png);
            this.showToast('Copied current video frame to clipboard', 'ok');
          } else {
            await copyFileNative(item.path);
            this.showToast('Copied audio file to clipboard', 'ok');
          }
          break;
        case 'copy-path':
          await this.copyTextWithToast(item.path, 'Copied full path');
          break;
        case 'copy-shell-path':
          await this.copyTextWithToast(shellQuotePath(item.path), 'Copied shell-quoted path');
          break;
        case 'copy-filename':
          await this.copyTextWithToast(item.name, 'Copied filename');
          break;
        case 'copy-dir':
          await this.copyTextWithToast(dirnameOf(item.path), 'Copied directory path');
          break;
        case 'copy-file-url':
          await this.copyTextWithToast(toFileUrl(item.path), 'Copied file:// URL');
          break;
        case 'copy-file':
          await copyFileNative(item.path);
          this.showToast('Copied file reference (paste in Finder)', 'ok');
          break;
        case 'copy-palette': {
          const hexes = this.currentPalette.map((c) => c.hex).join(', ');
          if (!hexes) {
            this.showToast('No palette extracted for this media', 'err');
            return;
          }
          await this.copyTextWithToast(hexes, `Copied palette: ${hexes}`);
          break;
        }
        case 'reveal-finder':
          await revealInFinderNative(item.path);
          this.showToast('Revealed in Finder', 'ok');
          break;
        case 'open-default':
          await openWithDefaultNative(item.path);
          break;
        case 'move-trash':
          await moveToTrashNative(item.path);
          this.allItems = this.allItems.filter((it) => it.path !== item.path);
          this.updateCounts();
          this.rebuildVisibleList(this.visibleItems[this.currentIndex + 1]?.path ?? null);
          this.showToast(`Moved "${item.name}" to Trash`, 'ok');
          break;
      }
    } catch (err) {
      this.showToast(`Action failed: ${String(err)}`, 'err');
    }
  }

  private async copyTextWithToast(text: string, message: string): Promise<void> {
    await copyTextNative(text);
    this.showToast(message, 'ok');
  }

  private toggleSlideshow(): void {
    const btn = document.getElementById('btn-slideshow')!;
    if (this.slideshowTimer !== null) {
      window.clearInterval(this.slideshowTimer);
      this.slideshowTimer = null;
      btn.classList.remove('active');
      this.showToast('Slideshow paused');
      return;
    }
    this.slideshowTimer = window.setInterval(() => this.selectIndex(this.currentIndex + 1), 3200);
    btn.classList.add('active');
    this.showToast('Slideshow started (3.2s)', 'ok');
  }

  private getCommands(): CommandAction[] {
    return [
      { id: 'copy-smart', label: 'Copy Image / Video Frame to Clipboard', category: 'Clipboard', shortcut: '⌘C', run: () => this.executeAction('copy-smart') },
      { id: 'copy-path', label: 'Copy Full POSIX Path', category: 'Clipboard', shortcut: '⌘⇧C', run: () => this.executeAction('copy-path') },
      { id: 'copy-file', label: 'Copy File Object (Finder Paste)', category: 'Clipboard', shortcut: '⌘⌥C', run: () => this.executeAction('copy-file') },
      { id: 'copy-shell-path', label: 'Copy Shell-Quoted Path', category: 'Clipboard', run: () => this.executeAction('copy-shell-path') },
      { id: 'copy-filename', label: 'Copy Filename Only', category: 'Clipboard', run: () => this.executeAction('copy-filename') },
      { id: 'copy-dir', label: 'Copy Parent Directory Path', category: 'Clipboard', run: () => this.executeAction('copy-dir') },
      { id: 'copy-file-url', label: 'Copy file:// URL', category: 'Clipboard', run: () => this.executeAction('copy-file-url') },
      { id: 'copy-palette', label: 'Copy Dominant Color Palette (HEX)', category: 'Color', run: () => this.executeAction('copy-palette') },
      { id: 'toggle-loupe', label: 'Toggle Pixel Loupe & Color Picker', category: 'View', shortcut: 'Z', run: () => this.executeAction('toggle-loupe') },
      { id: 'toggle-grid', label: 'Toggle Contact Sheet Grid', category: 'View', shortcut: 'G', run: () => this.executeAction('toggle-grid') },
      { id: 'toggle-inspector', label: 'Toggle Inspector Drawer', category: 'View', shortcut: 'I', run: () => this.executeAction('toggle-inspector') },
      { id: 'toggle-filmstrip', label: 'Toggle Bottom Filmstrip', category: 'View', shortcut: 'F', run: () => this.executeAction('toggle-filmstrip') },
      { id: 'toggle-ambient', label: 'Toggle Ambient Backdrop Glow', category: 'View', shortcut: 'A', run: () => this.executeAction('toggle-ambient') },
      { id: 'toggle-slideshow', label: 'Start / Stop Slideshow', category: 'Playback', shortcut: 'S', run: () => this.executeAction('toggle-slideshow') },
      { id: 'reveal-finder', label: 'Reveal in Finder', category: 'File', shortcut: '⌘R', run: () => this.executeAction('reveal-finder') },
      { id: 'open-file', label: 'Open File…', category: 'File', shortcut: '⌘O', run: () => this.executeAction('open-file') },
      { id: 'open-folder', label: 'Open Folder…', category: 'File', shortcut: '⌘⇧O', run: () => this.executeAction('open-folder') },
      { id: 'move-trash', label: 'Move Current File to Trash', category: 'File', shortcut: '⌘⌫', run: () => this.executeAction('move-trash') },
    ];
  }

  private openCommandPalette(): void {
    this.cmdModal.classList.remove('hidden');
    this.cmdInput.value = '';
    this.cmdSelectedIndex = 0;
    this.renderCommandList('');
    this.cmdInput.focus();
  }

  private renderCommandList(query: string): void {
    const q = query.trim().toLowerCase();
    this.filteredCommands = this.getCommands().filter(
      (cmd) => !q || cmd.label.toLowerCase().includes(q) || cmd.category.toLowerCase().includes(q),
    );
    this.cmdSelectedIndex = Math.min(this.cmdSelectedIndex, Math.max(0, this.filteredCommands.length - 1));
    const frag = document.createDocumentFragment();
    this.filteredCommands.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.className = `cmd-row${idx === this.cmdSelectedIndex ? ' selected' : ''}`;
      const left = document.createElement('span');
      left.innerHTML = `<span class="cmd-cat">${cmd.category}</span>${cmd.label}`;
      btn.appendChild(left);
      if (cmd.shortcut) {
        const kbd = document.createElement('kbd');
        kbd.textContent = cmd.shortcut;
        btn.appendChild(kbd);
      }
      btn.addEventListener('click', () => {
        this.cmdModal.classList.add('hidden');
        void cmd.run();
      });
      frag.appendChild(btn);
    });
    this.cmdList.replaceChildren(frag);
  }

  private showToast(message: string, kind: 'ok' | 'err' | 'info' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    this.toastContainer.appendChild(el);
    window.setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      window.setTimeout(() => el.remove(), 220);
    }, 2200);
  }

  private bindUI(): void {
    document.getElementById('btn-open')!.addEventListener('click', () => void this.executeAction('open-file'));
    document.getElementById('btn-open-folder')!.addEventListener('click', () => void this.executeAction('open-folder'));
    document.getElementById('btn-welcome-file')!.addEventListener('click', () => void this.executeAction('open-file'));
    document.getElementById('btn-welcome-folder')!.addEventListener('click', () => void this.executeAction('open-folder'));
    document.getElementById('title-pill')!.addEventListener('click', () => void this.executeAction('copy-path'));
    document.getElementById('btn-grid')!.addEventListener('click', () => void this.executeAction('toggle-grid'));
    document.getElementById('btn-inspector')!.addEventListener('click', () => void this.executeAction('toggle-inspector'));
    document.getElementById('btn-close-inspector')!.addEventListener('click', () => void this.executeAction('toggle-inspector'));
    document.getElementById('btn-palette-cmd')!.addEventListener('click', () => this.openCommandPalette());
    document.getElementById('btn-close-help')!.addEventListener('click', () => this.helpModal.classList.add('hidden'));
    this.zoomReadout.addEventListener('click', () => this.viewport.toggleFitActual());

    this.navPrev.addEventListener('click', () => this.selectIndex(this.currentIndex - 1));
    this.navNext.addEventListener('click', () => this.selectIndex(this.currentIndex + 1));

    const copyBtn = document.getElementById('btn-copy-menu')!;
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.copyPopover.classList.toggle('hidden');
    });
    document.addEventListener('click', () => this.copyPopover.classList.add('hidden'));

    document.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
      el.addEventListener('click', () => {
        const action = el.dataset.action;
        if (action) void this.executeAction(action);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterMode = (btn.dataset.filter as FilterMode) ?? 'all';
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this.rebuildVisibleList();
      });
    });

    this.searchInput.addEventListener('input', () => {
      this.searchQuery = this.searchInput.value;
      this.rebuildVisibleList();
    });

    this.sortSelect.addEventListener('change', () => {
      this.sortMode = this.sortSelect.value as SortMode;
      this.rebuildVisibleList();
    });

    this.cmdInput.addEventListener('input', () => this.renderCommandList(this.cmdInput.value));
    this.cmdModal.addEventListener('click', (e) => {
      if (e.target === this.cmdModal) this.cmdModal.classList.add('hidden');
    });
    this.helpModal.addEventListener('click', (e) => {
      if (e.target === this.helpModal) this.helpModal.classList.add('hidden');
    });
  }

  private bindMediaEvents(): void {
    this.mainImage.addEventListener('load', () => {
      document.getElementById('ins-dims')!.textContent = `${this.mainImage.naturalWidth} × ${this.mainImage.naturalHeight}`;
      this.zoomReadout.textContent = `${this.viewport.getEffectiveZoomPercent()}%`;
      this.renderPalette(extractColorPalette(this.mainImage, 5));
    });

    // Video controls
    const vPlay = document.getElementById('btn-video-play')!;
    const vTime = document.getElementById('video-time')!;
    const vSeek = document.getElementById('video-seek') as HTMLInputElement;
    const vVol = document.getElementById('video-vol') as HTMLInputElement;
    const vMute = document.getElementById('btn-video-mute')!;
    const vSpeed = document.getElementById('btn-video-speed')!;
    const vLoop = document.getElementById('btn-video-loop')!;

    const toggleVideoPlay = () => {
      if (this.mainVideo.paused) void this.mainVideo.play();
      else this.mainVideo.pause();
    };
    vPlay.addEventListener('click', toggleVideoPlay);
    this.mainVideo.addEventListener('click', toggleVideoPlay);
    this.mainVideo.addEventListener('play', () => (vPlay.textContent = '⏸'));
    this.mainVideo.addEventListener('pause', () => (vPlay.textContent = '▶'));
    this.mainVideo.addEventListener('loadedmetadata', () => {
      document.getElementById('ins-dims')!.textContent = `${this.mainVideo.videoWidth}×${this.mainVideo.videoHeight} · ${formatDuration(this.mainVideo.duration)}`;
    });
    this.mainVideo.addEventListener('timeupdate', () => {
      const dur = this.mainVideo.duration || 0;
      vTime.textContent = `${formatDuration(this.mainVideo.currentTime)} / ${formatDuration(dur)}`;
      if (dur > 0) vSeek.value = String(Math.round((this.mainVideo.currentTime / dur) * 1000));
    });
    vSeek.addEventListener('input', () => {
      if (this.mainVideo.duration) {
        this.mainVideo.currentTime = (Number(vSeek.value) / 1000) * this.mainVideo.duration;
      }
    });
    vVol.addEventListener('input', () => {
      this.mainVideo.volume = Number(vVol.value);
      this.mainVideo.muted = this.mainVideo.volume === 0;
    });
    vMute.addEventListener('click', () => {
      this.mainVideo.muted = !this.mainVideo.muted;
      vMute.textContent = this.mainVideo.muted ? '🔇' : '🔊';
    });
    vSpeed.addEventListener('click', () => {
      this.speedIndex = (this.speedIndex + 1) % PLAYBACK_SPEEDS.length;
      const spd = PLAYBACK_SPEEDS[this.speedIndex];
      this.mainVideo.playbackRate = spd;
      vSpeed.textContent = `${spd.toFixed(spd % 1 === 0 ? 1 : 2)}×`;
    });
    vLoop.addEventListener('click', () => {
      this.mainVideo.loop = !this.mainVideo.loop;
      vLoop.classList.toggle('active', this.mainVideo.loop);
    });
    document.getElementById('btn-video-snap')!.addEventListener('click', () => void this.executeAction('copy-smart'));
    document.getElementById('btn-video-pip')!.addEventListener('click', () => {
      if (document.pictureInPictureElement) {
        void document.exitPictureInPicture();
      } else if (this.mainVideo.requestPictureInPicture) {
        void this.mainVideo.requestPictureInPicture();
      }
    });

    // Audio controls
    const aPlay = document.getElementById('btn-audio-play')!;
    const aTime = document.getElementById('audio-time')!;
    const aSeek = document.getElementById('audio-seek') as HTMLInputElement;
    const aVol = document.getElementById('audio-vol') as HTMLInputElement;
    const aViz = document.getElementById('btn-audio-viz')!;
    const aLoop = document.getElementById('btn-audio-loop')!;

    aPlay.addEventListener('click', () => {
      if (this.mainAudio.paused) void this.mainAudio.play();
      else this.mainAudio.pause();
    });
    document.getElementById('btn-audio-prev')!.addEventListener('click', () => this.selectIndex(this.currentIndex - 1));
    document.getElementById('btn-audio-next')!.addEventListener('click', () => this.selectIndex(this.currentIndex + 1));
    this.mainAudio.addEventListener('play', () => {
      aPlay.textContent = '⏸';
      this.vinylDisc.classList.add('playing');
      this.visualizer.start();
    });
    this.mainAudio.addEventListener('pause', () => {
      aPlay.textContent = '▶';
      this.vinylDisc.classList.remove('playing');
    });
    this.mainAudio.addEventListener('loadedmetadata', () => {
      document.getElementById('ins-dims')!.textContent = formatDuration(this.mainAudio.duration);
    });
    this.mainAudio.addEventListener('timeupdate', () => {
      const dur = this.mainAudio.duration || 0;
      aTime.textContent = `${formatDuration(this.mainAudio.currentTime)} / ${formatDuration(dur)}`;
      if (dur > 0) aSeek.value = String(Math.round((this.mainAudio.currentTime / dur) * 1000));
    });
    aSeek.addEventListener('input', () => {
      if (this.mainAudio.duration) {
        this.mainAudio.currentTime = (Number(aSeek.value) / 1000) * this.mainAudio.duration;
      }
    });
    aVol.addEventListener('input', () => {
      this.mainAudio.volume = Number(aVol.value);
    });
    aViz.addEventListener('click', () => {
      const mode = this.visualizer.cycleMode();
      aViz.textContent = mode.toUpperCase();
    });
    aLoop.addEventListener('click', () => {
      this.mainAudio.loop = !this.mainAudio.loop;
      aLoop.classList.toggle('active', this.mainAudio.loop);
    });
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const meta = e.metaKey || e.ctrlKey;
      const inInput = document.activeElement?.tagName === 'INPUT';

      if (!this.cmdModal.classList.contains('hidden')) {
        if (e.key === 'Escape') {
          this.cmdModal.classList.add('hidden');
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          this.cmdSelectedIndex = (this.cmdSelectedIndex + 1) % Math.max(1, this.filteredCommands.length);
          this.renderCommandList(this.cmdInput.value);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          this.cmdSelectedIndex = (this.cmdSelectedIndex - 1 + this.filteredCommands.length) % Math.max(1, this.filteredCommands.length);
          this.renderCommandList(this.cmdInput.value);
        } else if (e.key === 'Enter' && this.filteredCommands[this.cmdSelectedIndex]) {
          e.preventDefault();
          const cmd = this.filteredCommands[this.cmdSelectedIndex];
          this.cmdModal.classList.add('hidden');
          void cmd.run();
        }
        return;
      }

      if (e.key === 'Escape') {
        this.helpModal.classList.add('hidden');
        this.copyPopover.classList.add('hidden');
        if (inInput) (document.activeElement as HTMLElement).blur();
        return;
      }

      if (meta && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.openCommandPalette();
        return;
      }
      if (meta && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void this.executeAction(e.shiftKey ? 'open-folder' : 'open-file');
        return;
      }
      if (meta && e.key.toLowerCase() === 'c' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) void this.executeAction('copy-path');
        else if (e.altKey) void this.executeAction('copy-file');
        else void this.executeAction('copy-smart');
        return;
      }
      if (meta && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void this.executeAction('reveal-finder');
        return;
      }
      if (meta && e.key === 'Backspace' && !inInput) {
        e.preventDefault();
        void this.executeAction('move-trash');
        return;
      }

      if (inInput) return;

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          this.selectIndex(this.currentIndex - 1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          this.selectIndex(this.currentIndex + 1);
          break;
        case ' ': {
          const item = this.getCurrentItem();
          if (item?.kind === 'video') {
            e.preventDefault();
            if (this.mainVideo.paused) void this.mainVideo.play();
            else this.mainVideo.pause();
          } else if (item?.kind === 'audio') {
            e.preventDefault();
            if (this.mainAudio.paused) void this.mainAudio.play();
            else this.mainAudio.pause();
          }
          break;
        }
        case '/':
          e.preventDefault();
          this.searchInput.focus();
          break;
        case '?':
          this.helpModal.classList.toggle('hidden');
          break;
        case 'g':
        case 'G':
          void this.executeAction('toggle-grid');
          break;
        case 'i':
        case 'I':
          void this.executeAction('toggle-inspector');
          break;
        case 'f':
        case 'F':
          void this.executeAction('toggle-filmstrip');
          break;
        case 'a':
        case 'A':
          void this.executeAction('toggle-ambient');
          break;
        case 'z':
        case 'Z':
          void this.executeAction('toggle-loupe');
          break;
        case 's':
        case 'S':
          void this.executeAction('toggle-slideshow');
          break;
        case 'r':
        case 'R':
          void this.executeAction('rotate-cw');
          break;
        case 'h':
        case 'H':
          void this.executeAction('flip-h');
          break;
        case '0':
          void this.executeAction('zoom-fit');
          break;
        case '1':
          void this.executeAction('zoom-actual');
          break;
        case '+':
        case '=':
          void this.executeAction('zoom-in');
          break;
        case '-':
          void this.executeAction('zoom-out');
          break;
        case 'Enter':
          void this.executeAction('toggle-fullscreen');
          break;
      }
    });
  }
}

const app = new VeloxApp();
void app.bootstrap();
