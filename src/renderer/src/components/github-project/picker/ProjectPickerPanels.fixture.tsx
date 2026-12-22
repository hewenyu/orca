// Project picker errors quote a long GitHub Enterprise host with no hyphens to break at.
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { ProjectPickerError } from './ProjectPickerPanels'

const LONG_HOST = 'githubenterprise.internalengineering.examplecorporation.com'

export const authErrorLongHost = defineFixture({
  width: 360,
  render: () => (
    <ProjectPickerError
      error={{
        type: 'auth_required',
        message: `Check local GitHub CLI access to ${LONG_HOST}.`
      }}
      host={LONG_HOST}
    />
  )
})
