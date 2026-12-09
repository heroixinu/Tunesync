<p align="center">
  <img src="./docs/tunesync-lockup.svg" alt="Tunesync" height="62" />
</p>

<p align="center">
  <strong>Local-first, self-hosted cross-platform music playlist synchronization engine</strong><br/>
  QQ Music · NetEase Cloud Music · Spotify · Apple Music · YouTube Music
</p>

<p align="center">
  <a href="https://github.com/listill/Tunesync/actions/workflows/ci.yml"><img src="https://github.com/listill/Tunesync/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/listill/Tunesync/actions/workflows/docker.yml"><img src="https://github.com/listill/Tunesync/actions/workflows/docker.yml/badge.svg" alt="Docker GHCR" /></a>
  <a href="https://github.com/listill/Tunesync/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2563EB?style=flat-square" alt="License: AGPL-3.0" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-10B981?style=flat-square" alt="Node.js >= 22" />
  <img src="https://img.shields.io/badge/platforms-5%20supported-0EA5E9?style=flat-square" alt="5 Platforms" />
  <img src="https://img.shields.io/badge/encryption-AES--256--GCM-0F172A?style=flat-square" alt="AES-256-GCM" />
</p>

<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Why Tunesync?

Tunesync keeps your playlists continuously synchronized across major Chinese and international music platforms, fully self-hosted on your own Mac, Linux server, NAS, or Docker host. Unlike one-off cloud transfer tools, Tunesync understands **Live vs. Studio versions**, handles **bilingual CJK/English metadata**, protects against accidental playlist wipes, and respects strict platform rate limits.

---

## Supported Platforms

| Platform | Auth Mode | Read Public & Private | Write / Remove / Create | Notes |
| --- | --- | :---: | :---: | --- |
| **QQ Music** | Public (No Login) / Browser Cookie | ✅ | ✅ (Cookie) | Supports Favorites (`我喜欢`), custom playlists, and URL/ID auto-extraction |
| **NetEase Cloud Music** | Public (No Login) / Browser Cookie | ✅ | ✅ (Cookie) | Pure `node:crypto` `weapi` signing (zero extra deps), multi-gateway search fallback |
| **Spotify** | OAuth 2.0 PKCE (+ optional Pathfinder cURL) | ✅ | ✅ | Adapted for 2026 Web API (`/items`, `limit <= 10`), `snapshot_id` caching, 429 cooldown gate, Deezer/iTunes free ISRC pre-match |
| **Apple Music** | Browser Web Token | ✅ | ✅ | No `$99` Developer account needed; 25-track batch ISRC lookup, `cn` regional licensing protection, playlist-only deletion |
| **YouTube Music** | Public (No Login) / Cookie or Copy as cURL | ✅ | ✅ (Cookie) | Direct InnerTube (`music.youtube.com`) with `SAPISIDHASH` (no YouTube Data API daily search cap), Songs-only search & Liked Music (`LM`) |

---

## Core Features

### 1. Flexible Sync Modes & Safety Guardrails
- **Append-Only (`APPEND_ONLY`)**: Safely appends newly added tracks with write-before-deduplication without touching existing songs.
- **Master-Slave Mirror (`MIRROR`)**: Propagates source deletions to target playlists, removing only tracks originally mapped by Tunesync (never wiping manually added tracks or your library), protected by a configurable **anti-wipe circuit breaker** (default 30% + empty-source protection).
- **Bidirectional Sync (`BIDIRECTIONAL`)**: True 3-way snapshot diffing syncs additions and deletions in both directions (`A ↔ B`) with zero infinite loops, reverse review resolution, and independent dual-side circuit breakers.
- **1 → N Multi-Platform Fan-Out**: Create rules syncing one master playlist to multiple platforms at once with shared source fetches, one-click target playlist creation, Dry Run preview, track filters (skip instrumental / remix / exclude keywords), and mid-run cancellation.
- **Transactional Batch Commits**: Track mappings are committed to SQLite only after platform writes actually succeed, with automatic checkpoint flushing on `HTTP 429` rate limits.

