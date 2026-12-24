# Coordinator loop (Layer 1 Leader only)

Only the **Layer 1 Leader** may create Runs, create Tasks, switch active Runs,
or launch Layer 2 Frontline Workers. Dispatched Layer 2 workers are refused from
calling `run-create`, `run-use`, `task-create`, and `worker-start`.

## Task DAGs

A Task needs a Run, so create one first. Workers editing the same files at once
need separate workspaces.

```text
SUNSHINE orchestration run-create --objective "<goal>"
SUNSHINE orchestration task-create --spec "<dependent work>" --deps <json_array>
SUNSHINE orchestration task-list --ready --brief
SUNSHINE orchestration worker-start --task <task_id> --worktree current --agent <agent>
```

On every wake, start the Tasks `task-list --ready` shows.

## Several Runs

A later `run-create` keeps your earlier Runs: their mail still wakes you, but
commands without `--run` use the newest Run, so pass `--run <id>` for an earlier
one. `run-use` keeps only the Run it names.
