import { defineMethod } from '../../core'
import {
  SshBrowseDir,
  SshConnect,
  SshTarget,
  SshTargetAdd,
  SshTargetUpdate
} from '../../../../../shared/rpc-contract/ssh/ssh-params'
import { remotePairingDisabledMessage } from '../../../../../shared/personal/phase1-surface-policy'
import { disableRpcMethods } from '../phase1-disabled-rpc-methods'

const DISABLED_MESSAGE = remotePairingDisabledMessage()

const RAW_SSH_METHODS = [
  defineMethod({
    name: 'ssh.getState',
    permission: 'workspace',
    share: 'not-shared',
    params: SshTarget,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.connect',
    permission: 'host-admin',
    share: 'not-shared',
    params: SshConnect,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.listTargets',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.listTargetSummaries',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.listRemovedTargetLabels',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.listEditableTargets',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.addTarget',
    permission: 'workspace',
    share: 'not-shared',
    params: SshTargetAdd,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.updateTarget',
    permission: 'workspace',
    share: 'not-shared',
    params: SshTargetUpdate,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.removeTarget',
    permission: 'workspace',
    share: 'not-shared',
    params: SshTarget,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  }),
  defineMethod({
    name: 'ssh.browseDir',
    permission: 'workspace',
    share: 'not-shared',
    params: SshBrowseDir,
    handler: () => {
      throw new Error(DISABLED_MESSAGE)
    }
  })
]

export const SSH_METHODS = disableRpcMethods(RAW_SSH_METHODS, DISABLED_MESSAGE)
