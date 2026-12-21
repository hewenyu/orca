import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ArrowUp, Bot, Crown, Loader2, Square, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  isActive,
  type DirectorEvent,
  type DirectorMode,
  type DirectorView
} from '../../../../shared/director/contract'
import { directorOf, MAX_MESSAGE } from '../../../../shared/director/team'

function eventTitle(kind: DirectorEvent['kind'], t: Translate) {
  switch (kind) {
    case 'dispatch':
      return t('director.dispatched', 'Dispatched')
    case 'accept':
      return t('director.accepted', 'Accepted')
    case 'revise':
      return t('director.revise', 'Revision requested')
    case 'report':
      return t('director.report', 'Delivery')
    case 'error':
      return t('director.issue', 'Needs attention')
    case 'finish':
      return t('director.finish', 'Final review')
    case 'plan':
      return t('director.planSaved', 'Workflow saved')
    case 'human':
    case 'director':
      return ''
  }
}

function Timeline({ events }: { events: DirectorEvent[] }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    if (list.current && follow.current) {
      list.current.scrollTop = list.current.scrollHeight
    }
  }, [events])
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
  return (
    <div
      ref={list}
      role="log"
      className="scrollbar-sleek flex-1 overflow-y-auto px-5 py-2"
      onScroll={(e) => {
        const el = e.currentTarget
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
      }}
    >
      {events.map((event) => {
        const Icon = event.kind === 'human' ? UserRound : event.kind === 'report' ? Bot : Crown
        return (
          <article key={event.id} className="space-y-1.5 py-3">
            <header className="flex items-center gap-1.5 text-xs">
              <Icon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">
                {event.actor || t('director.you', 'You')}
              </span>
              {event.target ? (
                <>
                  <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{event.target}</span>
                </>
              ) : null}
              <span className="truncate text-muted-foreground">{eventTitle(event.kind, t)}</span>
              <time className="ms-auto shrink-0 text-2xs text-muted-foreground">
                {time.format(event.at)}
              </time>
            </header>
            <div
              className={cn(
                'select-text text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
                event.kind === 'error' && 'text-destructive'
              )}
            >
              {event.text}
            </div>
          </article>
        )
      })}
    </div>
  )
}

type Props = {
  view: DirectorView
  mode: DirectorMode
  busy: boolean
  dirty: boolean
  send: (text: string, resume: boolean) => Promise<boolean>
  stop: () => void
  adjust: () => void
}

export function Conversation({ view, mode, busy, dirty, send, stop, adjust }: Props) {
  const t = useTranslate()
  const [drafts, setDrafts] = useState({ create: '', dev: '' })
  const text = drafts[mode]
  const setText = (value: string) => setDrafts((prev) => ({ ...prev, [mode]: value }))
  const { run } = view
  const lead = directorOf(view.team)
  const running = isActive(run?.phase)
  const blocked = run?.phase === 'blocked'
  const editing = mode === 'create' && run?.mode === 'dev' && (running || blocked)
  const monitoring = mode === 'dev' && run?.mode === 'dev' && running
  const resume = blocked && run.mode === mode
  const needsPlan = mode === 'dev' && (!view.saved || !view.team.steps.length)
  const disabled =
    busy ||
    view.editing ||
    dirty ||
    Boolean(view.configError) ||
    (!editing && (running || (blocked && !resume))) ||
    (needsPlan && !resume)
  const canSend = !disabled && (Boolean(text.trim()) || resume)
  const hint = editing
    ? t('director.editHint', 'Tell the director what should change after this delivery.')
    : resume
      ? t('director.resumeHint', 'Add context for the director or continue without a note.')
      : mode === 'dev'
        ? t('director.goalHint', 'What should this workflow deliver?')
        : t('director.chatHint', 'Discuss an idea, try a task or ask for a workflow.')
  const submit = async () => {
    if (canSend && (await send(text.trim(), resume))) {
      setText('')
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      {view.events.length ? (
        <Timeline events={view.events} />
      ) : (
        <div className="scrollbar-sleek flex flex-1 flex-col justify-center gap-3 overflow-y-auto px-7 py-5">
          <Crown className="size-5 text-muted-foreground" />
          <h3 className="text-base font-semibold [overflow-wrap:anywhere]">
            {t('director.talk', 'Talk to {{name}}', { name: lead.name })}
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {mode === 'create'
              ? t(
                  'director.explore',
                  'Your director can inspect this workspace, delegate a trial task and save a workflow based on your slot preferences.'
                )
              : t(
                  'director.execute',
                  'Your director will assign each step, inspect the delivery and contact you at completion or if blocked.'
                )}
          </p>
          {mode === 'create' ? (
            <Button
              variant="outline"
              size="sm"
              className="mt-2 w-fit max-w-full"
              onClick={() =>
                setText(
                  t(
                    'director.suggest',
                    'Inspect this repository and save a workflow using my slot preferences.'
                  )
                )
              }
            >
              {t('director.design', 'Draft a workflow with my director')}
            </Button>
          ) : null}
        </div>
      )}
      <div className="space-y-2 border-t p-4">
        {dirty ? (
          <p className="text-xs text-muted-foreground">
            {t('director.dirty', 'Save or discard your changes in Create mode before sending.')}
          </p>
        ) : null}
        {needsPlan && !dirty && !monitoring ? (
          <p className="text-xs text-muted-foreground">
            {t('director.needPlan', 'Save a workflow in Create mode before starting development.')}
          </p>
        ) : null}
        {view.editing ? (
          <p className="flex items-center gap-2 text-xs" role="status">
            <Loader2 className="size-3 motion-safe:animate-spin" />
            {t('director.editing', 'Director is updating the workflow…')}
          </p>
        ) : null}
        {monitoring ? (
          <p
            className="line-clamp-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]"
            title={run.goal}
          >
            {run.goal}
          </p>
        ) : (
          <Textarea
            aria-label={t('director.message', 'Message to director')}
            className="max-h-40 min-h-20 resize-y"
            value={text}
            maxLength={MAX_MESSAGE}
            disabled={busy}
            placeholder={hint}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                void submit()
              }
            }}
          />
        )}
        <div className="flex items-center gap-2">
          <span className="me-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Crown className="size-3.5 shrink-0" />
            <span className="truncate">{resume || run?.stepId ? run.director : lead.name}</span>
          </span>
          {running || blocked ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={stop}>
              <Square />
              {t('director.stop', 'Stop')}
            </Button>
          ) : null}
          {monitoring ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={adjust}>
              {t('director.adjust', 'Adjust workflow')}
            </Button>
          ) : (
            <Button size="sm" disabled={!canSend} onClick={() => void submit()}>
              {resume
                ? t('director.resume', 'Continue')
                : mode === 'dev'
                  ? t('director.start', 'Start development')
                  : t('director.send', 'Send')}
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
