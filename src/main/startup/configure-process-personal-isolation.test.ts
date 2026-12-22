import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PERSONAL_BRAND } from '../../shared/app-lifecycle/identity/personal-brand'
import { configureDevUserDataPath, configureOrcaUserDataPathEnv } from './configure-process'

const mockState = vi.hoisted(() => ({
  appData: '/mock/appData',
  userData: '/mock/appData/Orca',
  switches: new Set<string>()
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getName: () => PERSONAL_BRAND.productName,
    getPath: (name: string) => {
      if (name === 'appData') {
        return mockState.appData
      }
      if (name === 'userData') {
        return mockState.userData
      }
      return `/mock/${name}`
    },
    setPath: (name: string, value: string) => {
      if (name === 'userData') {
        mockState.userData = value
      }
    },
    commandLine: {
      hasSwitch: (flag: string) => mockState.switches.has(flag),
      getSwitchValue: () => ''
    }
  }
}))

const originalUserDataPathEnv = process.env.ORCA_USER_DATA_PATH
const originalDevUserDataPathEnv = process.env.ORCA_DEV_USER_DATA_PATH
const originalE2eUserDataDirEnv = process.env.ORCA_E2E_USER_DATA_DIR

describe('packaged Orca Personal userData isolation', () => {
  beforeEach(() => {
    mockState.appData = '/mock/appData'
    mockState.userData = '/mock/appData/Orca'
    mockState.switches.clear()
    delete process.env.ORCA_USER_DATA_PATH
    delete process.env.ORCA_DEV_USER_DATA_PATH
    delete process.env.ORCA_E2E_USER_DATA_DIR
  })

  afterEach(() => {
    if (originalUserDataPathEnv === undefined) {
      delete process.env.ORCA_USER_DATA_PATH
    } else {
      process.env.ORCA_USER_DATA_PATH = originalUserDataPathEnv
    }
    if (originalDevUserDataPathEnv === undefined) {
      delete process.env.ORCA_DEV_USER_DATA_PATH
    } else {
      process.env.ORCA_DEV_USER_DATA_PATH = originalDevUserDataPathEnv
    }
    if (originalE2eUserDataDirEnv === undefined) {
      delete process.env.ORCA_E2E_USER_DATA_DIR
    } else {
      process.env.ORCA_E2E_USER_DATA_DIR = originalE2eUserDataDirEnv
    }
  })

  it('sets packaged userData to PERSONAL_BRAND.userDataDirName and ignores inherited ORCA_USER_DATA_PATH', () => {
    process.env.ORCA_USER_DATA_PATH = '/upstream/user/Library/Application Support/orca'

    configureDevUserDataPath(false)
    configureOrcaUserDataPathEnv()

    const expected = join(mockState.appData, PERSONAL_BRAND.userDataDirName)
    expect(mockState.userData).toBe(expected)
    expect(process.env.ORCA_USER_DATA_PATH).toBe(expected)
  })

  it('honors an explicit --user-data-dir switch for packaged launches', () => {
    const explicitUserData = '/custom/explicit/orca-personal-profile'
    mockState.userData = explicitUserData
    mockState.switches.add('user-data-dir')
    process.env.ORCA_USER_DATA_PATH = '/upstream/user/Library/Application Support/orca'

    configureDevUserDataPath(false)
    configureOrcaUserDataPathEnv()

    expect(mockState.userData).toBe(explicitUserData)
    expect(process.env.ORCA_USER_DATA_PATH).toBe(explicitUserData)
  })
})
