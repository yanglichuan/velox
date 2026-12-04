import { rgbToHex } from './utils';

const MIN_SCALE = 0.08;
const MAX_SCALE = 16;
const LERP_FACTOR = 0.24;
const EPSILON = 0.0008;

export interface ViewportCallbacks {
  onZoomChange: (zoomPercent: number) => void;
  onColorPick: (hex: string) => void;
}

/**
 * 120fps spring-damped pan/zoom/rotate/flip image viewport with integrated 4x Pixel Loupe.
 */
export class ImageViewport {
  private container: HTMLElement;
  private img: HTMLImageElement;
  private loupeEl: HTMLElement;
  private loupeCanvas: HTMLCanvasElement;
  private loupeHexEl: HTMLElement;
  private callbacks: ViewportCallbacks;

  private currentScale = 1;
  private targetScale = 1;
  private currentX = 0;
  private targetX = 0;
  private currentY = 0;
  private targetY = 0;
  private rotation = 0;
  private flipX = 1;
  private flipY = 1;

  private isDragging = false;
  private isLoupeActive = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private originX = 0;
  private originY = 0;
  private rafId: number | null = null;
  private lastLoupeHex = '#000000';
  private sampleCanvas: HTMLCanvasElement;
  private sampleCtx: CanvasRenderingContext2D | null;
  private sampleReadySrc = '';

