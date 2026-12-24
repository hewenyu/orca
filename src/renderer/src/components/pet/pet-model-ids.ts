export const DEFAULT_PET_ID = 'claude-the-mage'

export type BundledPetId = typeof DEFAULT_PET_ID

const BUNDLED_PET_IDS: ReadonlySet<string> = new Set([DEFAULT_PET_ID])

export function isBundledPetId(id: string | undefined): boolean {
  return id !== undefined && BUNDLED_PET_IDS.has(id)
}
