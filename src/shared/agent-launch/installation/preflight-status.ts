export type ProviderCliStatus = {
  installed: boolean
  fromWslCache?: boolean
}

export type PreflightStatus = {
  git: { installed: boolean }
  gh: ProviderCliStatus
  glab?: ProviderCliStatus
}
