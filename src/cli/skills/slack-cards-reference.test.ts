import { expect, it, vi } from 'vitest'
import { main } from '../index'

it('does not serve the stripped Slack cards reference in Phase 1', async () => {
  const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  const stderr = vi.spyOn(console, 'error').mockImplementation(() => {})
  const exitCode = process.exitCode
  try {
    await main(['skills', 'get', 'sunshine-cli', '--reference', 'slack-cards'])
    expect(process.exitCode).toBe(1)
    expect(stdout).not.toHaveBeenCalled()
    expect(stderr.mock.calls.flat().map(String).join('\n')).toContain('has no bundled references')
  } finally {
    stdout.mockRestore()
    stderr.mockRestore()
    process.exitCode = exitCode
  }
})
