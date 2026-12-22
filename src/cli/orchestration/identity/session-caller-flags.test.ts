import { describe, expect, it } from 'vitest'
import type { CommandSpec } from '../../discovery/command-spec'
import { refuseConflictingSessionCallerFlags } from './session-caller-flags'

const env = { ORCA_AGENT_SESSION_ID: '4a1f6c2e-8b3d-4e7a-9c15-0d2b6e8f1a37' }
const spec: CommandSpec = {
  path: ['session'],
  usage: 'session --from <id>',
  summary: 'Caller identity test',
  allowedFlags: ['from'],
  identityFlagRoles: { from: 'caller' }
}
const refuse = (from: string) => () =>
  refuseConflictingSessionCallerFlags(spec, new Map([['from', from]]), env)

describe("a session's caller flags", () => {
  it('accepts only the caller itself, including when legacy wake aliases are supplied', () => {
    expect(refuse(env.ORCA_AGENT_SESSION_ID)).not.toThrow()
    for (const caller of ['term_other', 'orca:background-tasks', 'orca-bg-wake']) {
      expect(refuse(caller)).toThrow(/would act as a different caller/)
    }
  })
})
