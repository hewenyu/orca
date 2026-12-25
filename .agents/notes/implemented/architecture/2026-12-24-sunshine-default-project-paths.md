# Agent Note: Default new Sunshine projects and workspaces under ~/sunshine, keeping ~/orca as a recognized stock path

Status: implemented

## Problem

After the Sunshine rebrand, Create project, first-run Home, and the default worktree directory still used `~/orca/projects`, `~/orca/workspaces`, and the `~/Orca Home` fallback. New profiles therefore wrote user-visible folders under the upstream product name, while existing Sunshine profiles already persisted those `~/orca/...` defaults.

## Decision

New profiles use `~/sunshine/projects` for Home and Create project, and `~/sunshine/workspaces` for worktrees. Home falls back to `~/Sunshine Home` when the projects directory cannot be reserved. Create project still treats a saved `~/orca/workspaces` directory as an untouched stock default so upgraded profiles keep landing new projects in the projects folder rather than inside the worktree root. When `~/sunshine/projects` is not an existing directory and `~/orca/projects` is a directory, Home reservation and Create project keep using the legacy projects folder. A file at either candidate path is ignored. WSL workspace classification recognizes both `sunshine/workspaces` and legacy `orca/workspaces` roots. Existing profiles keep their persisted directories; this change does not migrate folders already on disk.

## Alternatives considered

- **Keep `~/orca/projects` and `~/orca/workspaces`:** Rejected because those paths are user-visible leftovers of the upstream brand after the Sunshine rebrand.
- **Rewrite persisted `~/orca/...` settings and move existing folders on upgrade:** Rejected because moving Home and worktrees is destructive and unnecessary for profiles that already work.
- **Treat only `~/sunshine/workspaces` as stock:** Rejected because upgraded profiles with the old default worktree directory would then be treated as a custom location, and Create project would nest new projects inside `~/orca/workspaces`.

## Consequences

- Fresh Sunshine profiles create Home under `~/sunshine/projects/Home` and worktrees under `~/sunshine/workspaces`.
- Profiles that already have `~/orca/projects` as a directory and no `~/sunshine/projects` directory keep creating new projects in the existing projects folder.
- Profiles that already saved `~/orca/workspaces` keep that worktree root; Create project still suggests the projects directory instead of the worktree root.
- Tests and golden journeys that pinned the old default Home path now pin `sunshine/projects/Home`.
