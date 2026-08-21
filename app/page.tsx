"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { decodeAudioFile, sliceAudioBuffer, precomputeFrameBands, computeLogGroupEdges } from "@/lib/audio";
import { drawFrame, drawStaticWaveform } from "@/lib/visualizer";
import { exportVideo } from "@/lib/export";
import { isUnlocked, redeemLicenseKey } from "@/lib/license";
import {
  EXPORT_WIDTH,
  EXPORT_HEIGHT,
  EXPORT_FPS,
  FFT_SIZE,
  BAR_COUNT,
  MAX_EXPORT_SECONDS,
  MAX_UPLOAD_SECONDS,
  DEFAULT_CLIP_SECONDS,
} from "@/lib/constants";

type Stage = "idle" | "decoding" | "ready" | "exporting" | "done" | "error";

const PREVIEW_WIDTH = 270;
const PREVIEW_HEIGHT = 480;

export default function Home() {
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [startTime, setStartTime] = useState(0);
  const [clipDuration, setClipDuration] = useState(DEFAULT_CLIP_SECONDS);
  const [unlocked, setUnlocked] = useState(false);
  const [licenseInput, setLicenseInput] = useState("");
  const [licenseMsg, setLicenseMsg] = useState<string | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadExt, setDownloadExt] = useState(".mp4");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const groupEdgesRef = useRef<number[] | null>(null);

  useEffect(() => {
    // Reads a browser-only persisted flag; safe to set once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnlocked(isUnlocked());
  }, []);

  // Draw a static waveform the moment audio is decoded, before playback starts.
  useEffect(() => {
    if (!audioBuffer || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    drawStaticWaveform(ctx, audioBuffer, { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT });
  }, [audioBuffer]);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setStage("decoding");
    setDownloadUrl(null);
    try {
      const { audioBuffer: buf } = await decodeAudioFile(file);
      if (buf.duration > MAX_UPLOAD_SECONDS) {
        throw new Error(
          `That track is ${Math.round(buf.duration / 60)} min long. Please use one under ${
            MAX_UPLOAD_SECONDS / 60
          } minutes.`
        );
      }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioBuffer(buf);
      setFileName(file.name);
      setAudioUrl(URL.createObjectURL(file));
      setStartTime(0);
      setClipDuration(Math.min(MAX_EXPORT_SECONDS, buf.duration));
      setTitle(file.name.replace(/\.[^/.]+$/, ""));
      setStage("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read this audio file.");
      setStage("error");
    }
  }, [audioUrl]);

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void handleFile(f);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  };

  // Holds the latest render-loop closure so the recursive requestAnimationFrame
  // call always sees current `title`/`unlocked` without re-registering the loop.
  const drawLiveFrameRef = useRef<() => void>(() => {});

  useEffect(() => {
    drawLiveFrameRef.current = () => {
      const canvas = canvasRef.current;
      const analyser = analyserRef.current;
      if (!canvas || !analyser) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      if (!groupEdgesRef.current) {
        groupEdgesRef.current = computeLogGroupEdges(analyser.frequencyBinCount, BAR_COUNT);
      }
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      const edges = groupEdgesRef.current;
      const bands = new Float32Array(BAR_COUNT);
      for (let b = 0; b < BAR_COUNT; b++) {
        const lo = edges[b];
        const hi = edges[b + 1];
        let sum = 0;
        let count = 0;
        for (let k = lo; k < hi; k++) {
          sum += data[k];
          count++;
        }
        bands[b] = count > 0 ? sum / count / 255 : 0;
      }
      drawFrame(ctx, bands, {
        width: PREVIEW_WIDTH,
        height: PREVIEW_HEIGHT,
        title,
        watermark: !unlocked,
      });
      rafRef.current = requestAnimationFrame(() => drawLiveFrameRef.current());
    };
  }, [title, unlocked]);

  const ensureAudioGraph = useCallback(() => {
    const audioEl = audioElRef.current;
    if (!audioEl || audioCtxRef.current) return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const source = ctx.createMediaElementSource(audioEl);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    audioCtxRef.current = ctx;
    analyserRef.current = analyser;
  }, []);

  const togglePlay = useCallback(async () => {
    const audioEl = audioElRef.current;
    if (!audioEl) return;
    ensureAudioGraph();
    if (audioCtxRef.current?.state === "suspended") {
      await audioCtxRef.current.resume();
    }
    if (audioEl.paused) {
      audioEl.currentTime = startTime;
      await audioEl.play();
      setIsPlaying(true);
      rafRef.current = requestAnimationFrame(() => drawLiveFrameRef.current());
    } else {
      audioEl.pause();
      setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }
  }, [ensureAudioGraph, startTime]);

  useEffect(() => {
    const audioEl = audioElRef.current;
    if (!audioEl) return;
    const onEnded = () => {
      setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    const onTimeUpdate = () => {
      if (audioEl.currentTime >= startTime + clipDuration) {
        audioEl.pause();
        onEnded();
      }
    };
    audioEl.addEventListener("ended", onEnded);
    audioEl.addEventListener("timeupdate", onTimeUpdate);
    return () => {
      audioEl.removeEventListener("ended", onEnded);
      audioEl.removeEventListener("timeupdate", onTimeUpdate);
    };
  }, [audioUrl, startTime, clipDuration]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioCtxRef.current?.close().catch(() => {});
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExport = useCallback(async () => {
    if (!audioBuffer) return;
    if (audioElRef.current && !audioElRef.current.paused) {
      audioElRef.current.pause();
      setIsPlaying(false);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    }
    setError(null);
    setStage("exporting");
    setExportProgress(0);
    setDownloadUrl(null);
    try {
      const clip = sliceAudioBuffer(audioBuffer, startTime, clipDuration);
      const frames = precomputeFrameBands(clip, {
        fps: EXPORT_FPS,
        barCount: BAR_COUNT,
        fftSize: FFT_SIZE,
        startTime: 0,
        duration: clipDuration,
      });
      const { blob, extension } = await exportVideo({
        frames,
        audioBuffer: clip,
        fps: EXPORT_FPS,
        width: EXPORT_WIDTH,
        height: EXPORT_HEIGHT,
        visualizerOptions: { title, watermark: !unlocked },
        onProgress: (fraction) => setExportProgress(fraction),
      });
      setDownloadUrl(URL.createObjectURL(blob));
      setDownloadExt(extension);
      setStage("done");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Export failed. Please try a recent Chrome, Edge, Firefox, or Safari."
      );
      setStage("error");
    }
  }, [audioBuffer, startTime, clipDuration, title, unlocked]);

  const handleRedeem = useCallback(async () => {
    setLicenseBusy(true);
    setLicenseMsg(null);
    const result = await redeemLicenseKey(licenseInput);
    setLicenseBusy(false);
    if (result.ok) {
      setUnlocked(true);
      setLicenseMsg("Unlocked — future exports won't have a watermark.");
    } else {
      setLicenseMsg(result.error);
    }
  }, [licenseInput]);

  const maxStart = audioBuffer ? Math.max(0, Math.floor(audioBuffer.duration) - 1) : 0;
  const maxClip = audioBuffer
    ? Math.min(MAX_EXPORT_SECONDS, Math.floor(audioBuffer.duration - startTime))
    : MAX_EXPORT_SECONDS;

  return (
    <main className="flex-1 flex flex-col items-center px-4 py-10 gap-8 max-w-3xl mx-auto w-full">
      <header className="text-center space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">NeusicWave</h1>
        <p className="text-sm opacity-70">
          Upload a track, get a waveform video ready for TikTok, Reels, and Shorts.
        </p>
      </header>

      {stage === "idle" || stage === "decoding" || (stage === "error" && !audioBuffer) ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
          className={`w-full max-w-md border-2 border-dashed rounded-xl p-10 text-center transition-colors ${
            isDragging ? "border-sky-400 bg-sky-400/10" : "border-neutral-400/40"
          }`}
        >
          <p className="mb-4 opacity-80">
            {stage === "decoding" ? "Decoding audio…" : "Drop an audio file here, or"}
          </p>
          <label className="inline-block cursor-pointer rounded-lg bg-sky-500 px-4 py-2 font-medium text-white hover:bg-sky-400 transition-colors">
            Choose file
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={onFileInputChange}
              disabled={stage === "decoding"}
            />
          </label>
          {error && <p className="mt-4 text-sm text-red-400">{error}</p>}
        </div>
      ) : null}

      {audioBuffer && audioUrl && (
        <div className="w-full flex flex-col md:flex-row gap-8 items-start">
          <div className="mx-auto md:mx-0">
            <canvas
              ref={canvasRef}
              width={PREVIEW_WIDTH}
              height={PREVIEW_HEIGHT}
              className="rounded-lg shadow-lg bg-black"
              style={{ width: PREVIEW_WIDTH / 1.5, height: PREVIEW_HEIGHT / 1.5 }}
            />
            <audio ref={audioElRef} src={audioUrl} className="hidden" />
            <button
              onClick={() => void togglePlay()}
              className="mt-3 w-full rounded-lg border border-neutral-400/40 py-2 text-sm font-medium hover:bg-neutral-400/10 transition-colors"
            >
              {isPlaying ? "Pause preview" : "Play preview"}
            </button>
          </div>

          <div className="flex-1 w-full space-y-5">
            <p className="text-sm opacity-60 truncate">{fileName}</p>

            <label className="block">
              <span className="text-sm font-medium">Title overlay</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                className="mt-1 w-full rounded-lg border border-neutral-400/40 bg-transparent px-3 py-2"
                placeholder="Track title"
              />
            </label>

            <div className="grid grid-cols-2 gap-4">
              <label className="block">
                <span className="text-sm font-medium">Start (sec)</span>
                <input
                  type="number"
                  min={0}
                  max={maxStart}
                  value={startTime}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(maxStart, Number(e.target.value) || 0));
                    setStartTime(v);
                  }}
                  className="mt-1 w-full rounded-lg border border-neutral-400/40 bg-transparent px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="text-sm font-medium">Length (sec, max {MAX_EXPORT_SECONDS})</span>
                <input
                  type="number"
                  min={1}
                  max={maxClip}
                  value={clipDuration}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(maxClip, Number(e.target.value) || 1));
                    setClipDuration(v);
                  }}
                  className="mt-1 w-full rounded-lg border border-neutral-400/40 bg-transparent px-3 py-2"
                />
              </label>
            </div>

            <button
              onClick={() => void handleExport()}
              disabled={stage === "exporting"}
              className="w-full rounded-lg bg-sky-500 py-3 font-semibold text-white hover:bg-sky-400 disabled:opacity-50 transition-colors"
            >
              {stage === "exporting"
                ? `Rendering… ${Math.round(exportProgress * 100)}%`
                : "Export MP4"}
            </button>

            {stage === "exporting" && (
              <div className="h-2 w-full rounded-full bg-neutral-400/20 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-[width]"
                  style={{ width: `${Math.round(exportProgress * 100)}%` }}
                />
              </div>
            )}

            {error && stage === "error" && <p className="text-sm text-red-400">{error}</p>}

            {stage === "done" && downloadUrl && (
              <a
                href={downloadUrl}
                download={`${title || "neusicwave"}${downloadExt}`}
                className="block w-full text-center rounded-lg border border-sky-400 py-3 font-semibold text-sky-400 hover:bg-sky-400/10 transition-colors"
              >
                Download video
              </a>
            )}

            <label className="inline-flex items-center gap-2 mt-2">
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={onFileInputChange}
              />
              <span className="text-xs opacity-60 cursor-pointer underline">
                Use a different file
              </span>
            </label>
          </div>
        </div>
      )}

      <section className="w-full max-w-md rounded-xl border border-neutral-400/30 p-5 space-y-3">
        <h2 className="font-semibold text-sm">
          {unlocked ? "✓ Unlocked — no watermark" : "Remove the watermark"}
        </h2>
        {!unlocked && (
          <>
            <p className="text-xs opacity-70">Have a license key from your purchase? Enter it here.</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={licenseInput}
                onChange={(e) => setLicenseInput(e.target.value)}
                placeholder="XXXXXXXX-XXXXXXXX"
                className="flex-1 rounded-lg border border-neutral-400/40 bg-transparent px-3 py-2 text-sm"
              />
              <button
                onClick={() => void handleRedeem()}
                disabled={licenseBusy}
                className="rounded-lg bg-neutral-700 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-600 disabled:opacity-50 transition-colors"
              >
                {licenseBusy ? "Checking…" : "Unlock"}
              </button>
            </div>
            {licenseMsg && (
              <p className={`text-xs ${licenseMsg.startsWith("Unlocked") ? "text-emerald-400" : "text-red-400"}`}>
                {licenseMsg}
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
