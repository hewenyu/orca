import { expect, type App } from 'nsh/test'

export async function answerTrees(app: App, shot: (name: string) => Promise<unknown>) {
  const first = 'id:request >> nth=0 >> id:'
  let answered = 0
  for (let i = 0; i < 4 && app.shows('id:request'); i++) {
    const before = app.count('id:request')
    await app.waitUntil(() => app.enabled(`${first}choice-0-0`), { timeout: 15000 })
    for (let j = 0; app.shows(`${first}choice-${j}-0`); j++) {
      await app.press(`${first}choice-${j}-0`)
      await app.press(`${first}choice-${j}-${answered % 2 ? 2 : 1}`)
      answered++
    }
    await shot('picked')
    await app.press(`${first}submit-answers`)
    await app.waitUntil(() => app.count('id:request') < before || app.shows('id:phone-error'), {
      timeout: 26000
    })
    expect(app.shows('id:phone-error')).toBe(false)
    await app.wait(650)
  }
  expect(app.shows('id:request')).toBe(false)
  expect(answered >= 2).toBe(true)
}
