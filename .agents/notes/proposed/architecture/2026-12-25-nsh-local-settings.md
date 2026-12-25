# Agent Note: Device settings and a separate mobile listener versus rebinding the desktop

Status: proposed

## Problem

The [desktop runtime](2026-12-24-nsh-desktop-runtime.md) serves the local owner over loopback. A phone needs an address it can reach, while local font imports need host-specific discovery. Both actions belong in Settings without requiring a daemon restart or blanket filesystem access.

## Proposal

Keep the v2 desktop connection on loopback while the local owner opts into mobile access for one selected address. Use a separate WebSocket listener with the existing public-source guard and encrypted mobile protocol. Serialize changes with mobile offer creation. On shutdown, close the listener and discard its unused offer. Preserve explicit server binds.

Keep app and editor theme choices and imported terminal typography on the device. Each app mode can follow the active terminal palette. Derive readable text on the resulting panels, and use the editor’s own background to choose code colors. Read only supported font values through a local desktop RPC using the existing configuration discovery and parsers. Show a preview before applying them. Resolve team model choices through the host catalog and share the CLI effort rules with the Electron editor.

## Alternatives considered

Rebinding the desktop listener interrupts the owner connection and its terminal subscriptions. Starting on every interface would expose a listener before the user chose a network. A second server would need its own pairing and workspace state.

Granting the native UI direct read access to terminal configuration trees would widen its filesystem permissions and duplicate platform-specific discovery and include handling.

## Acceptance criteria

Start with a temporary profile. List usable addresses before enabling access. Verify that both QR sizes encode the same endpoint, that an encrypted phone can reconnect and that the owner keeps its desktop session. Revoke the phone and disable access. Check that the phone cannot manage the listener or read local terminal settings. Test the preview with Ghostty fallback fonts and an included Kitty configuration. Switch between a light system appearance, a dark terminal and a light editor, then restore the built-in colors.

## Risks

Only the local owner can enable the listener. It accepts mobile credentials on the selected network while the daemon stays running, even if the settings window closes. An address change or a port conflict can require pairing again. Users should enable access only on networks they trust. Never include a pairing link or a scannable code in shared evidence.
