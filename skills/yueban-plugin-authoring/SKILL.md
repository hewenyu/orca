---
name: yueban-plugin-authoring
description: >-
  Build, debug, test, and publish Yueban IDE plugins end to end: app, terminal, and icon themes,
  syntaxes, language packs, custom editors, HTML or TSX components sidebar panels, palette
  commands and shortcuts, and Node worker commands that react to workspace and agent events.
  Use when the user asks to make, change, fix, or ship a Yueban IDE plugin, to add a panel,
  command, theme, editor, or language to Yueban IDE, or works in a folder with an orca-plugin.json.
  Use `yueban-cli` only to list, enable, or disable plugins that are already installed.
---

# Yueban IDE Plugin Authoring

This discovery stub loads the version-matched guide from the Yueban IDE executable used for this session.

## Find the local CLI

Use the executable specified by `ORCA_CLI_COMMAND` when Yueban IDE provides it.
Otherwise use `yueban-ide` on Linux, `yueban` on macOS or Windows, or `yueban-dev`
for a development build. Substitute that executable for `ORCA` in examples.

## Load the version-matched guide before running Yueban IDE commands

```text
ORCA skills get yueban-plugin-authoring
```

If the CLI is unavailable, report the missing command. Use `--help` to check the
installed version's commands and options. Do not install software or change
accounts to recover from a missing command.
