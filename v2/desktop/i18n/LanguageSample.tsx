import { mount, signal, Text, View } from 'nsh'
import { Button } from 'nsh/base'
import { SUPPORTED_UI_LOCALES } from '../../../src/shared/i18n/ui-locale'
import { activeLanguage, followLanguage, tr } from './language'
import { urls } from './catalogs'

function LanguageSample() {
  const index = signal(0)
  const selected = () => SUPPORTED_UI_LOCALES[index()]
  const error = signal('')
  followLanguage(
    urls,
    selected,
    () => true,
    (e) => error.set(String(e))
  )
  return (
    <View>
      <Text>{error() || activeLanguage()}</Text>
      <Text>{tr('Downloading... {{percent}}%', { percent: 54 })}</Text>
      <Text>{tr('{{percent}}% context used', { percent: 60 })}</Text>
      <Text>{tr('{{path}}   ·   {{count}} bytes', { path: 'a$&.md', count: 12 })}</Text>
      <Text>{[1, 2, 5, 21].map((count) => tr('{{count}} days', { count })).join('/')}</Text>
      <Text>{tr('The tab changed. Try again.')}</Text>
      <Text>{[1, 2].map((count) => tr('{{count}} needs you', { count })).join('/')}</Text>
      <Text>{[tr('Plan'), tr('Build'), tr('Memory'), tr('Security')].join('/')}</Text>
      <Text>{[tr('orca.yaml only'), tr('node_modules')].join('/')}</Text>
      <Button testID="swap" onPress={() => index.set((index() + 1) % SUPPORTED_UI_LOCALES.length)}>
        <Text>Next</Text>
      </Button>
    </View>
  )
}
mount(LanguageSample)
