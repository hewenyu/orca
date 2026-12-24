# Low-level topology (Layer 1 Leader only)

Only the **Layer 1 Leader** may run `dispatch` or `worker-start`. Dispatched
Layer 2 workers are refused under Sunshine's strict two-layer topology.

```text
SUNSHINE terminal create --worktree active --title <task_name> --command "<agent_command>" --json
SUNSHINE terminal wait --terminal <handle> --for tui-idle --timeout-ms 60000 --json
SUNSHINE orchestration dispatch --task <task_id> --to <handle> --inject
```

To give a Task to a terminal or chat Sunshine did not start:

```text
SUNSHINE orchestration worker-start --task <task_id> --terminal <handle> --json
```

In a busy chat, a new Task assigned with `dispatch --inject` or
`worker-start --terminal` waits as a card until the current turn ends.
To steer that turn where the provider supports it, use
`SUNSHINE orchestration send --to dispatch:<dispatch_id> --subject '<topic>' --body '<message>'`. In cmd.exe use plain words with double quotes, as in `--subject "Update" --body "Please check again"`.
