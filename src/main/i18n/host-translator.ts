type HostTranslator = (
  key: string,
  fallback: string,
  values?: Record<string, string | number>
) => string

export let translateHost: HostTranslator = (_key, fallback, values) =>
  values
    ? fallback.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
        Object.hasOwn(values, name) ? String(values[name]) : match
      )
    : fallback

export function installHostTranslator(translate: HostTranslator): void {
  translateHost = translate
}
