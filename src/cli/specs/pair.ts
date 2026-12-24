import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'

export const PAIR_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['pair'],
    summary: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? 'Pair a phone or another Orca with the Orca already running here, without restarting it'
      : 'Pair a phone over LAN or Tailscale with the Sunshine desktop already running here',
    usage: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? 'orca pair [--mobile [--relay]] [--address <host>] [--grant-desktop-control] [--rotate] [--json]'
      : 'orca pair --mobile [--address <host>] [--rotate] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'mobile',
      'relay',
      'address',
      'grant-desktop-control',
      'rotate'
    ],
    notes: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? [
          'Asks the Orca running for this profile (desktop app, `orca serve`, or its service) for a pairing offer. Nothing restarts and existing clients stay connected.',
          'Without --mobile it prints an access link for another Orca (Settings → Remote Orca Servers → Add Server). --mobile prints a QR code and link for Orca Mobile.',
          '--address is the host or IP the client should dial, such as a Tailscale address. Without it Orca picks this machine’s default LAN address.',
          'The first network pairing makes a loopback-only Orca listen on every interface, as pairing from the desktop app does. An Orca started on a fixed address (`orca serve --bind`, or an SSH-managed server) keeps it; on loopback, phones pair only through --relay or an --address that forwards to it.',
          'Mobile pairing is LAN-only (same network or tailnet) unless --relay is given; Relay needs this host’s Orca signed in (`orca auth login`).',
          'An unused offer is reused until --rotate replaces it. After Orca restarts it can’t be printed again, so a new one is made and the earlier link keeps working until --rotate. Clients that already paired keep their access.',
          'Use `orca pair devices` to find the device ID and `orca pair revoke <id>` to remove access.',
          "--grant-desktop-control lets Orca drive this machine's desktop (orca computer) for the paired Orca. Off, Orca won't do it for the client; anything with a terminal here can. It applies only to an access link, not to a phone.",
          'Paired clients and phones can’t create offers through Orca, but anything with a terminal here can. Revoking a paired client also revokes links made from terminals it opened.'
        ]
      : [
          'Asks the local Sunshine desktop running for this profile for a LAN or Tailscale phone pairing offer. Nothing restarts and existing paired phones stay connected.',
          '--address is the host or IP the phone should dial, such as a Tailscale address. Without it Sunshine picks this machine’s default LAN address.',
          'An unused offer is reused until --rotate replaces it. Clients that already paired keep their access.',
          'Use `orca pair devices` to find the device ID and `orca pair revoke <id>` to remove access.'
        ],
    examples: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? [
          'orca pair --mobile',
          'orca pair --mobile --address 100.64.1.20',
          'orca pair --address 100.64.1.20',
          'orca pair --mobile --rotate --json'
        ]
      : [
          'orca pair --mobile',
          'orca pair --mobile --address 100.64.1.20',
          'orca pair --mobile --rotate --json'
        ]
  },
  {
    path: ['pair', 'mobile'],
    summary: 'Open Settings → Mobile in Sunshine desktop to show a phone pairing QR code on screen',
    usage: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? 'orca pair mobile [target-host] [--json]'
      : 'orca pair mobile [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'target-host'],
    positionalArgs: ['target-host'],
    notes: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? [
          'Asks the running Orca desktop app to open Settings → Mobile with the chosen host selected and show the QR code on screen.',
          'Pass a saved remote server name or ID as [target-host], or omit it to pair this computer.',
          'Never prints or returns pairing codes, tokens, or QR payloads.'
        ]
      : [
          'Asks the running Sunshine desktop app to open Settings → Mobile and show the local phone pairing QR code on screen.',
          'Never prints or returns pairing codes, tokens, or QR payloads.'
        ],
    examples: PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch
      ? ['orca pair mobile', 'orca pair mobile my-server']
      : ['orca pair mobile']
  },
  {
    path: ['pair', 'devices'],
    summary: 'List paired mobile devices on this Sunshine desktop',
    usage: 'orca pair devices [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: ['Run as the user running Sunshine locally. A paired connection cannot manage access.']
  },
  {
    path: ['pair', 'revoke'],
    summary: 'Revoke access for a paired device by ID',
    usage: 'orca pair revoke <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'device-id'],
    positionalArgs: ['device-id'],
    destructive: true,
    notes: [
      'Run as the user running Sunshine locally. Use an ID from `orca pair devices`.',
      'Revocation immediately disconnects the device and revokes any links it created.'
    ]
  }
]
