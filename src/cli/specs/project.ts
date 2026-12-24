import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'

export const PROJECT_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['project', 'list'],
    summary: 'List durable projects known to Sunshine',
    usage: 'orca project list [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    examples: ['orca project list', 'orca project list --json']
  },
  {
    path: ['project', 'setups'],
    summary: 'List local project setups',
    usage: 'orca project setups [--project <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'project', 'host'],
    notes: [
      'A setup means a project is available on this local host at a concrete filesystem path.'
    ],
    examples: ['orca project setups', 'orca project setups --project github:stablyai/orca']
  },
  {
    path: ['project', 'setup-existing-folder'],
    summary: 'Make a project available locally by importing an existing folder',
    usage:
      'orca project setup-existing-folder --project <id> --host local --path <path> [--kind git|folder] [--display-name <name>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'project', 'host', 'path', 'kind', 'display-name'],
    notes: [
      '--host takes local.',
      "--project takes a project id or an existing project's name. A remote-backed Git folder's project id usually comes from its remote: github:owner/repo, github:<host>/owner/repo for GitHub Enterprise, or git:<host>/<path> for other remotes."
    ],
    examples: [
      'orca project setup-existing-folder --project github:stablyai/orca --host local --path ~/orca'
    ]
  },
  {
    path: ['project', 'setup-clone'],
    summary: 'Make a project available locally by cloning a repository',
    usage:
      'orca project setup-clone --project <id> --host local --url <clone-url> --destination <path> [--folder-name <name>] [--display-name <name>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'project',
      'host',
      'url',
      'destination',
      'folder-name',
      'display-name'
    ],
    notes: [
      '--folder-name sets the folder created inside --destination; it defaults to the repository name from the URL.',
      '--host takes local.'
    ],
    examples: [
      'orca project setup-clone --project github:stablyai/orca --host local --url https://github.com/stablyai/orca.git --destination ~/src'
    ]
  },
  ...(PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
    ? [
        {
          path: ['project', 'setup-create'],
          summary: 'Create independent local project setup metadata',
          usage:
            'orca project setup-create --project <id> --host local [--setup-id <id>] [--path <path>] [--kind git|folder] [--display-name <name>] [--worktree-base-path <path>] [--git-username <name>] [--state ready|not-set-up|setting-up|error|unsupported] [--method imported-existing-folder|cloned|provisioned] [--json]',
          allowedFlags: [
            ...GLOBAL_FLAGS,
            'project',
            'host',
            'setup-id',
            'path',
            'kind',
            'display-name',
            'worktree-base-path',
            'git-username',
            'state',
            'method'
          ],
          notes: [
            'Creates setup metadata without registering a repo compatibility record.',
            '--host takes local.',
            'Use setup-existing-folder when Sunshine should import and manage an actual checkout path now.'
          ],
          examples: [
            'orca project setup-create --project github:stablyai/orca --host local --state setting-up --method provisioned --json'
          ]
        },
        {
          path: ['project', 'setup-update'],
          summary: 'Update local project setup metadata',
          usage:
            'orca project setup-update --setup <setup-id> [--display-name <name>] [--path <path>] [--worktree-base-path <path>] [--git-username <name>] [--kind git|folder] [--state ready|not-set-up|setting-up|error|unsupported] [--method legacy-repo|imported-existing-folder|cloned|provisioned] [--json]',
          allowedFlags: [
            ...GLOBAL_FLAGS,
            'setup',
            'host',
            'display-name',
            'path',
            'worktree-base-path',
            'git-username',
            'kind',
            'state',
            'method'
          ],
          notes: [
            'Repo-backed setups mirror safe fields onto the repo record.',
            'Path and availability state changes are only supported for independent setup records.'
          ],
          examples: [
            'orca project setup-update --setup github:stablyai/orca::local --display-name "Sunshine"',
            'orca project setup-update --setup github:stablyai/orca::local --path /srv/orca --state ready --json'
          ]
        },
        {
          path: ['project', 'setup-delete'],
          destructive: true,
          summary: 'Remove a local project setup',
          usage: 'orca project setup-delete --setup <setup-id> [--force] [--json]',
          allowedFlags: [...GLOBAL_FLAGS, 'setup', 'host', 'force'],
          notes: [
            'Independent setups are removed directly.',
            'Repo-backed setups remove the registered repo compatibility record.',
            'Refuses while the project has open terminals or saved workspace details; --force removes it anyway.'
          ],
          examples: ['orca project setup-delete --setup github:stablyai/orca::local --json']
        }
      ]
    : [])
]
