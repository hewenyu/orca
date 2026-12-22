---
name: yueban-emulator-android
description: >-
  Android device and emulator control from inside Yueban IDE over adb, with the live
  device view in Yueban IDE’s emulator pane. Use when driving an adb-connected emulator
  or phone on Windows, Linux, or macOS: booting AVDs, taps, swipes, typing,
  hardware buttons, rotation, app install and launch, runtime permissions, the
  accessibility tree, and logcat. For an iOS simulator use the iOS emulator
  skill; build the APK with Gradle first.
license: Apache-2.0
---

# Yueban IDE Emulator (Android)

This discovery stub loads the version-matched guide from the Yueban IDE executable used for this session.

## Find the local CLI

Use the executable specified by `ORCA_CLI_COMMAND` when Yueban IDE provides it.
Otherwise use `yueban-ide` on Linux, `yueban` on macOS or Windows, or `yueban-dev`
for a development build. Substitute that executable for `ORCA` in examples.

## Load the version-matched guide before running Yueban IDE commands

```text
ORCA skills get yueban-emulator-android
```

If the CLI is unavailable, report the missing command. Use `--help` to check the
installed version's commands and options. Do not install software or change
accounts to recover from a missing command.
