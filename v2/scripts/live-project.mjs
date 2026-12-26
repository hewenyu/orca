import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { testEnvironment } from './live-daemon.mjs'

export const hubFiles = [
  'v2/tests/experimental.test.tsx',
  ...['identity', 'source', 'environment', 'worktrees', 'hooks', 'drift', 'team', 'vault'].map(
    (name) => `v2/tests/project-${name}.test.tsx`
  )
]

export async function hubFixture(home, client, file, path, git) {
  if (file.endsWith('/experimental.test.tsx')) {
    return {
      async verify() {
        const { settings } = await client.call('settings.get')
        assert.equal(settings.desktopExperiments.idleMinutes, 5)
        assert.equal(settings.desktopExperiments.sharedCodex, true)
        assert.equal(settings.desktopExperiments.agentHibernation, false)
      }
    }
  }
  const fixtureRepo = (await client.call('repo.list')).repos.find((r) => r.path === path)
  const selector = { repo: `id:${fixtureRepo.id}` }
  const details = async () => (await client.call('repo.show', selector)).repo
  const project = async () =>
    (await client.call('project.list')).projects.find((p) =>
      p.sourceRepoIds.includes(fixtureRepo.id)
    )
  const pid = { projectId: (await project()).id }
  const library = join(home, 'Library')
  if (file.endsWith('/project-identity.test.tsx') || file.endsWith('/project-source.test.tsx')) {
    await mkdir(library)
    execFileSync('git', ['init', '-qb', 'main'], { cwd: library, env: testEnvironment(home) })
    await writeFile(join(library, 'LICENSE'), 'Local example')
    execFileSync('git', ['add', 'LICENSE'], { cwd: library, env: testEnvironment(home) })
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Sunshine',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '-qm',
        'Example'
      ],
      { cwd: library, env: testEnvironment(home) }
    )
    await client.call('repo.add', { path: library })
  }
  if (file.endsWith('/project-hooks.test.tsx') || file.endsWith('/project-drift.test.tsx')) {
    await writeFile(
      join(path, 'orca.yaml'),
      'scripts:\n  setup: printf reviewed > .example-setup\n'
    )
    git('add', 'orca.yaml')
    git(
      '-c',
      'user.name=Example',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'Local setup test'
    )
  }
  if (file.endsWith('/project-identity.test.tsx')) {
    return {
      async verify() {
        const result = await details()
        assert.equal(result.displayName, 'Morning')
        assert.equal(result.repoIcon.text, 'SS')
        assert.ok(!result.hiddenAt)
        assert.equal(result.agentWorkspaceTrust, 'agent-asks')
        assert.equal((await project()).members.length, 1)
        const setup = (await client.call('projectHostSetup.list')).setups.find(
          (row) => row.repoId === fixtureRepo.id
        )
        assert.equal(setup.worktreeBasePath, '../projects')
        console.log('PASS project identity, visibility, member lifecycle, local path and trust')
      }
    }
  }
  if (file.endsWith('/project-source.test.tsx')) {
    return {
      async verify() {
        const ai = (await details()).sourceControlAi
        assert.equal(ai.enabled, undefined)
        assert.equal(ai.actionOverrides.commitMessage.agentId, 'codex')
        assert.equal(ai.actionOverrides.commitMessage.agentArgs, '--quiet')
        assert.equal(
          ai.actionOverrides.commitMessage.commandInputTemplate,
          '{basePrompt} Focus on Linux.'
        )
        assert.equal(ai.actionOverrides.branchName, undefined)
        assert.equal(ai.prCreationDefaults.draft, true)
        const other = (await client.call('repo.list')).repos.find((r) => r.path === library)
        assert.ok(!other.sourceControlAi)
        console.log('PASS independent overrides and per-action reset across two Git projects')
      }
    }
  }
  if (file.endsWith('/project-environment.test.tsx')) {
    return {
      async verify() {
        const config = (await project()).config
        assert.deepEqual(config.envVars, { SUN_MODE: 'workbench', EXAMPLE_TAG: 'primary' })
        assert.equal(config.secretDeclarations[0].name, 'SUN_LANG')
        assert.equal(config.secretConnectors.awsSecretsManager.region, 'us-west-2')
        assert.equal(config.secretConnectors.onepassword.vault, 'Example')
        const result = await client.call('project.checkSecretsReadiness', {
          ...pid,
          declarations: config.secretDeclarations,
          fresh: true
        })
        assert.equal(result.entries[0].status, 'resolved')
        console.log(
          'PASS name-only env import, skipped duplicate, reserved, omitted and host binding'
        )
      }
    }
  }
  if (file.endsWith('/project-worktrees.test.tsx')) {
    await mkdir(join(path, 'docs'))
    await mkdir(join(path, 'node_modules'))
    await writeFile(join(path, 'node_modules/example.txt'), 'shared')
    await writeFile(join(path, 'docs/off.md'), '# Not selected')
    git('add', 'docs/off.md')
    git(
      '-c',
      'user.name=Example',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'Worktree contents'
    )
    return {
      async verify() {
        const repo = await details()
        assert.equal(repo.externalWorktreeVisibility, 'show')
        assert.equal(repo.worktreeBaseRef, undefined)
        assert.equal(repo.editorFormatter.command, 'sed s/Sunshine/Apricot/g')
        assert.deepEqual(repo.symlinkPaths, ['node_modules'])
        const added = (await client.call('worktree.list')).worktrees.find(
          (t) => t.repoId === fixtureRepo.id && t.path !== path
        )
        assert.ok(added)
        assert.ok(existsSync(join(added.path, 'src/main.ts')))
        assert.ok(!existsSync(join(added.path, 'docs/off.md')))
        assert.equal(await readFile(join(added.path, 'node_modules/example.txt'), 'utf8'), 'shared')
        assert.equal(await readFile(join(path, 'README.md'), 'utf8'), '# Apricot\nRead mex\n')
        console.log('PASS formatter, shared paths, sparse worktree and base reset')
      }
    }
  }
  if (file.endsWith('/project-hooks.test.tsx')) {
    return {
      async verify() {
        const current = await details()
        assert.equal(current.hookSettings.setupRunPolicy, 'ask')
        assert.equal(current.hookSettings.commandSourcePolicy, 'run-both')
        assert.equal(current.hookSettings.setupAgentStartupPolicy, 'wait-for-setup')
        assert.equal(current.hookSettings.scripts.archive, 'printf done')
        assert.ok(!current.workspaceCleanupPolicy)
        assert.equal(
          (await client.call('repo.issueCommandRead', selector)).localContent.trim(),
          'echo {{artifact_url}}'
        )
        const added = (await client.call('worktree.list')).worktrees.find(
          (t) => t.repoId === fixtureRepo.id && t.path !== path
        )
        assert.ok(added)
        for (let i = 0; i < 55 && !existsSync(join(added.path, '.local-setup')); i++) {
          await delay(100)
        }
        assert.equal(await readFile(join(added.path, '.example-setup'), 'utf8'), 'reviewed')
        assert.equal(await readFile(join(added.path, '.local-setup'), 'utf8'), 'local')
        assert.ok(!existsSync(join(path, '.example-setup')))
        console.log(
          'PASS shared and local setup after content approval, cleanup override and reset'
        )
      }
    }
  }
  if (file.endsWith('/project-drift.test.tsx')) {
    return {
      async during(child) {
        while (
          child.exitCode === null &&
          child.signalCode === null &&
          !existsSync(join(home, 'prefs-project-reviewed.png'))
        ) {
          await delay(60)
        }
        if (child.exitCode !== null || child.signalCode !== null) {
          return
        }
        await writeFile(
          join(path, 'orca.yaml'),
          'scripts:\n  setup: printf changed > .changed-setup\n'
        )
        git('add', 'orca.yaml')
        git(
          '-c',
          'user.name=Example',
          '-c',
          'user.email=test@example.invalid',
          'commit',
          '-qm',
          'Change during review'
        )
      },
      async verify() {
        const tree = (await client.call('worktree.list')).worktrees.find(
          (t) => t.repoId === fixtureRepo.id && t.path !== path
        )
        assert.ok(tree)
        assert.match(await readFile(join(tree.path, 'orca.yaml'), 'utf8'), /changed-setup/)
        assert.ok(!existsSync(join(tree.path, '.changed-setup')))
        assert.ok(!existsSync(join(tree.path, '.example-setup')))
        console.log('PASS setup modification after review prevented execution')
      }
    }
  }
  if (file.endsWith('/project-team.test.tsx')) {
    return {
      async verify() {
        const config = JSON.parse(
          await readFile(join(path, '.sunshine', 'orchestration.json'), 'utf8')
        )
        const member = config.slots.find((row) => row.name === 'Linux build')
        assert.equal(member?.role, 'worker')
        assert.equal(member?.responsibilities, 'Verify local GTK builds.')
        const snapshot = await client.call('personal.getRepoSnapshot', { repoPath: path })
        assert.equal(snapshot.hasProjectOverride, true)
        console.log('PASS project team written through the hub and restored from disk')
      }
    }
  }
  if (file.endsWith('/project-vault.test.tsx')) {
    return {
      async verify() {
        const config = (await project()).config
        const list = await client.call('project.listSecretBindings', pid)
        assert.equal(list.bindings[0].kind, 'host-vault')
        const summary = await client.call('project.checkSecretsReadiness', {
          ...pid,
          declarations: config.secretDeclarations,
          fresh: true
        })
        assert.ok(summary.vaultAvailable && summary.ready)
        const file = join(home, '.sunshine', 'project-secret-bindings.json')
        const contents = await readFile(file, 'utf8')
        assert.ok(!JSON.stringify([contents, config, summary, list]).includes('demo-private-value'))
        assert.equal((await stat(file)).mode & 0o077, 0)
        const worktree = `id:${(await client.call('worktree.list')).worktrees.find((t) => t.repoId === fixtureRepo.id).id}`
        await client.call('terminal.create', {
          worktree,
          tabId: randomUUID(),
          leafId: randomUUID(),
          command: 'test -n "$SUN_EXAMPLE" && printf ok > .verified',
          startupCommandDelivery: 'shell-ready'
        })
        for (let i = 0; i < 70 && !existsSync(join(path, '.verified')); i++) {
          await delay(100)
        }
        assert.ok(existsSync(join(path, '.verified')))
        console.log(
          'PASS host vault seals the synthetic value, redacts reads and injects it into a new terminal'
        )
      }
    }
  }
  throw new Error(`No project fixture for ${file}`)
}
