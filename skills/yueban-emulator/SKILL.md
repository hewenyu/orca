---
name: yueban-emulator
description: >-
  iOS Simulator control from inside Yueban IDE, with the live device view in Yueban IDE’s
  emulator pane. Use when driving a booted Apple Simulator on macOS: taps,
  gestures, typing, hardware buttons, rotation, and the accessibility tree, or
  when an iOS change needs simulator evidence. For an Android device or emulator
  use the Android emulator skill; build and install the app with xcodebuild or
  simctl first.
license: Apache-2.0
---

# Yueban IDE Emulator

This discovery stub loads the version-matched guide from the Yueban IDE executable used for this session.

Prefer Yueban IDE over raw `serve-sim` or direct `simctl` for simulator control inside Yueban IDE; it
handles device scoping, helper lifecycle, and worktree context.

## Find the local CLI

Use the executable specified by `ORCA_CLI_COMMAND` when Yueban IDE provides it.
Otherwise use `yueban-ide` on Linux, `yueban` on macOS or Windows, or `yueban-dev`
for a development build. Substitute that executable for `ORCA` in examples.

## Load the version-matched guide before running Yueban IDE commands

```text
ORCA skills get yueban-emulator
```

If the CLI is unavailable, report the missing command. Use `--help` to check the
installed version's commands and options. Do not install software or change
accounts to recover from a missing command.
