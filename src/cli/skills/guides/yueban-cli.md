---
name: yueban-cli
description: >-
  Inspect local projects, worktrees and terminals using the Yueban IDE CLI.
  Use for local workspace operations and for understanding a project's two-layer workflow.
---

# Yueban CLI

Substitute your local CLI executable for `ORCA`. For supported commands, run
`ORCA --help` and `ORCA <command> --help`. Use `--json` for machine-readable output.

## Identify the workspace

Use `ORCA status --json` to check the desktop connection and `ORCA repo list --json`
to find the correct local project. Inspect `ORCA worktree list --json` before
creating a new worktree. Read the repository's instructions and use the checks
already defined in the project. Respect existing changes.

## Work with a director

The project records its team in `.orca/team.json`. Treat slot IDs as identities.
Two slots using the same executable or model can have different roles and separate
sessions. Only the director dispatches workers through the IDE and reviews each
result. A worker returns its deliverable, evidence and any blockers to that
director. Keep the harness's native subagents inside the current task.

In Create mode, the director can propose a revised team and workflow. In Dev mode,
the director reviews the current worker's response before assigning another step.
An edit to a running workflow takes effect at the next handoff.

## Local tools

Use Git in the target worktree. For GitHub operations use the user's configured
`gh` command. If the CLI is missing or authorization is required, report that
blocker. Leave model selection and credentials with the user's harness.
