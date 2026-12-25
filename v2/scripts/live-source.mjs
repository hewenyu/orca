import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function sourceFixture(home, file, git) {
  const plan = file.match(/\/(source|conflict|discard|binary-conflict)\.test\.tsx$/)?.[1]
  if (!plan) {
    return
  }
  const folder = join(home, 'Sunshine')
  const read = (path) => readFile(join(folder, path), 'utf8')
  const write = (path, value) => writeFile(join(folder, path), value)
  const replacement = Buffer.from([0, 101, 102, 103, 104, 105, 106, 107])
  const title = '# Workspace\nRead me\n'
  const external = '# Updated in another process\n'
  const ref = (...args) =>
    git(...args)
      .toString()
      .trim()
  git('config', 'user.name', 'Sunshine')
  git('config', 'user.email', 'local@example.invalid')
  if (plan === 'source') {
    git('init', '-q', '--bare', join(home, 'bare.git'))
    git('remote', 'add', 'origin', join(home, 'bare.git'))
    await write('README.md', '# Sunshine\nRead me\n\n## Workspace\n')
    await write('src/main.ts', 'export const VERSION = "0.1.9"\n\nexport const answer = 42\n')
    await write('src/workspace.ts', 'export const ready = true\n')
    git('add', 'src/workspace.ts')
  } else if (plan === 'binary-conflict') {
    git('switch', '-q', 'maintenance')
    git('rm', '-q', 'opaque.bin', 'sun.png')
    git('commit', '-qm', 'Remove binaries')
    git('switch', '-q', 'main')
    await write('opaque.bin', Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]))
    await write('sun.png', Buffer.from([0, 10, 11, 12]))
    git('commit', '-qam', 'Update binary contents')
    assert.throws(() => git('merge', 'maintenance'))
    assert.equal(ref('diff', '--name-only', '--diff-filter=U'), 'opaque.bin\nsun.png')
  } else if (plan === 'conflict') {
    git('switch', '-q', 'maintenance')
    await write('README.md', title)
    git('commit', '-qam', 'Rename title')
    git('switch', '-q', 'main')
    await write('README.md', '# Sunshine desktop\nRead me\n')
    git('commit', '-qam', 'Use new name')
    git('config', 'merge.conflictStyle', 'diff3')
    assert.throws(() => git('merge', 'maintenance'))
    assert.equal(ref('diff', '--name-only', '--diff-filter=U'), 'README.md')
  } else {
    await write('README.md', '# This version should be discarded\n')
    await write('src/untracked.ts', 'const pending = true\n')
  }
  return {
    async during(child) {
      if (plan !== 'discard' && plan !== 'binary-conflict') {
        return
      }
      while (child.exitCode === null && child.signalCode === null) {
        if (existsSync(join(home, 'binary-confirm.png'))) {
          await write('opaque.bin', replacement)
          return
        }
        if (existsSync(join(home, 'discard-confirm.png'))) {
          await write('README.md', external)
          return
        }
        await delay(50)
      }
    },
    async verify() {
      if (plan === 'source') {
        assert.equal(ref('log', '-1', '--format=%s', 'main'), 'Prepare workspace')
        assert.equal(
          ref('rev-parse', 'main'),
          ref('--git-dir', join(home, 'bare.git'), 'rev-parse', 'main')
        )
        assert.equal(ref('branch', '--show-current'), 'maintenance')
        assert.equal(ref('rev-parse', 'HEAD'), ref('rev-parse', 'main'))
        assert.equal(ref('status', '--porcelain'), '')
        console.log('PASS local commit, bare remote push, pull, sync, checkout and rebase')
      } else if (plan === 'binary-conflict') {
        assert.deepEqual(await readFile(join(folder, 'opaque.bin')), replacement)
        assert.equal(ref('diff', '--name-only', '--diff-filter=U'), 'opaque.bin')
        assert.equal(existsSync(join(folder, 'sun.png')), false)
        assert.equal(ref('diff', '--cached', '--name-only', '--diff-filter=D'), 'sun.png')
        console.log('PASS binary rewrite preserved and unchanged conflict deletion staged')
      } else if (plan === 'conflict') {
        assert.equal(await read('README.md'), title)
        assert.equal(ref('show', 'HEAD:README.md'), title.trim())
        assert.equal(ref('rev-list', '--parents', '-n1', 'HEAD').split(' ').length, 3)
        assert.equal(ref('status', '--porcelain'), '')
        console.log('PASS diff3 choices were staged and merged into a two-parent commit')
      } else {
        assert.equal(await read('README.md'), external)
        assert.equal(await read('src/untracked.ts'), 'const pending = true\n')
        assert.equal(ref('status', '--porcelain').trim(), 'M README.md\n?? src/untracked.ts')
        console.log('PASS stale discard kept the external edit and untracked file')
      }
    }
  }
}

export async function gitSettingsFixture(path, client, git) {
  git('branch', '--set-upstream-to=maintenance')
  await writeFile(join(path, 'diff.md'), 'Compared in branch')
  git('add', '.')
  git(
    '-c',
    'user.name=Sunshine',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'Local change'
  )
  await writeFile(join(path, 'README.md'), 'staged')
  git('add', 'README.md')
  await writeFile(join(path, 'extra.md'), 'unstaged')
  await client.call('settings.update', {
    desktopSourceControl: {
      ai: {
        enabled: true,
        customAgentCommand: "echo 'feat: record local config'",
        recipe: { id: 'commitMessage', agentId: 'custom', commandInputTemplate: '{basePrompt}' }
      }
    }
  })
  return {
    async verify() {
      const { settings } = await client.call('settings.get')
      assert.equal(settings.desktopSourceControl.ai.enabled, false)
      assert.equal(settings.sourceControlGroupOrder, 'staged-first')
      assert.equal(settings.sourceControlCompareAgainstUpstream, true)
      assert.equal(git('log', '-1', '--format=%s').toString().trim(), 'Local change')
      assert.equal(git('diff', '--cached', '--name-only').toString().trim(), 'README.md')
      const worktree = `id:${(await client.call('worktree.list')).worktrees.find((t) => t.path === path).id}`
      await client.call('settings.update', {
        desktopSourceControl: {
          ai: {
            enabled: true,
            customAgentCommand: `echo '{"title":"feat: test review","body":"Local test success"}'`,
            recipe: { id: 'pullRequest', agentId: 'custom', commandInputTemplate: '{basePrompt}' }
          }
        }
      })
      const result = await client.call('git.generatePullRequestFields', {
        worktree,
        base: 'maintenance',
        title: '',
        body: '',
        draft: true,
        provider: 'github',
        useTemplate: true,
        defaultTuiAgent: null
      })
      assert.equal(result.success, true)
      assert.equal(result.fields.title, 'feat: test review')
      assert.equal(result.fields.body, 'Local test success')
      assert.equal(result.fields.draft, true)
      console.log('PASS Git preferences, local PR drafting and unchanged staged content')
    }
  }
}
