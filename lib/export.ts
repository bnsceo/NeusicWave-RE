import {
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  BufferTarget,
  CanvasSource,
  AudioBufferSource,
  Quality,
  canEncode,
  type VideoCodec,
  type AudioCodec,
} from "mediabunny";
import { drawFrame, type VisualizerOptions } from "./visualizer";
import type { FrameBands } from "./audio";

export type ExportParams = {
  frames: FrameBands[];
  audioBuffer: AudioBuffer;
  fps: number;
  width: number;
  height: number;
  visualizerOptions: Omit<VisualizerOptions, "width" | "height">;
  onProgress?: (fraction: number) => void;
};

export type ExportResult = {
  blob: Blob;
  /** File extension (including the dot) matching the container actually produced. */
  extension: string;
};

// H.264/MP4 is what every social platform expects and is what the vast majority of
// real browsers (Chrome, Edge, Safari) support. Some Chromium builds ship without
// proprietary codecs, so we fall back to an equally valid open-codec container.
const VIDEO_CANDIDATES: { codec: VideoCodec; container: "mp4" | "webm" }[] = [
  { codec: "avc", container: "mp4" },
  { codec: "vp9", container: "webm" },
  { codec: "av1", container: "webm" },
];

async function pickVideoCodec(): Promise<{ codec: VideoCodec; container: "mp4" | "webm" }> {
  for (const candidate of VIDEO_CANDIDATES) {
    if (await canEncode(candidate.codec)) return candidate;
  }
  throw new Error(
    "This browser can't encode video (no supported codec found). Please try a recent Chrome, Edge, Firefox, or Safari."
  );
}

async function pickAudioCodec(container: "mp4" | "webm"): Promise<AudioCodec> {
  const preferred: AudioCodec = container === "mp4" ? "aac" : "opus";
  if (await canEncode(preferred)) return preferred;
  return "pcm-s16";
}

/**
 * Renders the visualizer frame-by-frame into an offscreen canvas and encodes it,
 * together with the trimmed audio, directly to video via WebCodecs/Mediabunny.
 * Runs fully offline — not tied to real-time playback speed. Prefers MP4/H.264/AAC
 * (universally accepted by social platforms) and falls back to WebM/VP9/Opus on
 * browsers that lack proprietary codec support.
 */
export async function exportVideo(params: ExportParams): Promise<ExportResult> {
  const { frames, audioBuffer, fps, width, height, visualizerOptions, onProgress } = params;

  if (typeof VideoEncoder === "undefined") {
    throw new Error(
      "This browser can't encode video (WebCodecs unsupported). Please use a recent Chrome, Edge, Firefox, or Safari."
    );
  }

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create a 2D canvas context.");

  const { codec: videoCodec, container } = await pickVideoCodec();
  const audioCodec = await pickAudioCodec(container);

  const target = new BufferTarget();
  const output = new Output({
    format: container === "mp4" ? new Mp4OutputFormat() : new WebMOutputFormat(),
    target,
  });

  const videoSource = new CanvasSource(canvas, {
    codec: videoCodec,
    quality: new Quality("high"),
  });
  output.addVideoTrack(videoSource, { frameRate: fps });

  const audioSource = new AudioBufferSource(
    audioCodec === "pcm-s16" ? { codec: "pcm-s16" } : { codec: audioCodec, quality: new Quality("high") }
  );
  output.addAudioTrack(audioSource);

  await output.start();

  const totalFrames = frames.length;
  for (let f = 0; f < totalFrames; f++) {
    drawFrame(ctx, frames[f], { ...visualizerOptions, width, height });
    await videoSource.add(f / fps, 1 / fps);
    onProgress?.(((f + 1) / (totalFrames + 1)) * 0.9);
  }
  videoSource.close();

  await audioSource.add(audioBuffer);
  audioSource.close();
  onProgress?.(0.95);

  await output.finalize();
  onProgress?.(1);

  if (!target.buffer) throw new Error("Export finished with no output data.");

  const extension = container === "mp4" ? ".mp4" : ".webm";
  const mimeType = container === "mp4" ? "video/mp4" : "video/webm";
  return { blob: new Blob([target.buffer], { type: mimeType }), extension };
}
