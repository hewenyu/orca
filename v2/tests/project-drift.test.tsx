import { test } from 'nsh/test'
import { openProject } from './hub'
test('setup changed after review is skipped by the host', async () => {
  const { app, wait, press, shot, has, key, enter } = await openProject(false)
  await key('Control+Shift+n')
  await enter('workspace-name', 'changed')
  await press('confirm')
  await wait('setup-run')
  await has('printf reviewed > .example-setup')
  await shot('project-reviewed')
  await app.wait(1250)
  await press('setup-run')
  await wait('workspace-changed')
  await wait('terminal')
  await shot('project-drift')
  await app.wait(650)
}, 90000)
