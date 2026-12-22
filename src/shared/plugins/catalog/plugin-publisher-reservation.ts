// Why import-free: the community directory's indexer can vendor this file verbatim, so
// validate:plugin, install and the indexer reserve exactly the same names.

/** Protect the upstream directory's reserved publishers and this fork's display name. */
export const RESERVED_PLUGIN_PUBLISHERS: readonly string[] = [
  'stablyai',
  'hewenyu',
  'official',
  'anthropic',
  'openai',
  'github'
]
export const RESERVED_PLUGIN_PUBLISHER_PREFIX = 'orca'

export function isReservedPluginPublisher(publisher: string): boolean {
  const name = publisher.toLowerCase()
  return (
    name.startsWith(RESERVED_PLUGIN_PUBLISHER_PREFIX) ||
    name.startsWith('yueban') ||
    RESERVED_PLUGIN_PUBLISHERS.includes(name)
  )
}
