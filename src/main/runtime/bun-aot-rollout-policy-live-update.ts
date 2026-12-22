import { createHash } from 'node:crypto'
import {
  BUN_AOT_POLICY_MAX_BYTES,
  parseBunAotRolloutPolicy,
  type BunAotRolloutPolicy
} from '../../shared/runtime/bun-aot-rollout-policy'
import {
  readCachedReleaseAssetPolicyAsync,
  releaseAssetPolicyCacheFileName,
  releaseAssetPolicyChannelForAppVersion,
  type ReleaseAssetPolicyChannel,
  type ReleaseAssetPolicyFile
} from '../remote-policies/release-asset-policy-live-update'

const BUN_AOT_ROLLOUT_POLICY_SPEC: ReleaseAssetPolicyFile<BunAotRolloutPolicy> = {
  name: 'bun-aot-policy',
  maxBytes: BUN_AOT_POLICY_MAX_BYTES,
  parse: parseBunAotRolloutPolicy
}

const activePolicyByScope = new Map<string, BunAotRolloutPolicy>()
let primaryScopeKey: string | null = null

function policyScopeKey(userDataPath: string, appVersion: string): string | null {
  const channel = releaseAssetPolicyChannelForAppVersion(appVersion)
  return channel ? `${userDataPath}\0${channel}` : null
}

function selectNewerPolicy(
  current: BunAotRolloutPolicy | undefined,
  incoming: BunAotRolloutPolicy | null
): BunAotRolloutPolicy | null {
  if (!current) {
    return incoming
  }
  if (!incoming) {
    return current
  }
  return incoming.revision > current.revision ? incoming : current
}

export function bunAotRolloutPolicyCacheFileName(channel: ReleaseAssetPolicyChannel): string {
  return releaseAssetPolicyCacheFileName(BUN_AOT_ROLLOUT_POLICY_SPEC, channel)
}

/** Stable 0-99 bucket per install so widening a rollout keeps already-enrolled machines enrolled. */
export function bunAotRolloutBucket(installId: string | undefined): number | null {
  if (!installId) {
    return null
  }
  return (
    createHash('sha256').update(`bun-aot-runtime-rollout:${installId}`).digest().readUInt32BE(0) %
    100
  )
}

export async function readCachedBunAotRolloutPolicy(
  userDataPath: string,
  appVersion: string
): Promise<BunAotRolloutPolicy | null> {
  const scopeKey = policyScopeKey(userDataPath, appVersion)
  const cached = await readCachedReleaseAssetPolicyAsync(
    BUN_AOT_ROLLOUT_POLICY_SPEC,
    userDataPath,
    appVersion
  )
  if (!scopeKey) {
    return cached
  }
  primaryScopeKey ??= scopeKey
  const effective = selectNewerPolicy(activePolicyByScope.get(scopeKey), cached)
  if (effective) {
    activePolicyByScope.set(scopeKey, effective)
  }
  return effective
}

export function getActiveBunAotRolloutPolicy(
  userDataPath?: string,
  appVersion?: string
): BunAotRolloutPolicy | null {
  const key =
    userDataPath !== undefined && appVersion !== undefined
      ? policyScopeKey(userDataPath, appVersion)
      : primaryScopeKey
  return key ? (activePolicyByScope.get(key) ?? null) : null
}
