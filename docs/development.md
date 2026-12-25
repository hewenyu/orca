# Sunshine Development Environment

Setup and build procedures beyond [`CONTRIBUTING.md`](../.github/CONTRIBUTING.md).

## Prerequisites

Install Node 24 (`>= 24.16.0`), the `pnpm` version in `packageManager` in [`package.json`](../package.json), and the Bun version in [`config/.bun-version`](../config/.bun-version).

The server, workers, and packaged dependencies target Node 24. Older `node:sqlite` builds truncate saved operation keys at the first NUL; when running with a custom Node binary, use Node 24.16.0+ or Node 26.1.0+.

The compatibility launcher and CLI target Node 18 and hand off to bundled Node 24 before loading server code. Keep Node 24 APIs and server imports out of those launcher paths.

`corepack enable` requires Corepack 0.34.5+ (`npm install -g corepack@latest`). On Windows, when Node is in `C:\Program Files\nodejs` outside an elevated shell, Corepack fails with `EPERM`; run `npm install -g pnpm@<version>` instead.

`pnpm install` compiles native modules (`node-pty`), so install a C++ toolchain and Python 3:

- **macOS:** Xcode Command Line Tools (`xcode-select --install`).
- **Windows:** Python 3 and Visual Studio Build Tools ("Desktop development with C++").
- **Linux:** C++ toolchain, Python 3, Electron libraries, and `xvfb` (for `*.electron.test.ts` when `DISPLAY` is unset):

  ```bash
  # Ubuntu 24.04+ / Debian 13+ (older releases use libasound2)
  sudo apt-get update && sudo apt-get install -y build-essential python3 xvfb libgtk-3-0 libnss3 libgbm1 libasound2t64
  ```

  ```bash
  # openSUSE
  sudo zypper install -y gcc gcc-c++ make python3 xorg-x11-server-Xvfb xvfb-run libgtk-3-0 mozilla-nss libgbm1 libasound2
  ```

  On openSUSE Leap 15 / SLES 15 (default GCC 7 lacks C++20), install `gcc13 gcc13-c++` and export `CC=gcc-13 CXX=g++-13` before running `pnpm install`, `pnpm test`, or `pnpm dev`.

Run `pnpm -C mobile install --frozen-lockfile` before `build:mobile-web`, `build:release` or linting `mobile/`.

### NSH desktop integration (Linux)

For [phone tests and native packaging](reference/nsh-distribution.md), use the distribution guide. Install Rust, GTK 4, WebKitGTK 6 and NSH 0.6.1. From the repository root, run

```sh
pnpm build:mobile-web && pnpm build:orcad
node v2/scripts/stage-locales.mjs
nsh check v2/desktop && nsh build v2/desktop
v2/bin/sunshine
```

The desktop starts its loopback daemon via `~/.sunshine-v2/orca-runtime.json`. For pairing, start `v2/bin/sunshine-headless-daemon --lan` first.

F10 toggles menus. Xvfb captures go to `out/nsh-linux/`. Use `verify-local.mjs --lan` for encrypted pairing.

```sh
export ORCA_BACKGROUND_LAUNCH=1 PATH="$PWD/v2/bin:$PATH"
node --import tsx v2/scripts/verify-workbench.mjs
node --import tsx v2/scripts/verify-local.mjs --gtk
node --import tsx v2/scripts/verify-reconnect.mjs
```

Append `--project-settings`, `--mobile` (QR), `--chat` (signed out) or `--vault` (Claude history) to `verify-workbench.mjs`. Keep the CLIs on `PATH`. For `--local-model [codex|claude|antigravity]`, `--shared-codex` or `--hibernate`, set `SUNSHINE_TEST_LLM_PORT`, `SUNSHINE_TEST_LLM_MODEL` and optional `SUNSHINE_TEST_LLM_KEY` for a [loopback server](../v2/scripts/live-inference.mjs).

Run `node --import tsx v2/scripts/verify-helpers.mjs` after `pnpm build:desktop:bun-aot --smoke`.

## Dev Profiles and Parallel Instances

Set `ORCA_BACKGROUND_LAUNCH=1` for agent-launched runs and tests to preserve desktop focus.

`pnpm dev` in a linked Git worktree uses an isolated `sunshine-dev-wt` profile, renderer port (from 15200), and CDP port (from 9333). The main checkout uses the shared `sunshine-dev` profile and exposes the `sunshine-dev` dev CLI shim. Startup prints an `ORCA_DEV_INSTANCE` line and writes `out/dev-instance.json`.

