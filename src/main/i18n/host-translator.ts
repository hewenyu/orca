type HostTranslator = (key: string, fallback: string) => string

export let translateHost: HostTranslator = (_key, fallback) => fallback

export function installHostTranslator(translate: HostTranslator): void {
  translateHost = translate
}
