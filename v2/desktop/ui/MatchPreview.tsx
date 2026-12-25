import { Text, token } from 'nsh'
import type { SearchMatchPreviewParts } from '../../../src/shared/file-search/search-match-preview'
import { uiScale, uiFamily } from '../settings/device'
import { Geist } from './controls'
import { readable, tint } from './surfaces'

export function MatchPreview(props: {
  parts: SearchMatchPreviewParts
  mono?: boolean
  lines?: number
}) {
  const fill = () => tint(token('notice'), token('background'), 32)
  return (
    <Text
      style={{
        fontFamily: props.mono ? 'Monospace' : uiFamily() || Geist,
        fontSize: 12 * uiScale(),
        lineHeight: Math.round(17 * uiScale()),
        color: token('muted-foreground'),
        minWidth: 0,
        flexShrink: 1,
        numberOfLines: props.lines ?? 1
      }}
    >
      {props.parts.before}
      <Text
        style={{
          backgroundColor: fill(),
          color: readable(token('foreground'), fill()),
          fontWeight: 600
        }}
      >
        {props.parts.match}
      </Text>
      {props.parts.after}
    </Text>
  )
}