### 2. Version Intelligence & Bilingual Matching
- **Per-Rule Version Policy**: `PREFER_STUDIO`, `PREFER_LIVE`, `KEEP_ORIGINAL`, `STRICT_STUDIO`, or `STRICT_LIVE`.
- **Smart CJK ↔ English Matching**: Built-in Traditional ↔ Simplified Chinese normalization (`opencc-js`), translated suffix stripping (Japanese/Korean/English + Chinese translation subtitles), and CJK ↔ English artist alias resolution.
- **Pluggable AI Reranker**:
  - **Disabled**: Pure deterministic rules + ISRC + alias table (zero external calls).
  - **Local Ollama**: Offline privacy with local small models (e.g. `qwen2.5:3b` / `qwen2.5:7b`).
  - **OpenAI-Compatible API**: Works with OpenAI, Gemini, DeepSeek, or any OpenAI-compatible endpoint.

### 3. Live Playlist Diff, Deduplication & Review Queue
- **Live Playlist Diff**: Compare source vs. target playlists in real time to inspect missing tracks, target-only tracks, and **duplicate / alternate album editions**, with one-click **safe deduplication** (preserving primary editions and collapsing same-ID duplicates safely to 1 copy), cross-playlist copy/backup, and re-sync.
- **Review Queue**:
  - Batch checkboxes with **Shift + Click** range selection, quick-select chips (`≥80%`, with candidates, no candidates), and **one-click threshold approval (≥80% / ≥85% / ≥90% / ≥75%)**.
  - Inline manual target-library search for tricky tracks + one-click links to open tracks directly in web/desktop clients.
- **Paginated Sync History & Exports**: Live chronological SSE terminal logs, paginated track mappings, and one-click CSV / Markdown missing-track export.

### 4. Security, Public Cloud Deployment & Backups
- **Local AES-256-GCM Encryption**: All platform cookies, OAuth tokens, and API keys are encrypted at rest inside SQLite (WAL mode).
- **Optional Password Lock Screen (for VPS / Public Cloud)**:
  - Enable from **Settings → Access Password** or force-enable at boot via `TUNESYNC_PASSWORD`.
  - Uses `scrypt` salted password hashing, `HMAC-SHA256` signed `HttpOnly` session cookies (auto `Secure` behind HTTPS reverse proxies), per-IP brute-force rate limiting (8 attempts / 15 min), and **Logout All Devices**.
- **One-Click JSON Backup & Restore**:
  - Export accounts, sync rules, track mappings, baseline snapshots, review queue, track cache, and AI/notification settings into a portable `.json` file (either **redacted (safe)** or **full migration with credentials**), automatically re-encrypted with the target server's `master.key` on import (`merge` or atomic `replace`).
- **Push Notifications**: Built-in **Webhook (Feishu / DingTalk / Discord / Slack)**, **Telegram Bot**, and **Bark (iOS)** alerts for sync completion, auth expiration, and errors.

---

## Quick Start

### Option 1: Docker / GHCR Prebuilt Image (Recommended, `amd64` & `arm64`)

Pull the prebuilt multi-architecture image directly (works on x86_64 servers, Apple Silicon, Synology/NAS, and Raspberry Pi):

```bash
docker run -d \
  --name tunesync \
  --restart unless-stopped \
  -p 3000:3000 \
  -v "$(pwd)/data:/app/data" \
  ghcr.io/listill/tunesync:latest
```

Or deploy with Docker Compose:

```bash
git clone https://github.com/listill/Tunesync.git
cd Tunesync

# Pull prebuilt GHCR image and start (or add --build to compile locally)
docker compose pull && docker compose up -d

# View logs
docker compose logs -f

# Stop
docker compose down
```

Open `http://127.0.0.1:3000` in your browser.

