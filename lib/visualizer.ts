import type { FrameBands } from "./audio";

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type VisualizerOptions = {
  width: number;
  height: number;
  title: string;
  watermark: boolean;
  barColor?: string;
  bgColorTop?: string;
  bgColorBottom?: string;
};

/** Draws one animated-bars frame: gradient background, mirrored bars, title, watermark. */
export function drawFrame(ctx: Ctx2D, bands: FrameBands, opts: VisualizerOptions): void {
  const { width, height, title, watermark } = opts;

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, opts.bgColorTop ?? "#0f0c29");
  grad.addColorStop(1, opts.bgColorBottom ?? "#302b63");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const barCount = bands.length;
  const gap = width * 0.006;
  const barWidth = (width - gap * (barCount - 1)) / barCount;
  const centerY = height / 2;
  const maxBarHeight = height * 0.32;

  ctx.fillStyle = opts.barColor ?? "#7dd3fc";
  for (let i = 0; i < barCount; i++) {
    const h = Math.max(height * 0.004, bands[i] * maxBarHeight);
    const x = i * (barWidth + gap);
    const radius = Math.min(barWidth / 2, 6);
    drawRoundedBar(ctx, x, centerY - h, barWidth, h * 2, radius);
  }

  if (title) {
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.font = `600 ${Math.round(width * 0.055)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(title, width / 2, height * 0.82, width * 0.86);
  }

  if (watermark) {
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = `500 ${Math.round(width * 0.03)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("made with NeusicWave", width / 2, height * 0.95);
  }
}

function drawRoundedBar(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
  ctx.fill();
}

/** Draws a static min/max peak waveform — used as the initial preview right after decode. */
export function drawStaticWaveform(
  ctx: Ctx2D,
  audioBuffer: AudioBuffer,
  opts: { width: number; height: number }
): void {
  const { width, height } = opts;
  ctx.fillStyle = "#0f0c29";
  ctx.fillRect(0, 0, width, height);

  const data = audioBuffer.getChannelData(0);
  const samplesPerPixel = Math.max(1, Math.floor(data.length / width));
  const mid = height / 2;
  ctx.strokeStyle = "#7dd3fc";
  ctx.lineWidth = 1;

  for (let x = 0; x < width; x++) {
    let min = 1;
    let max = -1;
    const start = x * samplesPerPixel;
    for (let i = 0; i < samplesPerPixel; i++) {
      const v = data[start + i];
      if (v === undefined) break;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    ctx.beginPath();
    ctx.moveTo(x + 0.5, mid + min * mid * 0.9);
    ctx.lineTo(x + 0.5, mid + max * mid * 0.9);
    ctx.stroke();
  }
}
