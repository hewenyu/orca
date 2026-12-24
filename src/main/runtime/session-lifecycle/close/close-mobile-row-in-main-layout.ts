import { OrcaRuntimeWithRefuseUnattributedMobileSessionTabClose } from './refuse-unattributed-mobile-session-tab-close'
import type {
  RuntimeMobileSessionBrowserTab,
  RuntimeMobileSessionTerminalTab
} from '../../../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type {
  RuntimeMobileSessionTabsSnapshot,
  RuntimeSessionTabCloseReason
} from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { windowOwns } from '../../session-tabs/person/person-workspace-target'
import { startedMainTerminalSurfaces } from '../../terminal/surface/main-terminal-surfaces'
import {
  closeInMainLayout,
  type MainLayoutClose
} from '../../session-tabs/layout/main-layout-close-command'
import type { ExplicitCloseStop } from '../../session-tabs/terminal-retirement/explicit-terminal-close-pty-stops'
import {
  closeMobileEditorSessionTab,
  type MobileEditorSessionTab
} from './close-mobile-editor-session-tab'
import { retireTerminalSurfacesFromSnapshot } from '../../terminal/surface/mobile-session-terminal-retirement'

export abstract class OrcaRuntimeWithCloseMobileRowInMainLayout extends OrcaRuntimeWithRefuseUnattributedMobileSessionTabClose {
  protected abstract stopExplicitlyClosedTabPtys(
    ptyIds: readonly string[],
    addressedPtyId: string
  ): Promise<ExplicitCloseStop>

  /** Close parent::leaf as a pane or parent as a tab; null falls back for workspaces/rows main does not own. */
  protected async closeMobileRowInMainLayout(
    worktreeId: string,
    tabId: string,
    row: RuntimeMobileSessionTerminalTab,
    options: {
      force?: boolean
      reason?: RuntimeSessionTabCloseReason
      localPtyTeardownOwnedExternally?: boolean
    }
  ): Promise<MainLayoutClose | null> {
    const surfaces = startedMainTerminalSurfaces(this)
    if (!surfaces?.ownsWorkspace(worktreeId)) {
      return null
    }
    const close = await closeInMainLayout(
      {
        panesOfTab: (id) => surfaces.panesOfTab(id),
        applyLayoutCommand: (command) => this.applyLayoutCommand(command),
        stop: (ptyIds, addressed) => this.stopExplicitlyClosedTabPtys(ptyIds, addressed),
        remoteSessionIdOf: (id) =>
          this.getWorkspaceSessionForWorktree(worktreeId)?.remoteSessionIdsByTabId?.[id]
      },
      {
        worktreeId,
        tabId: row.parentTabId,
        leafId: row.leafId,
        wholeTab: row.id !== tabId,
        force: options.force,
        // A terminal-gone lifecycle echo does not authorize termination.
        stopEnded:
          options.localPtyTeardownOwnedExternally !== true &&
          (options.reason === undefined || options.reason === 'user'),
        recordClose: options.reason ?? 'user'
      }
    )
    if (close) {
      this.retireMainClosedRows(worktreeId, row.parentTabId, close.closesTab ? null : row.leafId)
    }
    return close
  }

  protected async closeMobileEditorSessionTab(
    worktreeId: string,
    tab: MobileEditorSessionTab,
    force: boolean | undefined
  ): Promise<void> {
    const notifier = this.notifier
    await closeMobileEditorSessionTab(
      this,
      {
        ...(notifier?.closeSessionTab
          ? { closeSessionTabInWindow: (tabId, wt) => notifier.closeSessionTab!(tabId, wt) }
          : {}),
        ownsMainLayoutTab: (id, tabId) =>
          startedMainTerminalSurfaces(this)?.ownedTabOf(id, tabId)?.id === tabId,
        applyLayoutCommand: (command) => this.applyLayoutCommand(command)
      },
      worktreeId,
      tab,
      force
    )
  }

  protected async closeMobileBrowserSessionTab(
    worktreeId: string,
    _snapshot: RuntimeMobileSessionTabsSnapshot,
    tab: RuntimeMobileSessionBrowserTab,
    options: { force?: boolean; reason?: RuntimeSessionTabCloseReason },
    _closeClientPage: (params: { worktree: string; page: string }) => Promise<unknown>
  ): Promise<boolean> {
    const pageId = tab.browserPageId
    if (!windowOwns(worktreeId) || !this.notifier?.closeSessionTab) {
      if (options.reason !== undefined && options.reason !== 'user') {
        return false
      }
      if (
        await this.closeHeadlessBrowserRow(
          worktreeId,
          pageId ?? tab.id,
          options.force,
          Boolean(pageId)
        )
      ) {
        return true
      }
      throw new Error('runtime_unavailable')
    }
    await this.notifier.closeSessionTab(tab.id, worktreeId)
    return true
  }

