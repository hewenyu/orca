/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { Scroll, View, token, signal } from 'nsh'
import { Input } from 'nsh/base'
import { queuedMessageCardLine } from '../../../src/shared/agent-session/view/structured-agent-session-queued-cards'
import { QUEUE_BATCH_BLOCK_COPY } from '../../../src/shared/agent-session/requests/agent-session-queued-message-wire'
import { Action, Geist, Label, Tool } from '../ui/controls'
import { ChatAppearance } from './appearance'
import { followUps } from './queue'
import type { ChatProps } from './session'

export function Queue(props: ChatProps) {
  const { chat } = props
  const face = ChatAppearance()
  const queue = followUps(chat)
  const { cards, editing, run, blocked } = queue
  const folded = signal(false)
  const count = () => {
    const all = cards()
    return all.every((card) => card.hold === 'returned')
      ? tr('{{count}} not sent', { count: all.length })
      : tr('{{count}} follow-ups', { count: all.length })
  }
  const batchTitle = () => {
    const reason = queue.batchOffer().block
    return tr(reason ? QUEUE_BATCH_BLOCK_COPY[reason] : 'Send together')
  }
  return (
    <If when={cards().length || editing()}>
      <View
        style={{
          padding: 7,
          borderRadius: 10,
          borderColor: token('border'),
          borderWidth: 1,
          gap: 4
        }}
      >
        <View class="flex-row items-center" style={{ gap: 7, minHeight: 26 }}>
          <Tool
            name={folded() ? 'ChevronRight' : 'ChevronDown'}
            testID="queue-fold"
            label={tr(folded() ? 'Expand' : 'Collapse')}
            disabled={!!editing()}
            onPress={() => folded.update((value) => !value)}
          />
          <Label
            size={12}
            weight={500}
            grow
          >{`${count()}${queue.paused() ? ' · Paused' : ''}`}</Label>
          <If when={queue.paused()}>
            <Tool
              name="Play"
              label={tr('Resume queue')}
              testID="queue-resume"
              disabled={blocked()}
              onPress={queue.resume}
            />
          </If>
          <If when={cards().length >= 2}>
            <Tool
              name="ArrowUpRight"
              label={batchTitle()}
              testID="queue-send-all"
              disabled={blocked() || !!queue.batchOffer().block}
              onPress={queue.sendAll}
            />
          </If>
        </View>
        <If
          when={editing()}
          else={
            <If when={!folded()}>
              <Scroll style={{ maxHeight: 118, flexShrink: 1 }}>
                <Each of={cards()} key={(row) => row.messageId}>
                  {(card, index) => (
                    <View testID={`queue-row-${index()}`} style={{ gap: 1, paddingVertical: 2 }}>
                      <View class="flex-row items-center" style={{ gap: 3 }}>
                        <Label size={11} ink="muted-foreground">
                          {index() + 1}
                        </Label>
                        <Label size={13} grow lines={2}>
                          {queuedMessageCardLine(card())}
                        </Label>
                        <If when={cards().length > 1}>
                          <Tool
                            name="ArrowUp"
                            label={tr('Move up')}
                            side={22}
                            size={12}
                            testID={`queue-up-${index()}`}
                            disabled={blocked() || !index()}
                            onPress={() => {
                              const row = card()
                              run(() => queue.move(row.messageId, -1))
                            }}
                          />
                          <Tool
                            name="ArrowDown"
                            label={tr('Move down')}
                            side={22}
                            size={12}
                            disabled={blocked() || index() === cards().length - 1}
                            onPress={() => {
                              const row = card()
                              run(() => queue.move(row.messageId, 1))
                            }}
                          />
                        </If>
                        <If when={!card().notEditable}>
                          <Tool
                            name="Pencil"
                            label={tr('Edit queued message')}
                            side={22}
                            size={12}
                            testID={`queue-edit-${index()}`}
                            disabled={blocked()}
                            onPress={() => {
                              const row = card()
                              run(() => queue.edit(row.messageId))
                            }}
                          />
                        </If>
                        <Tool
                          name="ArrowUpRight"
                          testID={`queue-send-${index()}`}
                          label={
                            queue.action(card()) === 'interrupt'
                              ? tr('Interrupt and send')
                              : queue.action(card()) === 'steer'
                                ? tr('Steer now')
                                : card().hold === 'returned'
                                  ? tr('Retry')
                                  : tr('Send now')
                          }
                          side={22}
                          size={13}
                          disabled={blocked() || !!(chat.working() && card().waitsForAgent)}
                          onPress={() => queue.sendNow(card())}
                        />
                        <Tool
                          name="X"
                          label={tr('Delete queued message')}
                          side={22}
                          size={12}
                          testID={`queue-remove-${index()}`}
                          disabled={blocked()}
                          onPress={() => queue.remove(card())}
                        />
                      </View>
                      <If
                        when={
                          (card().returnedReason && !chat.needsAccess()) || card().hold === 'paused'
                        }
                      >
                        <Label size={12} ink="muted-foreground" lines={2}>
                          {card().returnedReason || card().pausedReason || tr('Held for review')}
                        </Label>
                      </If>
                    </View>
                  )}
                </Each>
              </Scroll>
            </If>
          }
        >
          <Input
            multiline
            autoFocus
            testID="queue-input"
            value={queue.draft()}
            onChange={(e) => queue.change(e.value)}
            readonly={queue.busy()}
            style={{
              height: 56,
              fontSize: 13,
              fontFamily: Geist,
              lineHeight: 20,
              color: face().prose.color
            }}
          />
          <View class="flex-row items-center" style={{ gap: 4 }}>
            <Label size={12} grow lines={2} ink="muted-foreground">
              {queue.changed()
                ? tr('Queue changed. Copy your edit before closing.')
                : tr('Delivery is held while you edit.')}
            </Label>
            <Action
              variant="ghost"
              label={tr('Cancel')}
              disabled={queue.busy()}
              onPress={queue.end}
            />
            <Action
              label={tr('Save')}
              primary
              testID="queue-save"
              disabled={queue.busy() || queue.changed() || !chat.ready()}
              onPress={() => run(queue.save)}
            />
          </View>
        </If>
      </View>
    </If>
  )
}
