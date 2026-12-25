/* oxlint-disable react/jsx-no-undef -- NSH supplies Each and If. */
import { View } from 'nsh'
import { Action } from '../ui/controls'
import { AgentMark } from '../ui/AgentMark'
import {
  isNativeChatShellEnvironmentName,
  normalizeNativeChatShellEnvironmentVariables
} from '../../../src/shared/native-chat/settings/native-chat-shell-environment'
import { ChatAppearanceSettings } from './ChatAppearance'
import { EditValue } from './EditValue'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { agentNames } from '../workspaces/agents'
import { Title, Line, Group, Pick, LinkRow, HostToggle, LocalToggle } from './controls'
import { LaunchMode } from './AgentsPage'
import { chatMode, chooseChatPermission, localAgents, permissions } from './agents'

export function Chat(props: ShellProps) {
  const { app } = props
  const settings = app.settings
  const chat = () => settings.text('agentDefaultSurface') === 'chat'
  async function saveNames(text: string) {
    const names = text.split(/[\s,]+/u).filter(Boolean)
    if (!names.every(isNativeChatShellEnvironmentName)) {
      throw new Error(tr('Enter a valid variable name.'))
    }
    await settings.save({
      nativeChatShellEnvironmentVariables: normalizeNativeChatShellEnvironmentVariables(names)
    })
  }
  const idle = () => settings.number('nativeChatIdleStopMinutes', 30)
  return (
    <>
      <Title title="Chat UI" subtitle="Choose how chats look and behave." />
      <Group>
        <Line
          first
          title={chat() ? 'Chat UI is on' : 'Chat UI is off'}
          description={
            chat()
              ? 'New agents open in Chat UI by default.'
              : 'New agents open in the CLI by default.'
          }
        >
          <Action
            testID="chat-default"
            primary={!chat()}
            label={tr(chat() ? 'Turn off' : 'Turn on')}
            disabled={settings.saving('agentDefaultSurface')}
            onPress={() => settings.set('agentDefaultSurface', chat() ? 'terminal' : 'chat')}
          />
        </Line>
      </Group>
      <Group
        title="Default launch mode per agent"
        note="Choose whether each agent opens in Chat UI or its CLI."
      >
        <Each of={localAgents} key={(a) => a}>
          {(agent, index) => (
            <View class="flex-row items-center" style={{ gap: 10 }}>
              <AgentMark agent={agent()} size={17} />
              <View class="flex-1">
                <Line first={index() === 0} title={agentNames[agent()]}>
                  <LaunchMode app={app} agent={agent()} />
                </Line>
              </View>
            </View>
          )}
        </Each>
      </Group>
      <ChatAppearanceSettings app={app} />
      <Group title="Turn activity">
        <LocalToggle
          app={app}
          first
          name="chatTurnDiff"
          title="File changes per turn"
          description="List changed files and line counts below each reply."
        />
        <LocalToggle
          app={app}
          name="chatPullRequests"
          title="Opened pull requests"
          description="List pull requests opened each turn with titles and line counts."
        />
        <HostToggle
          app={app}
          name="nativeChatCiResultLines"
          title="CI results"
          description="Show CI results for pull requests the agent opened or pushed to."
        />
        <HostToggle
          app={app}
          name="nativeChatInlineVisuals"
          title="Inline visuals"
          description="Let agents include charts, diagrams and mockups in new chats."
        />
        <LocalToggle app={app} name="expandedThinking" title="Expand thinking by default" />
        <LocalToggle app={app} name="expandedTools" title="Expand tool calls by default" />
      </Group>
      <Group title="Permissions" note="Applies to new chats on this computer.">
        <Each of={localAgents} key={(a) => a}>
          {(agent, index) => (
            <Line
              first={index() === 0}
              title={agentNames[agent()]}
              description={
                permissions(agent()).find((item) => item.value === chatMode(app, agent()))
                  ?.description
              }
            >
              <Pick
                id={`chat-permissions-${agent()}`}
                value={chatMode(app, agent())}
                choices={permissions(agent())}
                change={(v) => chooseChatPermission(app, agent(), v)}
              />
            </Line>
          )}
        </Each>
        <LinkRow
          title="Settings → Agents"
          icon="Bot"
          id="settings-agent-launch"
          onPress={() => app.route.go('agents')}
        />
      </Group>
      <Group title="Behavior">
        <HostToggle
          app={app}
          first
          name="nativeChatResumeWorkOnRestart"
          title="Resume running chats on restart"
          description="Resume chats that were working when Sunshine quit or updated."
        />
        <LocalToggle
          app={app}
          name="chatScrollToEnd"
          title="Scroll to latest when sending"
          description="Follow the reply when you send a message, even if you’ve scrolled up."
        />
        <LocalToggle
          app={app}
          name="chatNewMessages"
          title="Mark new messages"
          description="Mark where new messages start when you return."
        />
        <LocalToggle
          app={app}
          name="linkPreviews"
          title="Link previews"
          description="Hover over a web address in chat or terminal scrollback to preview it. The site can see Sunshine’s request."
        />
        <LocalToggle
          app={app}
          name="chatSpelling"
          title="Spellcheck and autocorrect"
          description="Use system text corrections in the chat box when available."
        />
        <LocalToggle
          app={app}
          name="chatMarkdown"
          title="Format Markdown as you type"
          description="Preview formatting in the message box. The agent receives your original Markdown."
        />
        <LocalToggle app={app} name="chatLocation" title="Show folder and branch" />
        <LocalToggle
          app={app}
          name="chatContinue"
          title="Show Continue in terminal button"
          description="Open a separate copy of a saved Claude or Codex conversation."
        />
        <HostToggle
          app={app}
          name="nativeChatPromptSuggestions"
          title="Suggested prompts"
          description="Press Tab to accept. Each suggestion counts as an extra Claude or Codex request."
        />
        <HostToggle
          app={app}
          name="nativeChatQueueFollowUps"
          title="Queue follow-ups"
          description="Wait until the current turn ends before sending another message."
        />
        <Line
          title="Stop idle agents after"
          description="Free memory until your next message restarts the agent. Choose Never for agents that work between turns."
        >
          <Pick
            id="chat-idle"
            disabled={settings.saving('nativeChatIdleStopMinutes')}
            value={String(idle())}
            choices={[...new Set([0, 5, 10, 15, 30, 60, 120, 240, idle()])].map((n) => ({
              value: String(n),
              label: n ? tr('{{count}} minutes', { count: n }) : 'Never'
            }))}
            change={(val) => settings.set('nativeChatIdleStopMinutes', Number(val))}
          />
        </Line>
        <HostToggle
          app={app}
          name="nativeChatAutoContinueAfterUsageLimit"
          title="Resume chats when usage limits reset"
          description="When the limit resets at a known time, Sunshine asks the agent to resume with the same models, including for subagents."
        />
        <HostToggle app={app} name="nativeChatIdleCompaction" title="Compact idle Claude chats" />
        <HostToggle app={app} name="nativeChatBackgroundCompaction" title="Background compaction" />
      </Group>
      <Group>
        <HostToggle
          app={app}
          first
          name="nativeChatClaudeArtifactTool"
          title="Claude Artifacts"
          description="Let Claude publish to claude.ai. Adds context and usage to every request starting with the next agent launch."
        />
        <HostToggle
          app={app}
          name="nativeChatInheritShellEnvironment"
          title="Share shell variables with chats"
          description="Claude and Codex inherit all exported login shell variables. Turn off to choose which to share."
        />
        <If when={!settings.checked('nativeChatInheritShellEnvironment', true)}>
          <Line title="Environment variables" stack>
            <EditValue
              id="chat-environment"
              multiline
              value={normalizeNativeChatShellEnvironmentVariables(
                settings.value('nativeChatShellEnvironmentVariables')
              ).join('\n')}
              save={saveNames}
              disabled={settings.saving('nativeChatShellEnvironmentVariables')}
            />
          </Line>
        </If>
      </Group>
      <Group title="Chat names">
        <HostToggle first app={app} name="nativeChatAutoName" title="Name chats automatically" />
        <HostToggle
          app={app}
          name="antigravityChatNaming"
          title="Generate chat titles with Antigravity"
          description="Antigravity names chats from the first message using your Google account’s Antigravity quota."
        />
      </Group>
    </>
  )
}
