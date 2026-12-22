---
name: yueban-computer-use
description: >-
  Drives the GUI of a local app window in the background through `yueban computer`,
  without bringing it forward or taking the user's keyboard and pointer where the
  platform allows: accessibility tree, clicks, typing, menus, dialogs, and screenshots
  in native apps and external browser windows (Chrome, Edge, Safari) or webviews.
  Prefer a programmatic path (shell, filesystem, git, HTTP, existing CLIs) whenever
  it can complete the task. Use only when an app window needs GUI control those
  cannot reach.
---

# Yueban IDE Computer Use

This discovery stub loads the version-matched guide from the Yueban IDE executable used for this session.

## Find the local CLI

Use the executable specified by `ORCA_CLI_COMMAND` when Yueban IDE provides it.
Otherwise use `yueban-ide` on Linux, `yueban` on macOS or Windows, or `yueban-dev`
for a development build. Substitute that executable for `ORCA` in examples.

## Load the version-matched guide before running Yueban IDE commands

```text
ORCA skills get yueban-computer-use
```

If the CLI is unavailable, report the missing command. Use `--help` to check the
installed version's commands and options. Do not install software or change
accounts to recover from a missing command.
