import type { Translate } from '@/i18n/use-translate'
import type { SlashCommandDescriptionCopy } from './native-chat-slash-command-descriptions'

/** [command or skill name, catalog key suffix, exact English the agent or SKILL.md reports]. */
export type DescriptionCatalogEntry = readonly [name: string, keySuffix: string, english: string]

// Only translate descriptions shipped with this build. Other skills retain their author's wording.
export const BUNDLED_SKILL_ENTRIES: readonly DescriptionCatalogEntry[] = [
  [
    'yueban-cli',
    'yuebanCli',
    "Inspect local projects, worktrees and terminals using the Yueban IDE CLI. Use for local workspace operations and for understanding a project's two-layer workflow."
  ],
  [
    'yueban-computer-use',
    'yuebanComputerUse',
    "Drives the GUI of a local app window in the background through `yueban computer`, without bringing it forward or taking the user's keyboard and pointer where the platform allows: accessibility tree, clicks, typing, menus, dialogs, and screenshots in native apps and external browser windows (Chrome, Edge, Safari) or webviews. Prefer a programmatic path (shell, filesystem, git, HTTP, existing CLIs) whenever it can complete the task. Use only when an app window needs GUI control those cannot reach."
  ],
  [
    'yueban-emulator-android',
    'yuebanEmulatorAndroid',
    'Android device and emulator control from inside Yueban IDE over adb, with the live device view in Yueban IDE’s emulator pane. Use when driving an adb-connected emulator or phone on Windows, Linux, or macOS: booting AVDs, taps, swipes, typing, hardware buttons, rotation, app install and launch, runtime permissions, the accessibility tree, and logcat. For an iOS simulator use the iOS emulator skill; build the APK with Gradle first. license: Apache-2.0'
  ],
  [
    'yueban-emulator',
    'yuebanEmulator',
    'iOS Simulator control from inside Yueban IDE, with the live device view in Yueban IDE’s emulator pane. Use when driving a booted Apple Simulator on macOS: taps, gestures, typing, hardware buttons, rotation, and the accessibility tree, or when an iOS change needs simulator evidence. For an Android device or emulator use the Android emulator skill; build and install the app with xcodebuild or simctl first. license: Apache-2.0'
  ],
  [
    'yueban-plugin-authoring',
    'yuebanPluginAuthoring',
    'Build, debug, test, and publish Yueban IDE plugins end to end: app, terminal, and icon themes, syntaxes, language packs, custom editors, HTML or TSX components sidebar panels, palette commands and shortcuts, and Node worker commands that react to workspace and agent events. Use when the user asks to make, change, fix, or ship a Yueban IDE plugin, to add a panel, command, theme, editor, or language to Yueban IDE, or works in a folder with an orca-plugin.json. Use `yueban-cli` only to list, enable, or disable plugins that are already installed.'
  ]
]

function toDescriptionCopy(
  entries: readonly DescriptionCatalogEntry[],
  resolve: (keySuffix: string, english: string, t: Translate) => string
): SlashCommandDescriptionCopy {
  const copy: SlashCommandDescriptionCopy = {}
  for (const [name, keySuffix, english] of entries) {
    copy[name] ??= {}
    copy[name][english] = (t) => resolve(keySuffix, english, t)
  }
  return copy
}

// Keys are source-defaulted (localization-surfaces.mjs), so English never ships in the boot catalog.
export const BUNDLED_SKILL_DESCRIPTIONS = toDescriptionCopy(
  BUNDLED_SKILL_ENTRIES,
  (keySuffix, english, t) =>
    t(`components.native-chat.builtinSkillDescriptions.${keySuffix}`, english)
)
