import { defineMethod } from '../../core'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import {
  orcaCloudAccountDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../../shared/personal/phase1-surface-policy'
import {
  ArtifactsDeleteParams,
  ListOptions,
  MobileArtifactListParams,
  SourceRequest,
  WriteRequest
} from '../../../../../shared/rpc-contract/artifacts/artifacts-params'

function assertOrcaCloudArtifactsEnabled(): void {
  if (!PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, orcaCloudAccountDisabledMessage(), {
      retryable: false
    })
  }
}

export const ARTIFACT_METHODS = [
  defineMethod({
    name: 'artifacts.mobileAvailability',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) =>
      PERSONAL_PHASE1_SURFACES.orcaCloudAccount ? runtime.mobileArtifactsAvailable() : false
  }),
  defineMethod({
    name: 'artifacts.mobileList',
    permission: 'workspace',
    share: 'not-shared',
    params: MobileArtifactListParams,
    handler: async ({ cursor }, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      if (!runtime.mobileArtifactsAvailable()) {
        return { status: 'disabled' }
      }
      const result = await runtime.listArtifacts({ cursor })
      if (!runtime.mobileArtifactsAvailable()) {
        return { status: 'disabled' }
      }
      if (result.status !== 'ok') {
        return { status: result.status }
      }
      return {
        status: 'ok',
        value: {
          nextCursor: result.value.nextCursor,
          artifacts: result.value.artifacts
            .filter(({ artifact }) => !artifact.deletedAt)
            .map(({ artifact, shareUrl }) => {
              const { slug, title, originalFileName, sourceContentType, updatedAt, expiresAt } =
                artifact
              return {
                shareUrl,
                artifact: { slug, title, originalFileName, sourceContentType, updatedAt, expiresAt }
              }
            })
        }
      }
    }
  }),
  defineMethod({
    name: 'artifacts.list',
    permission: 'workspace',
    share: 'not-shared',
    params: ListOptions,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.listArtifacts(params)
    }
  }),
  defineMethod({
    name: 'artifacts.getPublishedLink',
    permission: 'workspace',
    share: 'not-shared',
    params: SourceRequest,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.getPublishedArtifactLink(params)
    }
  }),
  defineMethod({
    name: 'artifacts.share',
    permission: 'workspace',
    share: 'not-shared',
    params: WriteRequest,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.shareArtifact(params)
    }
  }),
  defineMethod({
    name: 'artifacts.publish',
    permission: 'workspace',
    share: 'not-shared',
    params: WriteRequest,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.publishArtifact(params)
    }
  }),
  defineMethod({
    name: 'artifacts.update',
    permission: 'workspace',
    share: 'not-shared',
    params: WriteRequest,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.updateArtifact(params)
    }
  }),
  defineMethod({
    name: 'artifacts.unshare',
    permission: 'workspace',
    share: 'not-shared',
    params: SourceRequest,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.unshareArtifact(params)
    }
  }),
  defineMethod({
    name: 'artifacts.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: ArtifactsDeleteParams,
    handler: (params, { runtime }) => {
      assertOrcaCloudArtifactsEnabled()
      return runtime.deleteArtifact(params.id, params)
    }
  })
]
