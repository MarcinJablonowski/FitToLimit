# FitToLimit Project Rules

## Release Branch & CI Gate

- Keep `main` (development/CI) and `release` (production deployed by Cloudflare) separate.
- Never sync, merge, or push `main` into `release` until the latest GitHub Actions `CI` workflow run on `main` has finished with `conclusion: success` (all jobs green, including `Quality & Build`, `E2E`, and `Lighthouse`).
- Before pushing changes to `main`, run local checks (`npm run check`, `npm run lint`, Prettier formatting on changed files, and `npm run build` when relevant).
- Never commit or push without explicit user confirmation.

## Open-Source & Telemetry Safety

- Keep `PUBLIC_TELEMETRY_URL` unset/empty in git so forks and self-hosted builds have zero telemetry and no consent banner.
- Never commit SSH keys, tokens, API keys, or secrets to the repository.
