import { isPathInsideOrEqual } from '../../../src/shared/file-access/cross-platform-path'
import { getProjectGroupSubtreeIds } from '../../../src/shared/project/groups/project-groups'
import type { Project } from '../shell/catalog'

export function sourceProjects(group: Project | undefined, projects: Project[]) {
  if (!group?.groupId || !group.path) {
    return []
  }
  const groups = projects.flatMap((p) =>
    p.groupId ? [{ id: p.groupId, parentGroupId: p.projectGroupId ?? null }] : []
  )
  const ids = getProjectGroupSubtreeIds(groups, group.groupId)
  return projects.filter(
    (p) =>
      p.kind === 'git' &&
      ((p.projectGroupId && ids.has(p.projectGroupId)) || isPathInsideOrEqual(group.path, p.path))
  )
}

export function sidebarProjects(projects: Project[], collapsed: string[]) {
  const groups = new Set(projects.flatMap((p) => (p.groupId ? [p.groupId] : [])))
  const list: { project: Project; depth: number }[] = []
  const seen = new Set<string>()
  function visit(project: Project, depth: number, hidden: boolean) {
    if (seen.has(project.id)) {
      return
    }
    seen.add(project.id)
    if (!hidden) {
      list.push({ project, depth })
    }
    if (project.groupId) {
      for (const p of projects) {
        if (p.projectGroupId === project.groupId) {
          visit(p, depth + 1, hidden || collapsed.includes(project.id))
        }
      }
    }
  }
  for (const p of projects) {
    if (!p.projectGroupId || !groups.has(p.projectGroupId)) {
      visit(p, 0, false)
    }
  }
  for (const p of projects) {
    if (!seen.has(p.id)) {
      visit(p, 0, false)
    }
  }
  return list
}

export function projectChoices(projects: Project[], parentId?: string) {
  return parentId
    ? sourceProjects(
        projects.find((p) => p.id === parentId),
        projects
      )
    : projects.filter((p) => p.path)
}
