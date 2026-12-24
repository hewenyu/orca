export type BotShareClientSource = unknown
export type BotShareDownloadPolicy = unknown

export type BotShareLoaderDeps = {
  listAutomations: () => unknown[]
  listRepos: () => unknown[]
}

export class LazyBotShareServices {
  constructor(_deps: BotShareLoaderDeps) {}

  picks(): Promise<{ forget: (botId: string) => Promise<void> }> {
    return Promise.resolve({ forget: async () => undefined })
  }

  setClient(_client: BotShareClientSource, _download: BotShareDownloadPolicy): void {}

  service(): Promise<never> {
    return Promise.reject(new Error('Bot sharing is disabled in Sunshine.'))
  }
}
