import { fft, hannWindow, computeLogGroupEdges } from "./fft";

export type FrameBands = Float32Array;

export type DecodedAudio = {
  audioBuffer: AudioBuffer;
  duration: number;
};

/** Decodes an uploaded audio file into a full in-memory AudioBuffer via the Web Audio API. */
export async function decodeAudioFile(file: File): Promise<DecodedAudio> {
  const arrayBuffer = await file.arrayBuffer();
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    return { audioBuffer, duration: audioBuffer.duration };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** Extracts a sub-range of an AudioBuffer as a new, independent AudioBuffer. */
export function sliceAudioBuffer(
  buffer: AudioBuffer,
  startTime: number,
  duration: number
): AudioBuffer {
  const sampleRate = buffer.sampleRate;
  const startSample = Math.max(0, Math.floor(startTime * sampleRate));
  const frameCount = Math.max(1, Math.floor(duration * sampleRate));
  const out = new AudioBuffer({
    numberOfChannels: buffer.numberOfChannels,
    length: frameCount,
    sampleRate,
  });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0; i < frameCount; i++) {
      const s = startSample + i;
      dst[i] = s < src.length ? src[s] : 0;
    }
  }
  return out;
}

export type PrecomputeOptions = {
  fps: number;
  barCount: number;
  fftSize: number;
  /** Offset (seconds) into the buffer at which frame 0 is centered. */
  startTime: number;
  /** How many seconds of frames to produce. */
  duration: number;
};

/**
 * Deterministically computes one frequency-band array per output frame, offline
 * (no realtime playback dependency). This is what drives the exported video, so
 * export timing/output is fully reproducible regardless of encoder speed.
 */
export function precomputeFrameBands(
  audioBuffer: AudioBuffer,
  opts: PrecomputeOptions
): FrameBands[] {
  const { fps, barCount, fftSize, startTime, duration } = opts;
  const sampleRate = audioBuffer.sampleRate;
  const numCh = audioBuffer.numberOfChannels;

  const channels: Float32Array[] = [];
  for (let c = 0; c < numCh; c++) channels.push(audioBuffer.getChannelData(c));

  const window = hannWindow(fftSize);
  const halfSize = fftSize / 2;
  const groupEdges = computeLogGroupEdges(halfSize, barCount);

  const totalFrames = Math.max(1, Math.ceil(duration * fps));
  const frames: FrameBands[] = new Array(totalFrames);

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let f = 0; f < totalFrames; f++) {
    const centerTime = startTime + f / fps;
    const centerSample = Math.floor(centerTime * sampleRate);
    const startSample = centerSample - (fftSize >> 1);

    re.fill(0);
    im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      const s = startSample + i;
      let v = 0;
      if (s >= 0) {
        for (let c = 0; c < numCh; c++) {
          const data = channels[c];
          if (s < data.length) v += data[s];
        }
        v /= numCh;
      }
      re[i] = v * window[i];
    }

    fft(re, im);

    const bands = new Float32Array(barCount);
    for (let b = 0; b < barCount; b++) {
      const lo = groupEdges[b];
      const hi = groupEdges[b + 1];
      let sum = 0;
      let count = 0;
      for (let k = lo; k < hi; k++) {
        sum += Math.hypot(re[k], im[k]);
        count++;
      }
      bands[b] = count > 0 ? sum / count : 0;
    }
    frames[f] = bands;
  }

  // Normalize across the whole clip so bar heights are visually consistent.
  let maxVal = 0;
  for (const bands of frames) {
    for (const v of bands) if (v > maxVal) maxVal = v;
  }
  if (maxVal <= 0) maxVal = 1;
  for (const bands of frames) {
    for (let i = 0; i < bands.length; i++) bands[i] = Math.min(1, bands[i] / maxVal);
  }

  return frames;
}

export { computeLogGroupEdges };
