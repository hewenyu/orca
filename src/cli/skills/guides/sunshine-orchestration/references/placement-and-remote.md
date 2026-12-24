# Local workspace placement

Sunshine runs all orchestration locally on this machine. Only the Layer 1 Leader
may place and start Layer 2 Frontline Workers; dispatched Layer 2 workers are
refused from calling `worker-start` or `worktree create` to spawn Layer 3
workers.

## Git worktrees vs. folder workspaces

- Folder workspaces are valid. `new-child` and `new-top-level` create **Git
  worktrees only**, never inside a plain folder project; never `git init` a
  user's folder.
- Inside a plain folder project, stay in `--worktree current` or pass an
  existing workspace selector.
- From a multi-repo folder workspace, `new-child` nests a new Git worktree under
  the folder and requires `--repo id:<repoId>` naming the Git repo to create the
  worktree in (`SUNSHINE repo list --json` gives the id).

## Choosing `--worktree` and `--repo`

Local `current`, `new-child`, and `new-top-level` stay in the caller's project
by default; `new-child` also uses the caller's workspace as its parent.

- **Same-project Git work:** omit `--repo`.
- **Multi-repo folder workspace or another local project:** pass
  `--repo id:<repoId>` (the project visible in the app UI is not necessarily the
  caller's project).
- **Existing workspace:** pass `--worktree current` for your own workspace, or
  `--worktree <selector>` for another local workspace the user named or an
  in-progress lane from `SUNSHINE worktree ps --json`, and omit `--repo`. If
  that selector does not resolve locally, stop and tell the user.
- **Direct `worktree create` (one-way handoff, no worker supervision):**
  likewise omit `--repo`/`--project` for same-project work and use
  `--parent-worktree active` when requesting a child of the current workspace.

```text
# Reuse the current local workspace.
SUNSHINE orchestration worker-start --task <task_id> --worktree current --agent <agent>

# Child Git worktree nested under the current worktree.
SUNSHINE orchestration worker-start --task <task_id> --worktree new-child --name <short-name> --agent <agent> --setup run

# Top-level Git worktree in a specific local repo with no parent.
SUNSHINE orchestration worker-start --task <task_id> --worktree new-top-level --repo id:<repoId> --name <short-name> --agent <agent> --setup run
```

`--name` is optional: without it Sunshine picks a name as it does for an unnamed
workspace, and the start output names the workspace it created.

`<agent>` must be one of the 3 supported Sunshine agents: `antigravity`
(`agy`), `claude`, or `codex`.

## Addressing workers

After start, address a Layer 2 worker by its Dispatch ID
(`dispatch:<dispatch_id>`), never by a terminal handle. When a finished or
closed worker belongs to this Run, send follow-up work to
`dispatch:<dispatch_id>` rather than starting a second worker in the same
workspace.
