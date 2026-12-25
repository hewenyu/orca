/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { computed, effect, signal, token, View } from 'nsh'
import { Button } from 'nsh/base'
import { z } from 'zod'
import type { NativeChatOpenedPullRequest as PullRequest } from '../../../src/shared/native-chat/tools/native-chat-opened-pull-requests'
import { Icon, Label } from '../ui/controls'
import { tr } from '../i18n/language'
import type { Chat, ChatProps } from './session'
import { visit } from './links'

const lines = z.object({
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative()
})
const details = lines.partial().extend({
  title: z.string(),
  url: z.string(),
  number: z.number().int(),
  type: z.enum(['pr', 'mr']),
  state: z.string()
})
type Summary = z.infer<typeof details>

async function read(chat: Chat, request: PullRequest, signal: AbortSignal) {
  const { app } = chat
  const tree = app.catalog.active()
  if (!tree || tree.id !== chat.workspace || !tree.repoId) {
    return
  }
  const repo = `id:${tree.repoId}`
  const { number, slug } = request
  if (request.provider === 'github' && (request.slug.host || 'github.com') === 'github.com') {
    const response = await app.client.call(
      'github.workItemByOwnerRepo',
      {
        repo,
        owner: request.slug.owner,
        ownerRepo: request.slug.repo,
        number,
        type: 'pr',
        preview: true
      },
      30000,
      signal
    )
    return details.safeParse(response).data
  }
  if (request.provider === 'gitlab' && slug.host === 'gitlab.com') {
    const response = await app.client.call(
      'gitlab.workItemDetails',
      {
        repo,
        iid: number,
        type: 'mr',
        projectRef: slug,
        includeReviewDetails: true,
        markViewerComments: false
      },
      30000,
      signal
    )
    const result = z
      .object({ item: details, files: z.array(lines).optional() })
      .safeParse(response).data
    if (result?.files?.length) {
      return {
        ...result.item,
        additions: result.files.reduce((n, row) => n + row.additions, 0),
        deletions: result.files.reduce((n, row) => n + row.deletions, 0)
      }
    }
    return result?.item
  }
}

function PullRequestCard(props: ChatProps & { request: PullRequest }) {
  const summary = signal<Summary>()
  const revision = computed(() => props.chat.turns.requests()?.revision)
  effect(() => {
    const request = props.request
    revision()
    const controller = new AbortController()
    summary.set(undefined)
    void read(props.chat, request, controller.signal)
      .then((item) => {
        if (
          !controller.signal.aborted &&
          item &&
          item.number === request.number &&
          item.url.toLowerCase() === request.url.toLowerCase()
        ) {
          summary.set(item)
        }
      })
      .catch(() => undefined)
    return () => controller.abort()
  })
  const name = computed(() => {
    const request = props.request
    return request.provider === 'github'
      ? `${request.slug.owner}/${request.slug.repo} #${request.number}`
      : `${request.slug.path} !${request.number}`
  })
  return (
    <Button
      testID="chat-opened-pull-request"
      class="flex-row items-center"
      onPress={() => props.chat.app.run(visit(props.chat, props.request.url))}
      style={{
        marginVertical: 4,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 10,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: token('border')
      }}
      hoverStyle={{ backgroundColor: token('hover') }}
    >
      <Icon
        name="GitPullRequest"
        size={16}
        ink={summary()?.state === 'closed' ? 'destructive' : 'positive'}
      />
      <View class="flex-1 min-w-0" style={{ gap: 3 }}>
        <Label weight={500} lines={2}>
          {summary()?.title || name()}
        </Label>
        <If when={summary()}>
          <Label ink="muted-foreground" size={12}>
            {name()}
          </Label>
        </If>
      </View>
      <If when={summary()?.additions !== undefined && summary()?.deletions !== undefined}>
        <Label ink="positive" size={12}>{`+${summary()?.additions}`}</Label>
        <Label ink="destructive" size={12}>{`−${summary()?.deletions}`}</Label>
      </If>
      <Icon name="ExternalLink" size={14} />
    </Button>
  )
}

export function OpenedPullRequests(props: ChatProps & { id: string }) {
  const opened = () => props.chat.turns.requests()?.byTail.get(props.id)
  return (
    <If when={opened()}>
      {(list) => (
        <View style={{ marginTop: 6 }}>
          <Label size={12} ink="muted-foreground" weight={500}>
            {tr('Opened pull requests')}
          </Label>
          <Each of={list()} key={(row) => row.url}>
            {(row) => <PullRequestCard chat={props.chat} request={row()} />}
          </Each>
        </View>
      )}
    </If>
  )
}
