// oxlint-disable-next-line unicorn/prefer-node-protocol -- NSH exposes this native module under its bare name.
import { homedir } from 'os'

export function requireTestHome() {
  if (!/\/sunshine-live-[\w-]+$/.test(homedir())) {
    throw new Error('Run the integration script with a temporary Sunshine home.')
  }
}
