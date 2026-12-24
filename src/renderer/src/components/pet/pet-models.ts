import claudeUrl from '../../../../../resources/claude.webp?url'
import { translate } from '@/i18n/i18n'
import { DEFAULT_PET_ID, isBundledPetId, type BundledPetId } from './pet-model-ids'

export { DEFAULT_PET_ID, isBundledPetId, type BundledPetId }

export type BundledPet = {
  id: BundledPetId
  label: string
  url: string
}

export const BUNDLED_PETS: readonly BundledPet[] = [
  {
    id: DEFAULT_PET_ID,
    get label() {
      return translate('auto.components.pet.pet.models.2528586aa7', 'Claudino')
    },
    url: claudeUrl
  }
] as const

export const BUNDLED_PET: BundledPet = BUNDLED_PETS[0]

export function findBundledPet(id: string | undefined): BundledPet | undefined {
  return BUNDLED_PETS.find((s) => s.id === id)
}
