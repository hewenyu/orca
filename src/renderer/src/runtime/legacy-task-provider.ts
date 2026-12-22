// Historical links can outlive the provider that created them. Never start a connection to resolve one.
export function legacyTaskProvider<K extends 'jira' | 'linear'>(
  name: K
): NonNullable<Window['api'][K]> {
  const provider = window.api[name]
  if (!provider) {
    throw new Error('This task provider is unavailable in Yueban IDE')
  }
  return provider
}
