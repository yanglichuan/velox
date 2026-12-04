import type { AudioVisualizerMode } from './types';

/**
 * Real-time 60fps Web Audio API visualizer supporting Optical Ring, Precision Bars, and Wave modes.
 */
export class AudioVisualizer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private audioEl: HTMLAudioElement;
  private vinylEl: HTMLElement;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));
  private waveData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private peaks: Float32Array = new Float32Array(64);
  private mode: AudioVisualizerMode = 'ring';
  private rafId: number | null = null;
  private phase = 0;

  constructor(canvas: HTMLCanvasElement, audioEl: HTMLAudioElement, vinylEl: HTMLElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audioEl = audioEl;
    this.vinylEl = vinylEl;
  }

  public cycleMode(): AudioVisualizerMode {
    const order: AudioVisualizerMode[] = ['ring', 'bars', 'wave'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    this.vinylEl.classList.toggle('hidden', this.mode !== 'ring');
    return this.mode;
  }

  public getMode(): AudioVisualizerMode {
    return this.mode;
  }

  public start(): void {
    this.ensureAudioGraph();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    this.vinylEl.classList.toggle('hidden', this.mode !== 'ring');
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.renderFrame);
    }
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private ensureAudioGraph(): void {
    if (this.audioCtx) return;
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(this.audioEl);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      source.connect(analyser);
      analyser.connect(ctx.destination);

      this.audioCtx = ctx;
      this.analyser = analyser;
      this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.waveData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      this.peaks = new Float32Array(analyser.frequencyBinCount);
    } catch {
      // Fallback to synthetic idle animation if Web Audio cannot attach
    }
  }

  private renderFrame = (): void => {
    this.rafId = requestAnimationFrame(this.renderFrame);
    const ctx = this.ctx;
    if (!ctx) return;

    const { width, height } = this.canvas;
    ctx.clearRect(0, 0, width, height);
    this.phase += this.audioEl.paused ? 0.012 : 0.032;

    if (this.analyser && !this.audioEl.paused) {
      this.analyser.getByteFrequencyData(this.freqData);
      this.analyser.getByteTimeDomainData(this.waveData);
    } else {
      this.fillIdleData();
    }

    if (this.mode === 'ring') {
      this.drawOpticalRing(ctx, width, height);
    } else if (this.mode === 'bars') {
      this.drawSpectrumBars(ctx, width, height);
    } else {
      this.drawOscilloscope(ctx, width, height);
    }
  };

  private fillIdleData(): void {
    for (let i = 0; i < this.freqData.length; i++) {
      const wave = Math.sin(this.phase * 1.4 + i * 0.25) * 0.5 + 0.5;
      this.freqData[i] = Math.round(14 + wave * 24);
    }
    for (let i = 0; i < this.waveData.length; i++) {
      this.waveData[i] = Math.round(128 + Math.sin(this.phase * 2 + i * 0.08) * 14);
    }
  }

  private drawOpticalRing(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const cx = w / 2;
    const cy = h / 2;
    const baseR = 96;
    const bars = 72;

    ctx.save();
    for (let i = 0; i < bars; i++) {
      const bin = Math.floor((i / bars) * (this.freqData.length * 0.65));
      const amp = this.freqData[bin] / 255;
      const len = 10 + amp * 68;
      const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
      const x1 = cx + Math.cos(angle) * baseR;
      const y1 = cy + Math.sin(angle) * baseR;
      const x2 = cx + Math.cos(angle) * (baseR + len);
      const y2 = cy + Math.sin(angle) * (baseR + len);

      const mix = i / bars;
      ctx.strokeStyle = mix < 0.5 ? `rgba(245, 166, 35, ${0.45 + amp * 0.55})` : `rgba(56, 189, 248, ${0.45 + amp * 0.55})`;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSpectrumBars(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const count = 48;
    const gap = 6;
    const barW = (w - 80 - gap * (count - 1)) / count;
    const startX = 40;
    const baseline = h - 36;
    const maxH = h - 76;

    const grad = ctx.createLinearGradient(0, baseline - maxH, 0, baseline);
    grad.addColorStop(0, '#38BDF8');
    grad.addColorStop(0.55, '#F5A623');
    grad.addColorStop(1, 'rgba(245, 166, 35, 0.25)');

    for (let i = 0; i < count; i++) {
      const amp = this.freqData[i] / 255;
      const barH = Math.max(4, amp * maxH);
      this.peaks[i] = Math.max(barH, (this.peaks[i] || 0) - 1.4);

      const x = startX + i * (barW + gap);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, baseline - barH, barW, barH, 3);
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(x, baseline - this.peaks[i] - 4, barW, 2);
    }
  }

  private drawOscilloscope(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#F5A623');
    grad.addColorStop(0.5, '#F8FAFC');
    grad.addColorStop(1, '#38BDF8');

    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = grad;
    ctx.shadowColor = 'rgba(56, 189, 248, 0.45)';
    ctx.shadowBlur = 12;
    ctx.beginPath();

    const step = w / (this.waveData.length - 1);
    for (let i = 0; i < this.waveData.length; i++) {
      const norm = (this.waveData[i] - 128) / 128;
      const x = i * step;
      const y = h / 2 + norm * (h * 0.36);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}
