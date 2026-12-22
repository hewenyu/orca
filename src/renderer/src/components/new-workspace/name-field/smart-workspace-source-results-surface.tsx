import React from 'react'
import { SmartWorkspaceSourceResultList } from '../source-search/SmartWorkspaceSourceResultList'
import type { SmartWorkspaceNameFieldController } from './use-smart-workspace-name-field-controller'

export function SmartWorkspaceSourceResults({
  controller
}: {
  controller: SmartWorkspaceNameFieldController
}): React.JSX.Element {
  return (
    <SmartWorkspaceSourceResultList
      listRef={controller.resultsListRef}
      model={controller}
      onSelect={controller.handleSelect}
    />
  )
}
