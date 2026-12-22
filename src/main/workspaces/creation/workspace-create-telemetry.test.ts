import { describe, expect, it } from 'vitest'
import { workspaceCreatedSchema } from '../../../shared/telemetry/schemas/telemetry-app-event-schemas'
import { multiRepoProjectChangedSchema } from '../../../shared/telemetry/schemas/telemetry-repository-event-schemas'
import { validate } from '../../telemetry/validator'

describe('workspace_created and multi_repo_project_changed schemas', () => {
  it('accepts Task Folder buckets and rejects unknown keys or raw counts', () => {
    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        task_folder_root: 'folder',
        task_folder_member_count_bucket: '2-3'
      }).success
    ).toBe(true)

    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        task_folder_root: 'git',
        task_folder_member_count_bucket: 3
      }).success
    ).toBe(false)

    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        path: '/Users/example/repo'
      }).success
    ).toBe(false)

    expect(
      validate('multi_repo_project_changed', {
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false
      }).ok
    ).toBe(true)

    expect(
      multiRepoProjectChangedSchema.safeParse({
        action: 'group_upgraded',
        member_count_bucket: 3,
        added_count_bucket: '2-3',
        was_multi_repo: false
      }).success
    ).toBe(false)

    expect(
      multiRepoProjectChangedSchema.safeParse({
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false,
        repoName: 'secret-repo'
      }).success
    ).toBe(false)
  })
})
