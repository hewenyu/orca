import { Scroll, View, token, windowSize, type JSX } from 'nsh'
import { LabelMetrics } from '../ui/controls'
import { elevation } from '../ui/surfaces'
import { ChatAppearance, trustedAppearance } from './appearance'

const trustedMetrics = () => undefined

export function SecuritySurface(props: { testID: string; children: JSX.Element }) {
  return (
    <ChatAppearance.Provider value={trustedAppearance}>
      <LabelMetrics.Provider value={trustedMetrics}>
        <View
          testID={props.testID}
          style={{
            gap: 8,
            padding: 11,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: token('ring'),
            backgroundColor: token('card'),
            boxShadow: elevation.embedded
          }}
        >
          {props.children}
        </View>
      </LabelMetrics.Provider>
    </ChatAppearance.Provider>
  )
}

export function RequestDetails(props: { children: JSX.Element }) {
  return (
    <Scroll
      testID="approval-details"
      style={{ maxHeight: Math.min(230, windowSize().height * 0.28) }}
    >
      <View selectable style={{ minWidth: 0, paddingHorizontal: 3, paddingRight: 10, gap: 6 }}>
        {props.children}
      </View>
    </Scroll>
  )
}
