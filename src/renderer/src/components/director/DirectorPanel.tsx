import { useCallback, useEffect, useRef, useState } from 'react'
import { GitBranch, Loader2, Network, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  isActive,
  type DirectorApi,
  type DirectorCommand,
  type DirectorMode,
  type DirectorView,
  type TeamSettings
} from '../../../../shared/director/contract'
import { TeamPane } from './TeamPane'
import { Conversation } from './Conversation'
import { Tool } from './Controls'

type Props = {
  api: DirectorApi
  worktreeId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onAttention: (attention: boolean) => void
}

function progress(view: DirectorView, t: Translate) {
  const { run } = view
  switch (run?.phase) {
    case 'planning':
      return t('director.planning', '{{name}} is planning', { name: run.director })
    case 'working':
      return t('director.working', '{{name}} is working', { name: run.worker })
    case 'reviewing':
      return t('director.reviewing', '{{name}} is reviewing', { name: run.director })
    case 'done':
      return t('director.done', 'Complete')
    case 'stopped':
      return t('director.stopped', 'Stopped')
    case 'blocked':
      return t('director.blocked', 'Blocked')
    case undefined:
      return view.saved ? t('director.ready', 'Ready') : t('director.draft', 'Draft')
  }
}

export default function DirectorPanel({ api, worktreeId, open, onOpenChange, onAttention }: Props) {
  const t = useTranslate()
  const [view, setView] = useState<DirectorView>()
  const [draft, setDraft] = useState<TeamSettings | null>(null)
  const [selection, setSelection] = useState<DirectorMode>()
  const [showTeam, setShowTeam] = useState(false)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const [error, setError] = useState('')
  const mode = selection ?? view?.run?.mode ?? 'create'

  const receive = useCallback(
    (next: DirectorView) => {
      setView((prev) => (prev && prev.sequence > next.sequence ? prev : next))
      onAttention(!open && (next.run?.phase === 'blocked' || next.run?.phase === 'done'))
    },
    [onAttention, open]
  )

  const reload = useCallback(() => {
    void api.request(worktreeId, { action: 'read' }).then(
      (next) => {
        receive(next)
        setError('')
      },
      (reason: unknown) => setError(String(reason))
    )
  }, [api, receive, worktreeId])

  useEffect(
    () =>
      api.onChange((id, next) => {
        if (id === worktreeId) {
          receive(next)
        }
      }),
    [api, worktreeId, receive]
  )
  useEffect(() => {
    if (open) {
      reload()
    }
  }, [open, reload])

  async function request(command: DirectorCommand) {
    if (sending.current) {
      return false
    }
    sending.current = true
    setBusy(true)
    setError('')
    let success = false
    try {
      receive(await api.request(worktreeId, command))
      success = true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    sending.current = false
    setBusy(false)
    return success
  }

  async function save() {
    const value = draft ?? view
    if (!value) {
      return
    }
    const launches = value.launches.map((item) => ({ ...item, args: item.args.filter(Boolean) }))
    if (await request({ action: 'save', team: value.team, launches, revision: value.revision })) {
      setDraft(null)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:w-full sm:max-w-[960px]" data-director-panel="">
        <div className="border-b">
          <SheetHeader>
            <div className="flex items-center gap-3 pe-8">
              <Network className="size-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <SheetTitle>{t('director.title', 'Agent orchestration')}</SheetTitle>
                <SheetDescription>
                  <span className="flex items-center gap-1">
                    <GitBranch className="size-3 shrink-0" />
                    <span className="truncate font-mono">
                      {view?.worktree ?? t('director.local', 'Local workspace')}
                    </span>
                  </span>
                </SheetDescription>
              </div>
              <Tool
                label={t('director.reload', 'Reload team from disk')}
                onClick={reload}
                disabled={busy}
              >
                <RefreshCw />
              </Tool>
            </div>
          </SheetHeader>
        </div>
        {error || view?.configError ? (
          <div
            role="alert"
            className="scrollbar-sleek max-h-28 overflow-y-auto border-b px-5 py-3 text-xs whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]"
          >
            {error || view?.configError}
          </div>
        ) : null}
        {view ? (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3">
              <Tabs
                value={mode}
                onValueChange={(next) => setSelection(next === 'dev' ? 'dev' : 'create')}
              >
                <TabsList size="sm">
                  <TabsTrigger value="create">{t('director.create', 'Create')}</TabsTrigger>
                  <TabsTrigger value="dev">{t('director.dev', 'Develop')}</TabsTrigger>
                </TabsList>
              </Tabs>
              <Badge variant="secondary" className="max-w-full">
                {isActive(view.run?.phase) ? (
                  <Loader2 className="motion-safe:animate-spin" />
                ) : null}
                <span className="truncate" role="status">
                  {progress(view, t)}
                </span>
              </Badge>
              <Button
                size="xs"
                variant="outline"
                className="ms-auto md:hidden"
                onClick={() => setShowTeam(!showTeam)}
              >
                <SlidersHorizontal />
                {showTeam ? t('director.chat', 'Conversation') : t('director.team', 'Team')}
              </Button>
            </div>
            {view.run?.pendingChanges ? (
              <div className="border-b bg-muted px-5 py-2 text-xs" role="status">
                {t(
                  'director.pending',
                  '{{director}} will review this delivery. Changes apply to the next dispatch.',
                  { director: view.run.director }
                )}
              </div>
            ) : null}
            <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(0,1fr)_minmax(340px,40%)]">
              <div className={cn('min-h-0 min-w-0', showTeam && 'hidden md:block')}>
                <Conversation
                  mode={mode}
                  view={view}
                  busy={busy}
                  dirty={Boolean(draft)}
                  send={(text, resume) =>
                    resume && view.run
                      ? request({ action: 'resume', text, runId: view.run.id })
                      : request({ action: 'send', mode, text, revision: view.revision })
                  }
                  adjust={() => setSelection('create')}
                  stop={() => {
                    if (view.run) {
                      void request({ action: 'stop', runId: view.run.id })
                    }
                  }}
                />
              </div>
              <aside
                className={cn(
                  'min-h-0 min-w-0 bg-background md:border-s',
                  !showTeam && 'hidden md:block'
                )}
              >
                <TeamPane
                  view={view}
                  mode={mode}
                  draft={draft}
                  busy={busy}
                  change={setDraft}
                  save={() => void save()}
                />
              </aside>
            </div>
          </>
        ) : !error ? (
          <Loader2 className="m-auto size-5 motion-safe:animate-spin" />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
