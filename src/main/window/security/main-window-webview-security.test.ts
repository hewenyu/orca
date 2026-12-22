import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import {
  buildDocPreviewUrl,
  DOC_PREVIEW_PARTITION
} from '../../../shared/document-preview/doc-preview-scheme'
import {
  mintDocPreviewGrant,
  getDocPreviewGrant
} from '../../browser/document-preview/doc-preview-grant-registry'
import { trackDocPreviewGrantOwner } from '../../browser/document-preview/doc-preview-grant-owners'
import {
  installMainWindowWebviewSecurity,
  prepareDocumentPreview
} from './main-window-webview-security'

vi.mock('electron', async () => {
  const { EventEmitter: Emitter } = await import('node:events')
  const preview = Object.assign(new Emitter(), {
    protocol: { isProtocolHandled: () => false, handle: () => {} },
    webRequest: { onBeforeRequest: () => {} },
    setPermissionRequestHandler: () => {},
    setPermissionCheckHandler: () => {},
    setDisplayMediaRequestHandler: () => {}
  })
  return {
    app: Object.assign(new Emitter(), { getPath: () => '/tmp/yueban-test-userdata' }),
    ipcMain: new Emitter(),
    session: { fromPartition: () => preview },
    shell: { openExternal: () => {} }
  }
})

function documentHost(id: number) {
  const host = Object.assign(new EventEmitter(), {
    id,
    isDestroyed: () => false,
    setWindowOpenHandler: () => {},
    setWebRTCIPHandlingPolicy: () => {}
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the host event surface runs in this boundary test.
  const window = { webContents: host } as unknown as Electron.BrowserWindow
  installMainWindowWebviewSecurity(window)
  const grant = mintDocPreviewGrant({
    owner: {
      kind: 'runtime',
      environmentId: 'local',
      worktreeRoot: '/project',
      worktreeSelector: 'path:/project'
    },
    root: '/project/docs',
    entryRelativePath: 'index.html',
    browserPageId: `preview-${id}`
  })
  trackDocPreviewGrantOwner(grant.id, window.webContents)
  const attach = (
    src: string,
    partition: string = DOC_PREVIEW_PARTITION
  ): Electron.WebPreferences | null => {
    let denied = false
    const prefs: Electron.WebPreferences = {
      partition,
      preload: '/other.js',
      nodeIntegration: true
    }
    host.emit(
      'will-attach-webview',
      {
        preventDefault: () => {
          denied = true
        }
      },
      prefs,
      { src }
    )
    return denied ? null : prefs
  }
  return { host, url: buildDocPreviewUrl(grant.id, 'index.html'), id: grant.id, attach }
}

it('admits only the current document owner and expires its grants independently on reload or close', async () => {
  const a = documentHost(1)
  const b = documentHost(2)
  try {
    expect(a.attach(a.url)).toBeNull()
    await prepareDocumentPreview()
    expect(a.attach(b.url)).toBeNull()
    expect(a.attach('https://example.org')).toBeNull()
    expect(a.attach(a.url, 'persist:untrusted')).toBeNull()
    const admitted = a.attach(a.url)
    expect(admitted).toMatchObject({
      sandbox: true,
      webSecurity: true,
      nodeIntegration: false,
      contextIsolation: true
    })
    expect(admitted?.preload).toMatch(/[/\\]doc-preview-link-preload\.js$/)
    a.host.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    expect(a.attach(a.url)).not.toBeNull()
    a.host.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(getDocPreviewGrant(a.id)).toBeFalsy()
    expect(a.attach(a.url)).toBeNull()
    expect(b.attach(b.url)).not.toBeNull()
  } finally {
    a.host.emit('destroyed')
    b.host.emit('destroyed')
  }
  expect(getDocPreviewGrant(b.id)).toBeFalsy()
})
