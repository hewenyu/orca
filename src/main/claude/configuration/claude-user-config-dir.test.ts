import { expect, it } from 'vitest'
import { readUserClaudeConfigDir, readUserClaudeConfigDirAsSet } from './claude-user-config-dir'

it('handles Windows case-insensitive CLAUDE_CONFIG_DIR env keys and injected path casing', () => {
  expect(
    readUserClaudeConfigDirAsSet(
      {
        claude_config_dir: 'c:\\Users\\Alice\\orca\\claude-profiles\\a\\home',
        ORCA_CLAUDE_INJECTED_CONFIG_DIR: 'C:\\Users\\Alice\\orca\\claude-profiles\\a\\home',
        orca_claude_user_config_dir: 'C:\\Users\\Alice\\.claude-custom'
      },
      'win32'
    )
  ).toBe('C:\\Users\\Alice\\.claude-custom')
  expect(readUserClaudeConfigDir({ claude_config_dir: 'C:\\Users\\Alice\\.work' }, 'win32')).toBe(
    'C:\\Users\\Alice\\.work'
  )
})
