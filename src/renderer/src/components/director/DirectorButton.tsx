import { Suspense, useState } from 'react'
import { Network } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useAppStoreKey } from '@/store/use-app-store-keys'

const DirectorPanel = lazyWithRetry(() => import('./DirectorPanel'))

export function DirectorButton({ worktreeId }: { worktreeId: string }) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [attention, setAttention] = useState(false)
  const host = useAppStoreKey('activeWorkspaceExecutionHostId')
  const api = window.api?.director
  if (!api || (host && host !== 'local')) {
    return null
  }
  const label = t('director.title', 'Agent orchestration')
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="strip-icon"
            size="strip-pill"
            aria-label={label}
            data-director-open=""
            className="relative"
            onClick={() => {
              setMounted(true)
              setOpen(true)
            }}
          >
            <Network className="size-4" />
            <span className="hidden text-xs @min-[420px]/tab-strip:inline">
              {t('director.entry', 'Orchestrate')}
            </span>
            {attention && !open ? (
              <span className="absolute end-0 top-0 size-1.5 rounded-full bg-foreground" />
            ) : null}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      {mounted ? (
        <Suspense fallback={null}>
          <DirectorPanel
            key={worktreeId}
            api={api}
            worktreeId={worktreeId}
            open={open}
            onOpenChange={setOpen}
            onAttention={setAttention}
          />
        </Suspense>
      ) : null}
    </>
  )
}
