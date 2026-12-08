<p align="center">
  <img src="./docs/tunesync-lockup.svg" alt="Tunesync" height="60" />
</p>

<p align="center">
  <strong>Local-first, self-hosted cross-platform music playlist synchronization tool</strong><br/>
  QQ Music · NetEase Cloud Music · Spotify · Apple Music — with Live vs. Studio version preference, pluggable local/cloud AI, and a clean local Web UI.
</p>

<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Features

- **Three Major Platforms, One Engine**:
  - **QQ Music**: Public playlist read-only mode (no login required) or Cookie mode for private playlists & bidirectional read/write.
  - **Spotify**: OAuth 2.0 PKCE authentication adapted for 2026 Web API (`/items`, `limit <= 10`, `snapshot_id`), plus optional Web Player Pathfinder search acceleration and free Deezer/iTunes ISRC pre-matching.
  - **Apple Music**: Browser Web Token import (no $99 Apple Developer account required), 25-track batch `filter[isrc]` lookup, and multi-locale (`l`) cross-storefront title restoration.
- **Flexible Sync Modes & Safety Guardrails**:
  - **Append-Only (`APPEND_ONLY`)**: Safely appends new tracks with write-before-deduplication without touching existing songs.
  - **Master-Slave Mirror (`MIRROR`)**: Syncs deletions from source playlists across Spotify, QQ Music, and Apple Music (playlist-only removal via Web Token, never deleting from your library) — only removing tracks previously mapped by Tunesync, protected by a **30% & empty-source anti-wipe circuit breaker**.
  - **Bidirectional Sync (`BIDIRECTIONAL`)**: Three-way snapshot diffing syncs additions and deletions in both directions (`A ↔ B`) with zero infinite loops, canonical deduplication, reverse review queue resolution, and independent dual-side 30% anti-wipe circuit breakers.
  - **Multi-Platform Fan-Out (1 → N)**: Sync one master playlist to multiple target platforms at once with shared source fetches, one-click target playlist creation, Dry Run preview, and mid-run cancellation.
- **Version Preference & Bilingual Matching**:
  - Per-playlist policies: `PREFER_STUDIO`, `PREFER_LIVE`, `KEEP_ORIGINAL`, `STRICT_STUDIO`, `STRICT_LIVE`.
  - Built-in Traditional ↔ Simplified Chinese normalization (`opencc-js`), bilingual title matching, and CJK ↔ English artist alias resolution.
  - **Pluggable AI Engine**: Disabled (pure rules) / Local **Ollama** (e.g., `qwen2.5:3b`) / Any OpenAI-compatible API.
- **Operations & Observability**:
  - Live chronological SSE terminal logs, dedicated Sync History page with CSV & missing-track Markdown export, Review Queue with manual target search, and **Webhook (Feishu / DingTalk / Discord / Slack) · Telegram · Bark** push notifications.
  - All credentials are encrypted locally with **AES-256-GCM** inside SQLite (WAL mode).

---

## Quick Start

### Option 1: Docker Compose (Recommended)

```bash
# Clone & start (persists local SQLite DB & key under ./data)
docker compose up -d --build

# View logs
docker compose logs -f

# Stop
docker compose down
```

Open `http://127.0.0.1:3000` in your browser.

> **Tips**:
> - To connect a Dockerized Tunesync to **Ollama** running on your host machine, set Base URL in **AI & Settings** to `http://host.docker.internal:11434/v1`.
> - To route API requests through a host proxy, uncomment `HTTP_PROXY` / `HTTPS_PROXY` in [docker-compose.yml](./docker-compose.yml).

### Option 2: Run from Source (Node.js 22+ & pnpm)

```bash
# 1. Install dependencies
pnpm install

# 2. Development mode (Fastify API :3000 + Vite Web UI :5173)
pnpm dev

# 3. Production build & single-port server (http://127.0.0.1:3000)
pnpm build
pnpm start

# 4. Run unit & E2E tests
pnpm test
```

---

## Project Structure

- `packages/shared` — Shared TypeScript types & Zod validation schemas
- `apps/server` — Node.js + Fastify + Drizzle/SQLite + platform adapters + version classifier + sync & notification engines
- `apps/web` — React 19 + Vite + Tailwind CSS v4 local Web UI

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE).

Copyright © 2026 **listill**

## Disclaimer

- Tunesync is an unofficial, personal self-hosted open-source tool and is **not** affiliated with, endorsed by, or officially connected to **Spotify**, **Apple Music (Apple Inc.)**, **QQ Music (Tencent Music Entertainment)**, or any other music service provider.
- All platform names, trademarks, and brand logos (SVGs) belong to their respective copyright and trademark owners and are used solely for identification within the UI.
- Tunesync only reads playlist metadata and matches tracks across platforms; it does **not** download, cache, transcode, or redistribute any copyrighted audio content.
- All authentication, API calls, Cookie/Token imports, and synchronization actions run strictly on the user's local device. Users are responsible for complying with each platform's Terms of Service and applicable laws.
