import { test, expect } from "@playwright/test";
import path from "node:path";
import { execFileSync } from "node:child_process";

test("upload a track and export a real playable video", async ({ page }) => {
  await page.goto("/");

  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles(path.join(__dirname, "..", "fixtures", "test-tone.wav"));

  // Waveform preview canvas appears once decoding finishes.
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeVisible({ timeout: 15_000 });

  await page.getByLabel("Title overlay").fill("E2E Test Track");
  await page.getByLabel(/^Length/).fill("5");

  await page.getByRole("button", { name: "Export MP4" }).click();

  const downloadLink = page.getByRole("link", { name: "Download video" });
  await expect(downloadLink).toBeVisible({ timeout: 60_000 });

  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 15_000 }),
    downloadLink.click(),
  ]);

  const outPath = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(outPath);

  const probeJson = execFileSync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", outPath],
    { encoding: "utf-8" }
  );
  const probe = JSON.parse(probeJson);

  const videoStream = probe.streams.find((s: { codec_type: string }) => s.codec_type === "video");
  const audioStream = probe.streams.find((s: { codec_type: string }) => s.codec_type === "audio");

  expect(videoStream, "output must contain a video stream").toBeTruthy();
  expect(audioStream, "output must contain an audio stream").toBeTruthy();
  expect(videoStream.width).toBe(1080);
  expect(videoStream.height).toBe(1920);

  const duration = parseFloat(probe.format.duration);
  expect(duration).toBeGreaterThan(4);
  expect(duration).toBeLessThan(7);

  console.log("ffprobe result:", JSON.stringify({ format: probe.format.format_name, video: videoStream.codec_name, audio: audioStream.codec_name, duration }, null, 2));
});