  constructor(
    container: HTMLElement,
    img: HTMLImageElement,
    loupeEl: HTMLElement,
    loupeCanvas: HTMLCanvasElement,
    loupeHexEl: HTMLElement,
    callbacks: ViewportCallbacks,
  ) {
    this.container = container;
    this.img = img;
    this.loupeEl = loupeEl;
    this.loupeCanvas = loupeCanvas;
    this.loupeHexEl = loupeHexEl;
    this.callbacks = callbacks;

    this.sampleCanvas = document.createElement('canvas');
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });

    this.bindEvents();
  }

  public reset(): void {
    this.currentScale = 1;
    this.targetScale = 1;
    this.currentX = 0;
    this.targetX = 0;
    this.currentY = 0;
    this.targetY = 0;
    this.rotation = 0;
    this.flipX = 1;
    this.flipY = 1;
    this.sampleReadySrc = '';
    this.applyTransformImmediate();
    this.emitZoom();
  }

  public fitToWindow(): void {
    this.targetScale = 1;
    this.targetX = 0;
    this.targetY = 0;
    this.scheduleFrame();
  }

  public zoomActualSize(): void {
    const baseScale = this.computeFitScale();
    if (baseScale <= 0) return;
    this.targetScale = clamp(1 / baseScale, MIN_SCALE, MAX_SCALE);
    this.targetX = 0;
    this.targetY = 0;
    this.scheduleFrame();
  }

  public toggleFitActual(): void {
    const actualScale = 1 / Math.max(this.computeFitScale(), 0.01);
    if (Math.abs(this.targetScale - 1) < 0.08 && Math.abs(actualScale - 1) > 0.12) {
      this.zoomActualSize();
    } else {
      this.fitToWindow();
    }
  }

  public zoomBy(factor: number, clientX?: number, clientY?: number): void {
    const nextScale = clamp(this.targetScale * factor, MIN_SCALE, MAX_SCALE);
    if (clientX !== undefined && clientY !== undefined) {
      const rect = this.container.getBoundingClientRect();
      const cx = clientX - rect.left - rect.width / 2;
      const cy = clientY - rect.top - rect.height / 2;
      const ratio = nextScale / this.targetScale;
      this.targetX = cx - (cx - this.targetX) * ratio;
      this.targetY = cy - (cy - this.targetY) * ratio;
    }
    this.targetScale = nextScale;
    if (Math.abs(this.targetScale - 1) < 0.02) {
      this.targetScale = 1;
      this.targetX = 0;
      this.targetY = 0;
    }
    this.scheduleFrame();
  }

  public rotate(deltaDeg: number): void {
    this.rotation = (this.rotation + deltaDeg) % 360;
    this.applyTransformImmediate();
  }

  public flipHorizontal(): void {
    this.flipX *= -1;
    this.applyTransformImmediate();
  }

  public flipVertical(): void {
    this.flipY *= -1;
    this.applyTransformImmediate();
  }

  public toggleLoupe(force?: boolean): boolean {
    this.isLoupeActive = force !== undefined ? force : !this.isLoupeActive;
    this.loupeEl.classList.toggle('hidden', !this.isLoupeActive);
    this.container.classList.toggle('loupe-cursor', this.isLoupeActive);
    if (this.isLoupeActive) {
      this.prepareSampleCanvas();
    }
    return this.isLoupeActive;
  }

  public getLoupeActive(): boolean {
    return this.isLoupeActive;
  }

  public getEffectiveZoomPercent(): number {
    return Math.round(this.computeFitScale() * this.targetScale * 100);
  }

  private computeFitScale(): number {
    if (!this.img.naturalWidth || !this.img.naturalHeight) return 1;
    const rect = this.container.getBoundingClientRect();
    const padW = Math.max(rect.width - 48, 120);
    const padH = Math.max(rect.height - 108, 120);
    return Math.min(padW / this.img.naturalWidth, padH / this.img.naturalHeight, 1);
  }

  private bindEvents(): void {
    this.container.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
          const intensity = e.ctrlKey ? 0.012 : 0.0022;
          const factor = Math.exp(-e.deltaY * intensity);
          this.zoomBy(factor, e.clientX, e.clientY);
        }
      },
      { passive: false },
    );

    this.container.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (this.isLoupeActive) {
        this.callbacks.onColorPick(this.lastLoupeHex);
        return;
      }
      if (this.targetScale <= 1.01) return;
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.originX = this.targetX;
      this.originY = this.targetY;
      this.container.setPointerCapture(e.pointerId);
      this.container.classList.add('grabbing');
    });

    this.container.addEventListener('pointermove', (e) => {
      if (this.isLoupeActive) {
        this.updateLoupe(e.clientX, e.clientY);
        return;
      }
      if (!this.isDragging) return;
      this.targetX = this.originX + (e.clientX - this.dragStartX);
      this.targetY = this.originY + (e.clientY - this.dragStartY);
      this.scheduleFrame();
    });

    const endDrag = () => {
      this.isDragging = false;
      this.container.classList.remove('grabbing');
    };
    this.container.addEventListener('pointerup', endDrag);
    this.container.addEventListener('pointercancel', endDrag);

    this.container.addEventListener('dblclick', (e) => {
      if (this.isLoupeActive) return;
      e.preventDefault();
      this.toggleFitActual();
    });
  }

  private scheduleFrame(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (): void => {
    this.rafId = null;
    this.currentScale += (this.targetScale - this.currentScale) * LERP_FACTOR;
    this.currentX += (this.targetX - this.currentX) * LERP_FACTOR;
    this.currentY += (this.targetY - this.currentY) * LERP_FACTOR;

    const settled =
      Math.abs(this.targetScale - this.currentScale) < EPSILON &&
      Math.abs(this.targetX - this.currentX) < 0.25 &&
      Math.abs(this.targetY - this.currentY) < 0.25;

    if (settled) {
      this.currentScale = this.targetScale;
      this.currentX = this.targetX;
      this.currentY = this.targetY;
    }

    this.applyTransformImmediate();
    this.emitZoom();

    if (!settled) {
      this.scheduleFrame();
    }
  };

  private applyTransformImmediate(): void {
    this.img.style.transform = `translate3d(${this.currentX.toFixed(2)}px, ${this.currentY.toFixed(2)}px, 0) scale(${this.currentScale.toFixed(4)}) rotate(${this.rotation}deg) scale(${this.flipX}, ${this.flipY})`;
    this.container.classList.toggle('can-pan', this.targetScale > 1.01 && !this.isLoupeActive);
  }

  private emitZoom(): void {
    this.callbacks.onZoomChange(this.getEffectiveZoomPercent());
  }

  private prepareSampleCanvas(): void {
    if (!this.sampleCtx || !this.img.naturalWidth || !this.img.naturalHeight) return;
    if (this.sampleReadySrc === this.img.src) return;
    this.sampleCanvas.width = this.img.naturalWidth;
    this.sampleCanvas.height = this.img.naturalHeight;
    try {
      this.sampleCtx.drawImage(this.img, 0, 0);
      this.sampleReadySrc = this.img.src;
    } catch {
      this.sampleReadySrc = '';
    }
  }

  private updateLoupe(clientX: number, clientY: number): void {
    const stageRect = this.container.getBoundingClientRect();
    const imgRect = this.img.getBoundingClientRect();
    const relX = clientX - stageRect.left;
    const relY = clientY - stageRect.top;
    this.loupeEl.style.transform = `translate3d(${relX - 72}px, ${relY - 72}px, 0)`;

    if (!this.sampleCtx || this.sampleReadySrc !== this.img.src) {
      this.prepareSampleCanvas();
    }
    if (!this.sampleCtx || !imgRect.width || !imgRect.height) return;

    const u = (clientX - imgRect.left) / imgRect.width;
    const v = (clientY - imgRect.top) / imgRect.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;

    const natX = Math.floor(u * this.img.naturalWidth);
    const natY = Math.floor(v * this.img.naturalHeight);
    const lctx = this.loupeCanvas.getContext('2d');
    if (!lctx) return;

    const patch = 36;
    lctx.imageSmoothingEnabled = false;
    lctx.clearRect(0, 0, 144, 144);
    lctx.drawImage(
      this.sampleCanvas,
      natX - patch / 2,
      natY - patch / 2,
      patch,
      patch,
      0,
      0,
      144,
      144,
    );

    try {
      const pixel = this.sampleCtx.getImageData(natX, natY, 1, 1).data;
      this.lastLoupeHex = rgbToHex(pixel[0], pixel[1], pixel[2]);
      this.loupeHexEl.textContent = this.lastLoupeHex;
      this.loupeHexEl.style.borderColor = this.lastLoupeHex;
    } catch {
      // Cross-origin or empty canvas safeguard
    }
  }
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}
