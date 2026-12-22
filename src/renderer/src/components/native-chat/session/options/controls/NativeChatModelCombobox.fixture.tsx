import { TooltipProvider } from '@/components/ui/tooltip'
import { defineFixture } from '../../../../../component-fixtures/component-fixture'
import type { SessionOptionSelectChoice } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatModelCombobox } from './NativeChatModelCombobox'

const claudeChoices: SessionOptionSelectChoice[] = [
  { value: 'claude-opus-5', label: 'Opus 5' },
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8', legacy: true }
]
const codexChoices: SessionOptionSelectChoice[] = [
  { value: 'gpt-6.1-sol', label: 'GPT-6.1-Sol' },
  { value: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
  { value: 'gpt-6-sol', label: 'GPT-6-Sol', legacy: true }
]

const noop = () => {}
function picker(
  choices: SessionOptionSelectChoice[],
  interact?: (frame: HTMLElement) => Promise<void>
) {
  return defineFixture({
    width: 340,
    render: () => (
      <TooltipProvider>
        <div className="native-chat-appearance rounded-md border bg-popover p-1 text-popover-foreground">
          <NativeChatModelCombobox
            choices={choices}
            currentValue={choices[0].value}
            readOnly={false}
            readOnlyReason={null}
            busy={false}
            onSelect={noop}
          />
        </div>
      </TooltipProvider>
    ),
    ...(interact ? { interact } : {})
  })
}

async function typeSearch(frame: HTMLElement, query: string): Promise<void> {
  const input = frame.querySelector<HTMLInputElement>('[cmdk-input]')
  if (!input) {
    return
  }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, query)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 50))
}

export const claude = picker(claudeChoices)
export const codex = picker(codexChoices)
export const codexEmptySearch = picker(codexChoices, (frame) => typeSearch(frame, 'no-match'))
