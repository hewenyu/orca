import { useState } from 'react'
import { BrowserChromeToolbar } from '@/components/browser-pane/assemble-chrome/toolbar/browser-chrome-toolbar'
import { BrowserReloadControl } from '@/components/browser-pane/assemble-chrome/toolbar/browser-reload-control'
import { useTranslate } from '@/i18n/use-translate'
import { DocPreviewDocumentChip } from './doc-preview-document-chip'
import type { DocPreviewDocumentIdentity } from './doc-preview-document-identity'
import type { DocPreviewHistory } from './doc-preview-webview-history'
import { DocPreviewOverflowMenu } from './doc-preview-overflow-menu'

export function DocPreviewToolbar({
  identity,
  previewId,
  history,
  onReload,
  onHardReload,
  onCopyPath,
  onCopyRelativePath,
  onOpenSource,
  onOpenExternally
}: {
  identity: DocPreviewDocumentIdentity
  previewId: string
  history: DocPreviewHistory
  onReload: () => void
  /** Drops the grant and mints a new one — the preview's equivalent of ignoring every cache. */
  onHardReload: () => void
  onCopyPath: () => void
  onCopyRelativePath: () => void
  onOpenSource: () => void
  onOpenExternally: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [reloadMenuOpen, setReloadMenuOpen] = useState(false)
  const reloadLabel = t(
    'auto.components.editor.HtmlDocPreview.reloadPreviewControl',
    'Reload preview'
  )

  return (
    <BrowserChromeToolbar
      controls={{
        canGoBack: history.canGoBack,
        canGoForward: history.canGoForward,
        goBack: history.goBack,
        goForward: history.goForward,
        reload: onReload,
        navigate: () => {}
      }}
      addressSlot={<DocPreviewDocumentChip identity={identity} />}
      reloadLabel={reloadLabel}
      includeReloadInOverflow={false}
      reloadControl={
        <BrowserReloadControl
          browserPageId={previewId}
          menuOpen={reloadMenuOpen}
          onMenuOpenChange={setReloadMenuOpen}
          label={reloadLabel}
          showShortcutHint={false}
          reloadShortcut=""
          hardReloadShortcut=""
          onPrimary={onReload}
          onReload={onReload}
          onHardReload={onHardReload}
        />
      }
      overflowMenu={(overflow) => (
        <DocPreviewOverflowMenu
          previewId={previewId}
          onReload={onReload}
          onHardReload={onHardReload}
          onOpenSource={onOpenSource}
          onOpenExternally={onOpenExternally}
          onCopyPath={onCopyPath}
          onCopyRelativePath={onCopyRelativePath}
          overflow={overflow}
        />
      )}
    />
  )
}
