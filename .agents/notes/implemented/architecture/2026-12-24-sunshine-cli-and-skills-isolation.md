# Agent Note: Sunshine CLI and Bundled Skills Isolation from Upstream Orca

Status: implemented

## Problem

When Sunshine and upstream Orca run side-by-side on the same machine, sharing skill names (`orca-cli`, `orchestration`) or reading upstream's `ORCA_CLI_COMMAND` environment variable causes two cross-contamination failures:

1. Installing or updating Sunshine's bundled skills in `~/.agents/skills/` (and agent-specific skill directories) overwrites upstream Orca's `orca-cli` and `orchestration` skills, or triggers upstream/fork conflict warnings.
2. Agents started inside an upstream Orca terminal inherit `ORCA_CLI_COMMAND` pointing to `Orca.app`. When a Sunshine skill stub resolves the CLI from `ORCA_CLI_COMMAND`, commands silently target upstream Orca instead of Sunshine.
3. `orca-per-workspace-env` remained bundled even though per-workspace cloud/VM/SSH environment recipes are out of Sunshine Phase 1 scope.

## Decision

Isolate Sunshine's bundled skill namespace and CLI resolution from upstream Orca:

- **Canonical skill names in [`personal-brand.json`](../../../../src/shared/app-lifecycle/identity/personal-brand.json):** Define `cliCommandName: "sunshine"`, `devCliCommandName: "sunshine-dev"`, `cliCommandEnvVar: "SUNSHINE_CLI_COMMAND"`, `cliSkillName: "sunshine-cli"`, and `orchestrationSkillName: "sunshine-orchestration"`.
- **Dedicated guides and stubs:** Author `sunshine-cli` and `sunshine-orchestration` (plus its `references/*.md`) under `src/cli/skills/guides/` and `src/cli/skills/stubs/`, using `$sunshine-cli`, `/sunshine-orchestration`, and `sunshine` CLI commands with Phase 1 exclusions (`--gitlab-issue`, VM, and bot references removed).
- **Zero rename aliases to upstream skills:** Keep [`bundled-skill-renames.json`](../../../../src/shared/skills/bundled/bundled-skill-renames.json) free of `orca-cli` and `orchestration` aliases so Sunshine never rewrites, relocates, or deletes upstream Orca's installed `~/.agents/skills/orca-cli` or `orchestration`.
- **Isolated CLI env var in [`cli-resolution.md`](../../../../src/cli/skills/stubs/_shared/cli-resolution.md):** Resolve `SUNSHINE_CLI_COMMAND` first, then `sunshine-dev` under `ORCA_DEV_REPO_ROOT`, then `sunshine` (`sunshine.exe` on Windows), ignoring upstream `ORCA_CLI_COMMAND`.
- **Drop `orca-per-workspace-env` from bundled output:** Exclude `orca-cli`, `orchestration`, and `orca-per-workspace-env` in [`generate-bundled-skill-guides.mjs`](../../../../config/scripts/skills/bundle-generation/generate-bundled-skill-guides.mjs), [`generate-skill-bundle-manifest.mjs`](../../../../config/scripts/skills/bundle-generation/generate-skill-bundle-manifest.mjs), and [`bundled-skill-guide-table.ts`](../../../../src/cli/skills/bundled-skill-guide-table.ts), while keeping [`released-digests.json`](../../../../resources/skills/released-digests.json) strictly add-only so historical digests remain intact.
- **Update runtime, UI, and verification references:** Bind renderer skill names, orchestration RPC recovery hints, usage examples, native-chat picker catalog, leader roster briefs, and CLI/packaging smoke checks to `sunshine-cli` and `sunshine-orchestration`.

## Alternatives considered

- **Add `orca-cli` and `orchestration` to `bundled-skill-renames.json` as aliases for `sunshine-cli` / `sunshine-orchestration`:** Rejected. The bundled skill installer treats aliases as former names of the same skill and migrates or removes existing folders under those names, which would destroy a side-by-side upstream Orca installation's skills.
- **Keep `orca-cli` and `orchestration` names and disambiguate only via `SUNSHINE_CLI_COMMAND`:** Rejected. Shared skill directories under `~/.agents/skills/` can only hold one `SKILL.md` per skill name, so both apps would repeatedly overwrite each other's discovery stubs.
- **Remove historical `orca-cli` / `orchestration` digests from `resources/skills/released-digests.json`:** Rejected. The digest ledger is strictly add-only (`verifyLedgerKeepsBase` fails closed on dropped digests), and preserving historical hashes keeps upgrade/forensics checks sound.

## Consequences

- Sunshine installs only `skills/sunshine-cli/SKILL.md` and `skills/sunshine-orchestration/SKILL.md` into user skill directories; upstream Orca's `orca-cli` and `orchestration` remain completely untouched.
- Agents invoking `$sunshine-cli` or `/sunshine-orchestration` never accidentally route commands to upstream `Orca.app` via inherited `ORCA_CLI_COMMAND`.
- Existing Sunshine users who previously installed `orca-cli` or `orchestration` from an earlier Sunshine build can install `sunshine-cli` and `sunshine-orchestration` fresh without automatic migration deleting upstream files.
