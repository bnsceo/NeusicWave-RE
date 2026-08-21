# NeusicWave

Upload an audio track, get back a vertical (1080×1920) waveform-visualizer video —
ready to post on TikTok, Reels, or Shorts. Everything runs in the browser: audio
decoding, visualizer rendering, and video encoding (via [WebCodecs](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)
through [Mediabunny](https://mediabunny.dev)). No server-side processing, no upload
of your audio anywhere.

- Free tier: watermarked export.
- Paid unlock: enter a Gumroad license key to remove the watermark.

## Local development

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Testing

```bash
npm run lint       # eslint
npx tsc --noEmit    # typecheck
npm run test:e2e   # Playwright: uploads fixtures/test-tone.wav, exports a real
                    # video, and validates it with ffprobe (requires ffmpeg on PATH)
```

`fixtures/test-tone.wav` is a synthetic 440Hz tone; regenerate it with
`scripts/gen-test-audio.sh` if needed (requires `ffmpeg`).

## Configuring paid unlock (Gumroad)

1. Create a Gumroad product, enable "Generate a unique license key per sale" in
   its settings, and set your price.
2. Find the product's ID (in the Gumroad dashboard URL when editing the product,
   or via the Gumroad API).
3. Set `GUMROAD_PRODUCT_ID` as an environment variable on your deployment (see
   `.env.example`). Without it, the app tells users license verification isn't
   configured yet, but everything else works.

Buyers get a license key by email after purchase; they paste it into the
"Remove the watermark" box in the app.

## Deployment

Deployed on Vercel. No special headers or config are required — the export
pipeline uses WebCodecs directly (no `SharedArrayBuffer`/COOP/COEP needed).

## Browser support

Requires a browser with WebCodecs `VideoEncoder` support (recent Chrome, Edge,
Firefox 130+, Safari 16.4+). The app prefers H.264/AAC (MP4) output — what every
social platform expects — and automatically falls back to VP9/Opus (WebM) on
browsers without proprietary codec support.
