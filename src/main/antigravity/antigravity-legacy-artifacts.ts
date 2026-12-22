// Recognize leftovers inside a retired app-owned session directory without opening credentials.
const TEMP = /^antigravity-oauth-token(?:-unified(?:-session)?)?\..+\.tmp$/
const ARTIFACT = /^antigravity-oauth-token(?:-unified(?:-session)?)?$/

/** Staging temps a crash left behind; never a login file itself. */
export const isAgyLoginTempFileName = (name: string): boolean => TEMP.test(name)

/** Every file a copied agy login leaves in an app-data folder, staging temps included. */
export const isAgyLoginArtifactFileName = (name: string): boolean =>
  ARTIFACT.test(name) || TEMP.test(name)