> **Docker Tips**
> - **Host Ollama**: Set Base URL in **Settings → AI** to `http://host.docker.internal:11434/v1`.
> - **HTTP Proxy**: Uncomment `HTTP_PROXY` / `HTTPS_PROXY` in [docker-compose.yml](./docker-compose.yml) if needed to reach Spotify, Apple Music, or YouTube Music.

### Option 2: Run from Source (Node.js 22+ & pnpm 9+)

```bash
# 1. Install dependencies
pnpm install

# 2. Development mode (Fastify API :3000 + Vite Web UI :5173)
pnpm dev

# 3. Production build & single-port server (http://127.0.0.1:3000)
pnpm build
pnpm start

# 4. Run unit & E2E test suite
pnpm test
```

### Public Cloud / VPS Deployment

When exposing Tunesync beyond `127.0.0.1`:

```bash
HOST=0.0.0.0 \
PORT=3000 \
TUNESYNC_PASSWORD="your-strong-passphrase" \
SPOTIFY_REDIRECT_URI="https://music.example.com/api/auth/spotify/callback" \
pnpm start
```

- Place Tunesync behind an **HTTPS reverse proxy** (Caddy, Nginx, or Cloudflare Tunnel) forwarding `X-Forwarded-Proto: https` and `X-Forwarded-For`, so Tunesync automatically enables `Secure` on session cookies and applies per-IP brute-force protection.
- If you ever forget a UI-configured password, set `TUNESYNC_PASSWORD` and restart to regain access.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` for Docker / remote access) |
| `PORT` | `3000` | HTTP server & Web UI port |
| `DATA_DIR` | `./data` | Directory storing `tunesync.db` and `.master.key` |
| `TUNESYNC_MASTER_KEY` | *(auto-generated)* | Optional 32-byte hex or passphrase for AES-256-GCM local encryption |
| `TUNESYNC_PASSWORD` | *(disabled)* | Optional instance access password (enforces lock screen on boot) |
| `SPOTIFY_REDIRECT_URI` | `http://127.0.0.1:3000/api/auth/spotify/callback` | Spotify OAuth 2.0 PKCE callback URL |
| `HTTP_PROXY` / `HTTPS_PROXY` | *(unset)* | Optional outbound proxy for music platform APIs |

---

## Project Structure

```text
Tunesync/
├── packages/shared      # Shared TypeScript types & Zod validation schemas
├── apps/server          # Node.js + Fastify + Drizzle/SQLite + 5 platform adapters
│   ├── src/adapters/    # QQ Music, NetEase, Spotify, Apple Music, YouTube Music
│   ├── src/core/        # Sync engine, matcher, version classifier, auth, backup, notifier
│   └── src/routes/      # REST API & SSE real-time progress stream
├── apps/web             # React 19 + Vite + Tailwind CSS v4 Web UI
├── Dockerfile           # Multi-stage production container image
└── docker-compose.yml   # Single-command self-hosted deployment
```

---

## Tech Stack

- **Backend**: TypeScript, Node.js 22+, Fastify, Drizzle ORM, `better-sqlite3`, Zod, `croner`, `opencc-js`
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, Lucide Icons
- **Testing**: Vitest (23 unit & end-to-end integration tests)

---

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE).

Copyright © 2026 **listill**

## Disclaimer

- Tunesync is an unofficial, personal self-hosted open-source tool and is **not** affiliated with, endorsed by, or officially connected to **QQ Music (Tencent Music Entertainment)**, **NetEase Cloud Music**, **Spotify**, **Apple Music (Apple Inc.)**, **YouTube Music (Google LLC)**, or any other music service provider.
- All platform names, trademarks, and brand logos (SVGs) belong to their respective owners and are used solely for identification within the UI.
- Tunesync only reads playlist metadata and matches tracks across platforms; it does **not** download, cache, transcode, or redistribute any copyrighted audio content.
- All authentication, API requests, Cookie/Token imports, and synchronization actions run strictly on the user's own host. Users are responsible for complying with each platform's Terms of Service and applicable laws.