| Option                                                                  | Effect                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------- |
| `pnpm dev --shared-profile` or `ORCA_DEV_PROFILE=shared`                | Use the shared `sunshine-dev` profile           |
| `pnpm dev --worktree-profile` or `ORCA_DEV_PROFILE=worktree`            | Use a per-worktree profile in the main checkout |
| `ORCA_DEV_USER_DATA_PATH=<dir>`                                         | Use an explicit profile directory               |
| `REMOTE_DEBUGGING_PORT=<port>`, `ORCA_DEV_RENDERER_PORT=<port>`         | Pin a specific CDP or renderer port             |
| `pnpm dev --seed-profile[=<dir>]` or `ORCA_DEV_SEED_PROFILE=<dir or 1>` | Seed an empty profile on first launch           |

When a worktree is deleted and no process holds its profile, a subsequent `pnpm dev` can remove that stale profile. Back up needed state from the `userData` path in `out/dev-instance.json` before deleting a worktree.

Seeding copies local projects, workspaces, and settings from another profile (default `sunshine-dev`, falling back to packaged `sunshine`):

```bash
pnpm dev:seed-profile [--from=<profile dir>] [--to=<profile dir>] [--reset]
pnpm dev:fresh [--keep] [--seed-from[=<profile dir>]]
```

## Validation and Checks

Run scoped checks while iterating; never run raw `tsc` or the full test suite locally:

```bash
pnpm tc:node
pnpm tc:web
pnpm tc:cli
pnpm test <path-to-test> --maxWorkers=2
pnpm run check:governance
pnpm check:changed
```

## Installs and Builds

- Local installs share pnpm's global virtual store (`~/pnpm/store`) across worktrees. Do not keep `~/node_modules` (it masks missing dependencies). Set `ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0` to opt out.
- Before cross-architecture packaging (including `pnpm run build:mac`), run `pnpm install:release`.
- On macOS, `pnpm build` and `pnpm build:native` compile universal Swift helpers and require full Xcode. When Command Line Tools is active, run `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer pnpm build` or `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`.
- On Linux, `pnpm build`, `pnpm build:native`, and packaging require a running Docker daemon for the Wayland clipboard helper. For Wayland development, run `pnpm build:native` before `pnpm dev`; see [`native/wayland-clipboard/README.md`](../native/wayland-clipboard/README.md#building-and-testing).

## Project Best-Practice Skills

Curated, version-locked tech-stack best-practice skills are committed in `.agents/skills/` (canonical root read by `agy` and `Codex`), symlinked in `.claude/skills/` (for `Claude Code`), and pinned in [`skills-lock.json`](../skills-lock.json):

| Domain              | Installed skills                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| TypeScript          | `typescript-best-practices`, `principle-type-system-discipline`, `principle-boundary-discipline`, `typescript-advanced-types` |
| Electron            | `electron-best-practices`                                                                                                     |
| React 19            | `vercel-react-best-practices`, `vercel-composition-patterns`                                                                  |
| Styling / UI        | `shadcn-ui`, `tailwind-design-system`                                                                                         |
| Node / Build / Test | `node`, `vite`, `vitest`, `playwright-best-practices`, `zod`                                                                  |
| Native helpers      | `rust-best-practices`, `swift-concurrency`                                                                                    |

All 16 skills are discovered from `.agents/skills/` (and `.claude/skills/`). Note that the three `cursor/plugins` skills (`typescript-best-practices`, `principle-type-system-discipline`, `principle-boundary-discipline`) set `disable-model-invocation: true` (`typescript-best-practices` uses `paths: ["**/*.ts", "**/*.tsx"]` for path-scoped attachment); harnesses that do not auto-attach by path should read them directly when editing TypeScript.

Repository standing rules always override generic skill advice when they conflict (for example, use `pnpm tc:node|tc:web|tc:cli` rather than raw `tsc`, and follow [`src/renderer/src/store/AGENTS.md`](../src/renderer/src/store/AGENTS.md) rather than generic Zustand store selectors).

Restore or refresh skills with:

```bash
npx skills install --frozen-lockfile
npx skills update -p
```

## Troubleshooting

- **Main-process source maps:** Disabled by default in dev and local builds. Set `ORCA_DEV_MAIN_SOURCEMAPS=1` for `pnpm dev` or `ORCA_MAIN_SOURCEMAPS=1` for `pnpm build`.
- **Renderer dev bundle issues:** Set `ORCA_DEV_BUNDLED=0` to disable bundled dev mode.
- **Cross-test state leaks:** When a test passes alone but fails in a group, add `// @orca-isolated-worker` to the file. Run with `ORCA_VITEST_ISOLATE_EVERY_FILE=1` to confirm isolation leaks.
- **Stale typecheck caches:** Delete `.cache/typecheck/` to force a clean `pnpm tc` run.