  protected async closeHeadlessBrowserRow(
    worktreeId: string,
    tabId: string,
    force: boolean | undefined,
    preferPage = false
  ): Promise<boolean> {
    const session = this.getWorkspaceSessionForWorktree(worktreeId)
    const unifiedTabs = session?.unifiedTabs?.[worktreeId] ?? []
    const browserTabs = session?.browserTabsByWorktree?.[worktreeId] ?? []
    const pageMatchedTab = browserTabs.find((e) =>
      (e.pageIds?.length ? e.pageIds : [e.id]).includes(tabId)
    )
    const unified = unifiedTabs.find((e) => e.contentType === 'browser' && e.id === tabId)
    const browserTab = preferPage
      ? (pageMatchedTab ??
        (unified ? browserTabs.find((e) => e.id === unified.entityId) : undefined))
      : unified
        ? browserTabs.find((e) => e.id === unified.entityId)
        : pageMatchedTab
    if (!unified && !browserTab) {
      return false
    }
    const singlePage = Boolean(
      (preferPage || !unified) &&
      browserTab?.pageIds &&
      browserTab.pageIds.length > 1 &&
      browserTab.pageIds.includes(tabId)
    )
    const entryId =
      unified?.id ??
      unifiedTabs.find((e) => e.contentType === 'browser' && e.entityId === browserTab!.id)?.id ??
      browserTab!.id
    const reply = await this.applyLayoutCommand(
      singlePage
        ? {
            type: 'closeBrowserPage',
            workspace: worktreeId,
            browserTabId: browserTab!.id,
            pageId: tabId
          }
        : {
            type: 'closeTabs',
            workspace: worktreeId,
            tabIds: [entryId],
            ...(force ? { force: true } : { refusePinned: true })
          }
    )
    if (!reply.ok && reply.code === 'workspace_not_found') {
      return false
    }
    const refusal = reply.ok ? reply.result.refused?.[0]?.code : reply.code
    if (refusal) {
      throw new Error(refusal)
    }
    if (
      !reply.ok ||
      (!singlePage && reply.result.closed && !reply.result.closed.includes(entryId))
    ) {
      return false
    }
    const retiredPageIds = singlePage
      ? [tabId]
      : [
          ...new Set([
            ...(browserTab?.pageIds ?? []),
            ...(browserTab?.activePageId ? [browserTab.activePageId] : []),
            browserTab?.id ?? tabId
          ])
        ]
    for (const retiredPageId of retiredPageIds) {
      this.retireRuntimeOwnedBrowserSessionTab(worktreeId, retiredPageId, { skipSavedClose: true })
    }
    return true
  }

  /** Retire rows immediately: window snapshots and exiting SSH registrations lag main's close. leafId=null retires the tab. Interim until main merges layout per commit (L260). */
  private retireMainClosedRows(worktreeId: string, tabId: string, leafId: string | null): void {
    let snapshot = this.mobileSessionTabsByWorktree.get(worktreeId)
    const rows = (snapshot?.tabs ?? []).filter(
      (candidate): candidate is RuntimeMobileSessionTerminalTab =>
        candidate.type === 'terminal' &&
        candidate.parentTabId === tabId &&
        (leafId === null || candidate.leafId === leafId)
    )
    for (const row of rows) {
      const proof = snapshot && this.getMobileSessionTerminalRetirementProof(worktreeId, row)
      const retired =
        snapshot &&
        retireTerminalSurfacesFromSnapshot({
          snapshot,
          ptyId: row.ptyId ?? row.parentLayout?.ptyIdsByLeafId?.[row.leafId] ?? '',
          exactSurfaces: [{ parentTabId: tabId, leafId: row.leafId }],
          exactOnly: true,
          ...(proof ? { retirementProofs: [proof] } : {})
        })
      snapshot = retired ? retired.snapshot : snapshot
    }
    if (snapshot && rows.length > 0) {
      this.storeMobileSessionSnapshot(worktreeId, snapshot)
      this.notifyMobileSessionTabsChanged(worktreeId)
    }
  }
}
