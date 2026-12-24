import { Clipboard } from 'nsh'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { Desktop } from '../shell/desktop'
import { draftMenu } from '../chat/open'
import { openPage } from '../inspector/external'
import { canMerge, verified } from './guard'
import { modify, type Review, type Change, type Target, type Comment } from './service'

export function reviewMenu(app: Desktop, t: Target, r: Review, refresh: () => void) {
  const items: MenuItem[] = [
    { label: 'Open in browser', onSelect: () => app.run(openPage(r.url)) },
    { label: 'Copy link', onSelect: () => app.run(Clipboard.writeText(r.url)) },
    { label: 'Ask an agent…', submenu: draftMenu(app, `Please review ${r.url}\n${r.title}`) }
  ]
  if (!verified(r) || r.state === 'merged') {
    return Menu.popup(items)
  }
  const item = (label: string, change: Change, disabled = false): MenuItem => ({
    label,
    disabled,
    onSelect: () =>
      app.open({
        kind: 'confirm',
        title: label,
        action: label,
        description: `${r.url}\nBase ${r.baseRefName} ${r.githubSingleBase?.sha.slice(0, 12) ?? ''} · Head ${r.headSha?.slice(0, 12)}\n${r.title}`,
        run: async () => {
          await modify(app, t, r, change)
          app.toast(`${label} · #${r.number}`)
          refresh()
        }
      })
  })
  items.push({ type: 'separator' })
  if (r.state !== 'closed') {
    items.push(
      item('Rerun failed checks', { action: 'rerunPRChecks', failedOnly: true }),
      item('Rerun all checks', { action: 'rerunPRChecks', failedOnly: false }),
      { type: 'separator' }
    )
    if (r.state === 'draft') {
      items.push(item('Mark ready for review', { action: 'markPRReadyForReview' }))
    } else {
      if (!r.githubSingleBase) {
        items.push(item('Convert to draft', { action: 'markPRDraft' }), {
          label: 'Review merge on GitHub…',
          onSelect: () => app.run(openPage(r.url))
        })
      } else {
        const blocked = !canMerge(r, t.head)
        items.push(item('Convert to draft', { action: 'markPRDraft' }), {
          label: 'Merge pull request',
          disabled: !!blocked,
          submenu: [
            item('Create a merge commit', { action: 'mergePR', method: 'merge' }, !!blocked),
            item('Squash and merge', { action: 'mergePR', method: 'squash' }, !!blocked),
            item('Rebase and merge', { action: 'mergePR', method: 'rebase' }, !!blocked)
          ]
        })
      }
    }
  }
  items.push(
    item(r.state === 'closed' ? 'Reopen pull request' : 'Close pull request', {
      action: 'updatePRState'
    })
  )
  return Menu.popup(items)
}

export function commentMenu(app: Desktop, review: Review, comment: Comment) {
  const location = comment.path ? `\n${comment.path}${comment.line ? `:${comment.line}` : ''}` : ''
  const text = `${review.url}${location}\n${comment.author}:\n${comment.body}`
  return Menu.popup([
    { label: 'Open comment', onSelect: () => app.run(openPage(comment.url)) },
    { label: 'Copy comment', onSelect: () => app.run(Clipboard.writeText(text)) },
    { label: 'Send to agent…', submenu: draftMenu(app, text) }
  ])
}
