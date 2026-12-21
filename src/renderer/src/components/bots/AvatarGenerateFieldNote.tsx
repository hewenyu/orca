import React from 'react'
import { ChevronDown, CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { AgentIconLabel } from '@/components/agent/agent-combobox-items'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import type {
  AvatarGenerationFailure,
  AvatarImageAgent,
  AvatarImageAgentStatus
} from '../../../../shared/avatar-generation/avatar-generation-contract'

function useFailureMessage(): (failure: AvatarGenerationFailure, agent: string) => string {
  const t = useTranslate()
  return (failure, agent) => {
    switch (failure) {
      case 'signed-out':
        return t(
          'bots.avatar.generate.signedOut',
          "{{agent}} isn't signed in. Sign in to it, then try again.",
          { agent }
        )
      case 'usage-limit':
        return t(
          'bots.avatar.generate.usageLimit',
          '{{agent}} hit its usage limit. Try again later.',
          { agent }
        )
      case 'no-image':
        return t(
          'bots.avatar.generate.noImage',
          "{{agent}} didn't make an image. Try rewording your description.",
          { agent }
        )
      case 'timed-out':
        return t('bots.avatar.generate.timedOut', '{{agent}} took too long. Try again.', {
          agent
        })
      case 'unavailable':
        return t('bots.avatar.generate.unavailable', 'No installed agent can make images.')
      case 'failed':
      case 'canceled':
        return t('bots.avatar.generate.failed', "{{agent}} couldn't make an image. Try again.", {
          agent
        })
    }
  }
}

/** Why the last run made no picture, for the line under the field. */
export type FieldNote = { failure: AvatarGenerationFailure; agent: AvatarImageAgent | null }

export function sameNote(a: FieldNote, b: FieldNote | null): boolean {
  return b !== null && a.failure === b.failure && a.agent === b.agent
}

export function AvatarGenerateAgentMenu({
  agent,
  agents,
  disabled,
  onSelectAgent
}: {
  agent: AvatarImageAgent | null
  agents: readonly AvatarImageAgentStatus[]
  disabled: boolean
  onSelectAgent: (agent: AvatarImageAgent) => void
}): React.JSX.Element {
  const t = useTranslate()
  if (!agent) {
    return <span />
  }
  const ready = agents.filter((entry) => entry.status === 'ready')
  if (ready.length < 2) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 px-1.5 text-xs text-muted-foreground">
        <AgentIcon agent={agent} size={14} />
        <span className="truncate">{getAgentLabel(agent)}</span>
      </span>
    )
  }
  const label = getAgentLabel(agent)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost-muted-disclosure"
          size="xs"
          disabled={disabled}
          aria-label={t('bots.avatar.generate.agent', 'Generate with {{agent}}', {
            agent: label
          })}
          className="min-w-0 shrink"
        >
          <span
            aria-hidden
            className="inline-flex size-3.5 shrink-0 items-center justify-center [&_img]:size-3.5 [&_svg]:size-3.5!"
          >
            <AgentIcon agent={agent} size={14} />
          </span>
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3 shrink-0 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        {ready.map((entry) => {
          const entryLabel = getAgentLabel(entry.agent)
          return (
            <DropdownMenuItem
              key={entry.agent}
              data-current={entry.agent === agent ? 'true' : undefined}
              aria-current={entry.agent === agent ? 'true' : undefined}
              onSelect={() => onSelectAgent(entry.agent)}
            >
              <AgentIconLabel
                icon={<AgentIcon agent={entry.agent} size={14} />}
                label={entryLabel}
              />
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function FieldNoteLine({ note }: { note: FieldNote }): React.JSX.Element {
  const failureMessage = useFailureMessage()
  return (
    <p
      role="alert"
      className="mt-1.5 flex items-start gap-1.5 text-xs leading-snug text-destructive"
    >
      <CircleAlert className="mt-px size-3.5 shrink-0" />
      {failureMessage(note.failure, note.agent ? getAgentLabel(note.agent) : '')}
    </p>
  )
}
