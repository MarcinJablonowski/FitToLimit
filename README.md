# FitToLimit

[![CI](https://github.com/MarcinJablonowski/FitToLimit/actions/workflows/ci.yml/badge.svg)](https://github.com/MarcinJablonowski/FitToLimit/actions/workflows/ci.yml)

100% client-side web app for compressing videos and images strictly under upload size limits directly in your browser. Zero uploads. Everything runs locally on your device.

Live app: [fittolimit.com](https://fittolimit.com)

## Features

- **Video compression** (`MP4`, `MOV`, `MKV`, `WebM`, `GIF`): WebCodecs (via [Mediabunny](https://github.com/Vanilagy/mediabunny)) with hardware acceleration when available, and lazy-loaded FFmpeg WASM fallback
- **Image compression** (`JPG`, `PNG`, `WebP`, `AVIF`): Web Worker powered by [`@jsquash/*`](https://github.com/jamsinclair/jSquash)
- **Strict SI size limits** (`1 MB = 1,000,000 bytes`) with audio, resolution, and FPS controls
- **Privacy by default**: optional opt-in diagnostics are disabled unless `PUBLIC_TELEMETRY_URL` is set at build time

## Quick Start

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Optional: download self-hosted FFmpeg WASM assets into `static/ffmpeg/0.12.10/` (otherwise falls back to CDN):

```bash
npm run setup:ffmpeg
```

## Checks & Build

```bash
npm run lint
npm run format:check
npm run check
npm run test:unit
npm run build
```

Production deployments require cross-origin isolation headers (`COOP: same-origin`, `COEP: require-corp`) for multi-threaded FFmpeg WASM. They are preconfigured in `vite.config.ts`, `src/hooks.server.ts`, and `static/_headers`.

## Contributing

Issues, bug reports, and pull requests are welcome.

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE). Third-party notices are listed on `/licenses`.
