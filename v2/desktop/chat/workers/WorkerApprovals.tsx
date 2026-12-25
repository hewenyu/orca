/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../../i18n/language'
import { computed, effect, Scroll, signal, View, token } from 'nsh'
import { Button } from 'nsh/base'
import { workerApprovalTimeLeft } from '../../../../src/shared/orchestration/approvals/worker-approval-time-left'
import {
  workerApprovalOfferedDecisions,
  type WorkerApprovalAnswerDecision
} from '../../../../src/shared/orchestration/approvals/worker-approval-payload'
import {
  workerApprovalRecord,
  type WorkerApprovalRecordSentence
} from '../../../../src/shared/orchestration/approvals/worker-approval-record'
import { Icon, Label, Tool } from '../../ui/controls'
import { RequestDetails, SecuritySurface } from '../SecuritySurface'
import { CodeFence } from '../CodeFence'
import type { ChatProps } from '../session'
import { canAnswer } from './controller'
import { terminalOnly } from './approval-list'
import { openParty } from './navigate'
import { approvalKey, type Approval } from './feed'

const decisions: Record<WorkerApprovalAnswerDecision, string> = {
  allow: 'Allow',
  allowForSession: 'Allow for this session',
  deny: 'Deny'
}
const lines: Record<WorkerApprovalRecordSentence, string> = {
  youAllowedFor: 'You allowed',
  youDeniedFor: 'You denied',
  coordinatorAllowed: 'Leader allowed',
  coordinatorDenied: 'Leader denied',
  allowedInTerminal: 'Allowed in terminal',
  deniedInTerminal: 'Denied in terminal',
  allowedInChat: 'Allowed in chat',
  deniedInChat: 'Denied in chat',
  autoDenied: 'Timed out',
  waitsInTerminal: 'Waiting in terminal',
  workerEnded: 'Worker ended',
  closedUnnamed: 'Closed'
}
type Actions = {
  run: (job: Promise<unknown>) => void
  open: (item: Approval) => void
}
export function Receipt(props: Actions & { item: Approval }) {
  const saved = computed(() => workerApprovalRecord(props.item.approval))
  return (
    <View style={{ gap: 3 }}>
      <View class="flex-row items-center" style={{ gap: 6 }}>
        <Icon
          name="ShieldCheck"
          size={13}
          ink={saved().tone === 'denied' ? 'notice' : 'muted-foreground'}
        />
        <Label
          ink="muted-foreground"
          lines={0}
          grow
          size={12}
        >{`${tr(lines[saved().sentence])} · ${saved().tool} · ${props.item.worker.label}${props.item.approval.outcome?.forSession ? ` · ${tr('This session')}` : ''}`}</Label>
        <Tool
          name="ArrowUpRight"
          label={tr('Open worker')}
          size={13}
          onPress={() => props.open(props.item)}
        />
      </View>
      <If when={saved().reason}>
        {(reason) => (
          <Label size={12} lines={0}>
            {reason().text}
          </Label>
        )}
      </If>
    </View>
  )
}
export function WorkerDecision(
  props: Actions & {
    item: Approval
    disabled: boolean
    later: () => void
    answer: (item: Approval, decision: WorkerApprovalAnswerDecision) => void
  }
) {
  const now = signal(0)
  const confirm = signal(false)
  const request = () => props.item.approval
  const disabled = () => props.disabled || !canAnswer(props.item, now())
  const countdown = () => workerApprovalTimeLeft(request().expiresAt, now())
  effect(() => {
    if (terminalOnly(props.item) || !request().expiresAt) {
      return
    }
    const tick = () => now.set(Date.now())
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  })
  effect(() => {
    if (disabled()) {
      confirm.set(false)
    }
  })
  function choose(decision: WorkerApprovalAnswerDecision) {
    if (disabled() || !canAnswer(props.item)) {
      return
    }
    if (decision === 'allowForSession' && !confirm()) {
      confirm.set(true)
      return
    }
    confirm.set(false)
    props.answer(props.item, decision)
  }
  return (
    <SecuritySurface testID="worker-prompt">
      <View class="flex-row items-center" style={{ gap: 6 }}>
        <Icon name="ShieldCheck" ink="foreground" />
        <Label weight={500} grow lines={0}>
          {request().summary.title}
        </Label>
        <Button testID="worker-later" onPress={props.later}>
          <Label size={12} ink="muted-foreground" lines={0}>
            {tr('Not now')}
          </Label>
        </Button>
      </View>
      <RequestDetails>
        <View class="flex-row items-center" style={{ gap: 7 }}>
          <Label size={12} ink="muted-foreground" lines={0}>
            {tr('Worker · {{name}}', { name: props.item.worker.label })}
          </Label>
        </View>
        <If when={request().summary.reason}>
          {(reason) => (
            <Label size={12} lines={0}>
              {reason()}
            </Label>
          )}
        </If>
        <If when={request().summary.detail}>
          {(detail) => (
            <CodeFence
              literal
              code={detail()}
              language={request().summary.tool || 'Request'}
              run={props.run}
            />
          )}
        </If>
      </RequestDetails>
      <View class="flex-row items-center" style={{ gap: 6, flexWrap: 'wrap' }}>
        <If when={!terminalOnly(props.item)}>
          <Label size={12} ink="notice" grow lines={0}>
            {tr(
              'This summary may omit details. Open the worker to review the full request before approving.'
            )}
          </Label>
        </If>
        <Button
          testID="worker-open"
          onPress={() => props.open(props.item)}
          style={{ maxWidth: '100%' }}
        >
          <Label size={12} weight={500} ink="focus" lines={0}>
            {tr('Open worker')}
          </Label>
        </Button>
      </View>
      <If when={terminalOnly(props.item)}>
        <Label size={12} ink="notice" lines={0}>
          {tr('Open the worker to answer this request in its terminal.')}
        </Label>
      </If>
      <If when={!terminalOnly(props.item) && request().personOnly}>
        <Label size={12} ink="notice" lines={0}>
          {tr('Only you can approve this request.')}
        </Label>
      </If>
      <If when={request().fromHelper}>
        <Label size={12} ink="muted-foreground" lines={0}>
          {tr('Requested by a helper inside the worker.')}
        </Label>
      </If>
      <If when={!terminalOnly(props.item) && request().expiresAt}>
        <Label size={12} ink="notice" lines={0}>
          {countdown()
            ? tr('Automatic denial in {{time}}', { time: countdown() ?? '' })
            : tr('Expired · awaiting the host')}
        </Label>
      </If>
      <View class="flex-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <Each
          of={terminalOnly(props.item) ? [] : workerApprovalOfferedDecisions(request())}
          key={(choice) => choice}
        >
          {(choice) => (
            <Button
              testID={`worker-${choice()}`}
              disabled={disabled()}
              onPress={() => choose(choice())}
              style={{
                maxWidth: '100%',
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 5,
                opacity: disabled() ? 0.45 : 1,
                backgroundColor: token(choice() === 'allow' ? 'foreground' : 'muted'),
                borderWidth: 1,
                borderColor:
                  choice() === 'allowForSession' && confirm() ? token('notice') : 'transparent'
              }}
              hoverStyle={{ backgroundColor: token(choice() === 'allow' ? 'primary' : 'accent') }}
            >
              <Label
                size={12}
                lines={0}
                weight={500}
                ink={choice() === 'allow' ? 'background' : 'foreground'}
              >
                {choice() === 'allowForSession' && confirm()
                  ? tr('Confirm session access')
                  : tr(decisions[choice()])}
              </Label>
            </Button>
          )}
        </Each>
      </View>
    </SecuritySurface>
  )
}
export function WorkerApprovals(props: ChatProps) {
  const { chat } = props
  const { workers, app } = chat
  const { feed } = workers
  const { folded } = workers
  const current = () => workers.shown()
  const shown = () => (current() && approvalKey(current()) !== folded() ? [current()] : [])
  function open(item: Approval) {
    const target = item.worker.openTarget
    const address = target?.kind === 'terminal' ? target.handle : item.approval.worker.handle
    app.run(openParty(app, address, item.worker.agentKind))
  }
  return (
    <If when={feed.pending().length || feed.history()}>
      <Scroll style={{ maxHeight: 380, flexShrink: 1 }} testID="worker-approvals">
        <View style={{ gap: 7 }}>
          <If when={feed.history()}>
            <View class="flex-row items-center">
              <Label grow size={12} weight={500}>
                {tr('Recent worker decisions')}
              </Label>
              <Tool name="X" label={tr('Hide decisions')} onPress={() => feed.history.set(false)} />
            </View>
            <Each of={feed.receipts()} key={approvalKey}>
              {(entry) => <Receipt item={entry()} open={open} run={app.run} />}
            </Each>
          </If>
          <Each of={feed.pending()} key={approvalKey}>
            {(entry) => (
              <Button
                class="flex-row items-center"
                style={{ paddingHorizontal: 9, gap: 6, minHeight: 23 }}
                onPress={() => {
                  const key = approvalKey(entry())
                  workers.selected.set(key)
                  folded.set('')
                }}
              >
                <Icon name="Info" ink="notice" size={13} />
                <Label
                  size={12}
                  ink="notice"
                  grow
                  lines={0}
                >{`${entry().worker.label} · ${tr(terminalOnly(entry()) ? 'Waiting in terminal' : feed.current() ? 'Waiting on you' : 'Checking request…')}`}</Label>
                <Icon name="ChevronDown" size={12} />
              </Button>
            )}
          </Each>
          <Each of={shown()} key={(item) => JSON.stringify([approvalKey(item), item.approval])}>
            {(entry) => (
              <WorkerDecision
                item={entry()}
                open={open}
                run={app.run}
                disabled={!feed.current() || !workers.available() || workers.submitting(entry())}
                later={() => folded.set(approvalKey(entry()))}
                answer={(item, decision) => app.run(workers.answer(item, decision))}
              />
            )}
          </Each>
        </View>
      </Scroll>
    </If>
  )
}
