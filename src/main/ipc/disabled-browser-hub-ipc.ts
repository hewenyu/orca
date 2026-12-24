import { ipcMain } from 'electron'
import { BROWSER_PASSKEY_REQUEST_LIST_CHANNEL } from '../../shared/browser/prompts/browser-passkey-request'
import { BROWSER_SIGN_IN_IMPORT_OFFER_LIST_CHANNEL } from '../../shared/browser/cookies/browser-sign-in-import-offer'
import {
  embeddedBrowserDisabledMessage,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../shared/personal/phase1-surface-policy'

const BROWSER_HUB_IPC_CHANNELS = [
  'browser:registerGuest',
  'browser:getGuestMetadata',
  'browser:prepareSshWorkspacePartition',
  'browser:repairGuestRegistration',
  'browser:isGuestRegistered',
  'browser:unregisterGuest',
  'browser:respondWebAuthnAccount',
  'browser:cancelPasskeyRequest',
  'browser:listPasskeyRequests',
  'browser:respondPagePrompt',
  'browser:openStreamedExternalAppLink',
  'browser:proceedCertificate',
  'browser:activeTabChanged',
  'browser:getPageSiteDisplay',
  'browser:zoomPage',
  'browser:setPageSiteColorScheme',
  'browser:setPageSiteFitWidth',
  'browser:setPageAudioMuted',
  'browser:openDevTools',
  'browser:closeDevTools',
  'browser:setDevToolsDockBounds',
  'browser:addWordToDictionary',
  'browser:copyImageAt',
  'browser:setViewportOverride',
  'browser:setAnnotationViewportBridge',
  'browser:publishClientPageMetadata',
  'browser:cancelDownload',
  'browser:preparePageAttach',
  'browser:waitForPageRestore',
  'browser:reserveGuestDiscard',
  'browser:acknowledgeGuestRemoval',
  'browser:wakeClientPage',
  'browser:getGuestDiscardProtection',
  'browser:insertDictationText',
  'browser:setGrabMode',
  'browser:captureCleanPage',
  'browser:awaitGrabSelection',
  'browser:setGrabLabelAvoidArea',
  'browser:grabPickedElementPresent',
  'browser:cancelGrab',
  'browser:captureSelectionScreenshot',
  'browser:extractHoverPayload',
  'browser:navigateGrabSelection',
  'browser:session:listProfiles',
  'browser:session:getDefaultProfile',
  'browser:session:createProfile',
  'browser:session:ensureManagedProfile',
  'browser:identity:get',
  'browser:identity:set',
  'browser:session:deleteProfile',
  'browser:session:setDefaultProfile',
  'browser:session:importCookies',
  'browser:session:resolvePartition',
  'browser:sitePermissions:list',
  'browser:sitePermissions:set',
  'browser:session:googleCookieClearTarget',
  'browser:session:clearGoogleCookies',
  'browser:session:importFromBrowserForClientHost',
  'browser:session:importCookiesForClientHost',
  'browser:session:clearCookies',
  'browser:session:clearCookiesForClientHost',
  'browser:session:clearCookiesForSshHost',
  'browser:session:detectBrowsers',
  'browser:session:detectBrowsersForClientHost',
  'browser:session:importFromBrowser',
  'browser:session:listSourceSites',
  'browser:session:cookieRefreshSource',
  'browser:session:refreshCookies',
  'browser:session:importDataFromBrowser',
  'browserExtensions:list',
  'browserExtensions:setEnabled',
  'browserExtensions:remove',
  'browserExtensions:loadUnpacked',
  'browserExtensions:reload',
  'browserExtensions:openOptions',
  'browserExtensions:reviewUpdate',
  'browserExtensions:toolbarState',
  'browserExtensions:setPinned',
  'browserExtensions:activateAction',
  'browserExtensions:pageIcon',
  'browserExtensions:sidePanels',
  'browserExtensions:sidePanelAttach',
  'browserExtensions:sidePanelClose',
  'browserExtensions:sidePanelShown',
  'browserExtensions:installFromWebStore',
  'browserExtensions:respondInstallPrompt',
  'browserExtensions:contextMenuClick',
  'browserExtensions:actionContextMenu',
  'browserPasswords:getStatus',
  'browserPasswords:list',
  'browserPasswords:respondSavePrompt',
  'browserPasswords:fill',
  'browserPasswords:getEntryDetails',
  'browserPasswords:copyPassword',
  'browserPasswords:addEntry',
  'browserPasswords:updateEntry',
  'browserPasswords:deleteEntry',
  'browserPasswords:deleteAll',
  'browserPasswords:listNever',
  'browserPasswords:removeNever',
  'browserPasswords:importCsv',
  'browserPasswords:importFromBrowser',
  'browser:listSignInImportOffers',
  'browser:respondSignInImportOffer'
] as const

export function registerDisabledBrowserHubHandlers(): void {
  ipcMain.removeHandler('browser:session:clientRouteImportSources')
  ipcMain.handle('browser:session:clientRouteImportSources', () => ({}))
  for (const channel of BROWSER_HUB_IPC_CHANNELS) {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, () => {
      if (channel === BROWSER_PASSKEY_REQUEST_LIST_CHANNEL) {
        return []
      }
      if (channel === BROWSER_SIGN_IN_IMPORT_OFFER_LIST_CHANNEL) {
        return []
      }
      if (channel === 'browser:session:listProfiles') {
        return []
      }
      if (channel === 'browser:session:getDefaultProfile') {
        return null
      }
      throw Object.assign(new Error(embeddedBrowserDisabledMessage()), {
        code: PHASE1_STRIPPED_SURFACE_CODE
      })
    })
  }
}
