/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { View, signal, token } from 'nsh'
import { Button } from 'nsh/base'
import {
  REPO_COLORS,
  normalizeRepoBadgeColor
} from '../../../../src/shared/repository/appearance/repo-badge-color'
import {
  MAX_REPO_ICON_UPLOAD_BYTES,
  sanitizeRepoMonogramText,
  type RepoIcon
} from '../../../../src/shared/repository/appearance/repo-icon'
import { Section } from './Section'
import { tr } from '../../i18n/language'
import { Action, Label, Tool, type Glyph } from '../../ui/controls'
import { Badge } from '../../workspaces/ProjectBadge'
import { Group, Line, Toggle } from '../controls'
import { EditValue } from '../EditValue'
import { pickImage } from '../image'
import type { ProjectProps } from './state'

const marks: Glyph[] = [
  'Folder',
  'FolderGit2',
  'House',
  'Layers',
  'Globe',
  'Code',
  'GitBranch',
  'Terminal',
  'Box',
  'Bot',
  'BookOpen',
  'Sparkles',
  'Server',
  'Monitor'
]
const modes = ['Letters', 'Avatar', 'Icon', 'Emoji'] as const
export function General(props: ProjectProps) {
  const { state: s } = props
  const { repo } = s
  const initial = repo().repoIcon?.type
  const mode = signal<string>(
    initial === 'image'
      ? 'Avatar'
      : initial === 'lucide'
        ? 'Icon'
        : initial === 'emoji'
          ? 'Emoji'
          : 'Letters'
  )
  const letters = () => {
    const current = repo().repoIcon
    return current?.type === 'letters' ? current.text : repo().displayName.slice(0, 2).toUpperCase()
  }
  const emoji = () => {
    const current = repo().repoIcon
    return current?.type === 'emoji' ? current.emoji : ''
  }
  const icon = (repoIcon: RepoIcon | null) => s.changeRepo({ repoIcon })
  const custom = signal(false)
  async function name(input: string) {
    const displayName = input.trim()
    if (!displayName) {
      throw new Error(tr('Enter a project name.'))
    }
    await s.changeRepo({ displayName })
  }
  async function color(input: string) {
    const badgeColor = normalizeRepoBadgeColor(input)
    if (!badgeColor) {
      throw new Error(tr('Enter a hex color.'))
    }
    await s.changeRepo({ badgeColor })
  }
  async function upload() {
    const src = await pickImage(MAX_REPO_ICON_UPLOAD_BYTES)
    if (src) {
      await icon({ type: 'image', source: 'upload', src })
    }
  }
  async function setLetters(input: string) {
    const text = sanitizeRepoMonogramText(input)
    if (!text || text !== input.trim().normalize('NFC')) {
      throw new Error(tr('Enter one or two letters or digits.'))
    }
    await icon({ type: 'letters', text })
  }
  async function setEmoji(input: string) {
    const value = input.trim()
    if (
      !value ||
      value.length > 16 ||
      !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value)
    ) {
      throw new Error(tr('Choose an emoji.'))
    }
    await icon({ type: 'emoji', emoji: value })
  }
  return (
    <>
      <Section title="Identity" note="Name, icon, and project-wide defaults.">
        <Line first title="Display name" stack>
          <EditValue
            id="project-name"
            value={repo().displayName}
            save={name}
            disabled={s.pending()}
          />
        </Line>
        <View class="flex-row items-center" style={{ gap: 11, paddingVertical: 10 }}>
          <Badge project={repo()} size={38} />
          <View style={{ flex: 1, gap: 4 }}>
            <Label weight={500}>{tr('Project icon')}</Label>
            <Label size={12} ink="muted-foreground">
              {repo().repoIcon?.type === 'image'
                ? tr('Avatar')
                : repo().repoIcon?.type === 'emoji'
                  ? emoji()
                  : repo().repoIcon?.type === 'lucide'
                    ? tr('Icon')
                    : `${tr('Letters')} “${letters()}”`}
            </Label>
          </View>
          <Action
            label={tr('Reset')}
            testID="icon-reset"
            onPress={() => s.submit(icon(null))}
            disabled={s.pending()}
          />
        </View>
        <Line first title="Color" stack>
          <View class="flex-row items-center flex-wrap" style={{ gap: 9 }}>
            <Each of={REPO_COLORS.slice()}>
              {(color, index) => (
                <Button
                  testID={`project-color-${index()}`}
                  accessibilityLabel={color()}
                  disabled={s.pending()}
                  style={{
                    width: 27,
                    height: 27,
                    borderRadius: 5,
                    backgroundColor: color(),
                    borderWidth: repo().badgeColor === color() ? 2 : 0,
                    borderColor: token('foreground')
                  }}
                  onPress={() => s.submit(s.changeRepo({ badgeColor: color() }))}
                />
              )}
            </Each>
            <Action
              label={tr('Custom')}
              testID="color-custom"
              onPress={() => custom.update((v) => !v)}
            />
          </View>
          <If when={custom()}>
            <EditValue id="project-custom-color" value={repo().badgeColor} save={color} />
          </If>
        </Line>
        <View style={{ gap: 11, paddingBottom: 17, paddingTop: 10 }}>
          <View class="flex-row flex-wrap" style={{ gap: 7 }}>
            <Each of={modes.slice()}>
              {(item) => (
                <Button
                  testID={`icon-${item()}`}
                  onPress={() => mode.set(item())}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderBottomWidth: 2,
                    borderBottomColor: mode() === item() ? token('foreground') : 'transparent'
                  }}
                >
                  <Label weight={500} ink={mode() === item() ? 'foreground' : 'muted-foreground'}>
                    {tr(item())}
                  </Label>
                </Button>
              )}
            </Each>
          </View>
          <If when={mode() === 'Letters'}>
            <EditValue id="project-letters" value={letters()} save={setLetters} />
          </If>
          <If when={mode() === 'Emoji'}>
            <EditValue id="project-emoji" value={emoji()} save={setEmoji} />
          </If>
          <If when={mode() === 'Icon'}>
            <View class="flex-row flex-wrap" style={{ gap: 7 }}>
              <Each of={marks}>
                {(name) => (
                  <Tool
                    testID={`mark-${name()}`}
                    name={name()}
                    label={name()}
                    side={30}
                    size={18}
                    onPress={() => s.submit(icon({ type: 'lucide', name: name() }))}
                  />
                )}
              </Each>
            </View>
          </If>
          <If when={mode() === 'Avatar'}>
            <View class="flex-row items-center" style={{ gap: 9 }}>
              <Action
                label={tr('Upload image…')}
                testID="upload-icon"
                onPress={() => s.app.run(upload())}
              />
              <Label ink="muted-foreground" size={12}>
                PNG · JPEG · WebP · GIF · 256 KB
              </Label>
            </View>
          </If>
        </View>
      </Section>
      <Group title="Sidebar">
        <Toggle
          id="project-hidden"
          title="Hide from sidebar"
          description="Hides this project from the sidebar, project pickers and the workspace switcher. Its terminals and agents keep running."
          first
          disabled={s.pending()}
          checked={!!repo().hiddenAt}
          onChange={(hidden) =>
            s.submit(s.write(() => s.client.call('repo.setHidden', { ...s.selector, hidden })))
          }
        />
      </Group>
    </>
  )
}
