# Contributing to Tunesync

Thank you for your interest in contributing to **Tunesync**! Contributions of all kinds are welcome, including bug fixes, new music platform adapters, matcher improvements, UI refinements, and documentation updates.

## Development Setup

### Prerequisites

- **Node.js** `>= 22`
- **pnpm** `>= 10` (`corepack enable && corepack prepare pnpm@10 --activate`)
- Build tools for native `better-sqlite3` (`python3`, `make`, `g++` on Linux; Xcode Command Line Tools on macOS)

### Local Workflow

```bash
# 1. Install dependencies
pnpm install

# 2. Run API (:3000) and Vite Web UI (:5173) in watch mode
pnpm dev

# 3. Full production build & typecheck
pnpm build
pnpm typecheck

# 4. Run unit and end-to-end tests
pnpm test
```

## Monorepo Layout

- `packages/shared`: Shared TypeScript DTO types and Zod validation schemas
- `apps/server`: Fastify backend, Drizzle/SQLite persistence, platform adapters (`src/adapters/`), sync engine & matcher (`src/core/`), REST/SSE routes (`src/routes/`)
- `apps/web`: React 19 + Vite + Tailwind CSS v4 frontend (`src/pages/`, `src/components/`)

## Adding a New Platform Adapter

To add support for a new music service:

1. Add the platform identifier and account creation schema in `packages/shared/src/schemas.ts`.
2. Implement `MusicPlatformAdapter` in `apps/server/src/adapters/<platform>.ts` and register it in `apps/server/src/adapters/index.ts`.
3. Add account creation/update support in `apps/server/src/routes/accounts.ts` and playlist URL normalization in `apps/server/src/routes/rules.ts`.
4. Add the platform SVG icon, badge, track link builder, and onboarding guide in `apps/web/src/`.
5. Add unit and end-to-end tests with mocked HTTP responses in `apps/server/src/__tests__/sync.test.ts` (never rely on live personal credentials in tests).

## Guidelines & Security

- **Never commit secrets**: Do not commit personal Cookies, OAuth tokens, API keys, `data/` SQLite databases, or real playlist/account IDs.
- **Keep dependencies lean**: Prefer built-in Node.js modules (`node:crypto`, native `fetch`) when practical.
- **Verify before opening a PR**: Ensure `pnpm build`, `pnpm typecheck`, and `pnpm test` all pass with zero errors.
- **Commit style**: Conventional Commits (`feat(...)`, `fix(...)`, `docs(...)`, `ci(...)`, `chore(...)`).

## License

By contributing to Tunesync, you agree that your contributions will be licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE).
