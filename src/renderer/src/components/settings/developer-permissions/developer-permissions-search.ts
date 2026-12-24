import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import type { DeveloperPermissionId } from '../../../../../shared/app-lifecycle/permissions/developer-permissions-types'

export const DEVELOPER_PERMISSIONS_OVERVIEW_ID = 'developer-permissions-overview'

export function getDeveloperPermissionSettingId(id: DeveloperPermissionId): string {
  return `developer-permissions-${id}`
}

export const getDeveloperPermissionsPaneSearchEntries = createLocalizedCatalog(() => [
  {
    targetSectionId: DEVELOPER_PERMISSIONS_OVERVIEW_ID,
    title: translate(
      'auto.components.settings.developer.permissions.search.ad085fa291',
      'Developer permissions'
    ),
    description: translate(
      'auto.components.settings.developer.permissions.search.bc8ac95310',
      'macOS permissions for terminal-launched developer tools.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.a98aa11a9c',
        'permissions'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.2270ccff3f',
        'privacy'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.0c13b249e3',
        'tcc'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.6db4fca386',
        'macos'
      ),
      translate(
        'auto.components.settings.developer.permissions.search.4e225e7c56',
        'developer tools'
      )
    ]
  },
  {
    targetSectionId: getDeveloperPermissionSettingId('full-disk-access'),
    title: translate(
      'auto.components.settings.developer.permissions.search.bbf543a3a1',
      'Full Disk Access'
    ),
    description: translate(
      'auto.components.settings.developer.permissions.search.05ab708ee5',
      'Open the macOS privacy pane for protected project and worktree file access.'
    ),
    keywords: [
      translate(
        'auto.components.settings.developer.permissions.search.c10e36cbd1',
        'full disk access'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.4438f81bfa',
        'documents'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.a0c19119fb',
        'downloads'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.ce07159ff5',
        'desktop'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.3e0131e45d',
        'icloud'
      )
    ]
  },
  {
    targetSectionId: getDeveloperPermissionSettingId('local-network'),
    title: translate(
      'auto.components.settings.DeveloperPermissionsPane.78b1e0b9d4',
      'Local network'
    ),
    description: 'Allow LAN mobile remote pairing and local dev servers on your local network.',
    keywords: [
      // Index both UI LAN and macOS Local Network wording through localized catalogs.
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.87620e6416',
        'lan'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.fa3239cd42',
        'local network',
        { aliases: ['local-network'] }
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.78a10b826f',
        'bonjour'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.developer.permissions.search.11653d3f42',
        'mdns'
      ),
      'mobile pairing'
    ]
  }
])
