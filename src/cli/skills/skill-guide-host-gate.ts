import type { HandlerContext } from '../dispatch/dispatch'

// Guides wrap feature-specific text in these blocks so agents only learn features the host has on.
export const GUIDE_HOST_CAPABILITIES = ['artifact-publishing', 'skill-publishing'] as const
export type GuideHostCapability = (typeof GUIDE_HOST_CAPABILITIES)[number]

const HOST_CAPABILITY_BLOCK =
  /<!-- host-capability: ([a-z-]+) -->\n+([\s\S]*?)\n+<!-- \/host-capability -->(\n*)/g

export function hasHostCapabilityBlocks(markdown: string): boolean {
  return markdown.includes('<!-- host-capability: ')
}

export function filterHostCapabilityBlocks(markdown: string, enabled: ReadonlySet<string>): string {
  return markdown.replace(HOST_CAPABILITY_BLOCK, (_block, name: string, body: string, tail) =>
    enabled.has(name) ? `${body}${tail}` : ''
  )
}

// Local guides must not advertise cloud publishing or request account settings.
export async function readEnabledHostCapabilities(
  _ctx: HandlerContext
): Promise<ReadonlySet<GuideHostCapability>> {
  return new Set()
}
