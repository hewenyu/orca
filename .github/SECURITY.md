# Security Policy

## Reporting a Vulnerability

Do not report exploitable vulnerabilities through public GitHub issues, pull requests, or discussions.

Report vulnerabilities privately through GitHub:
[**Security -> Report a vulnerability**](https://github.com/hewenyu/orca/security/advisories/new).

Reserve private reports for exploitable trust-boundary vulnerabilities where public filing puts users at risk before a fix lands. For hardening suggestions or non-security bugs, open a normal issue or pull request against `personal`.

### Required Information

Include:

- The affected component (desktop app, CLI, runtime RPC, daemon launcher, or agent hooks)
- The exact `personal` commit hash or Orca Personal release version and operating system
- A self-contained end-to-end reproducer verified on current `personal`
- The trust boundary crossed: attacker starting access and capability gained

## Threat Model and Scope

Orca Personal (`hewenyu/orca`) is a single-user, local-first desktop IDE that runs local terminals, Git, and three local agent harnesses (`antigravity`, `claude`, `codex`) with the local OS user's permissions. The local runtime socket token is the process trust boundary.

### In Scope

Real trust-boundary crossings on a properly configured local installation:

- **Credential boundary leaks:** Local runtime tokens or agent-hook secrets exposed to an unauthorized process or external origin.
- **IPC / RPC / deep-link boundary bypasses:** Untrusted content or an `orca-personal://` deep link gaining capabilities outside its grant.
- **Injection from untrusted repository input:** Command, argument, or path injection triggered by repository content, branch names, file names, or deep links outside user-initiated Git or build execution.
- **Unauthenticated access:** Reaching a local Orca Personal runtime endpoint without valid authorization.

### Out of Scope

- **Same-user local execution:** Code running as the same OS user can already read owner files, invoke `orca-personal`, or strip env vars with the local runtime token. Two-layer topology enforcement is a cooperative coordination invariant, not a cryptographic sandbox against a hostile local process; see [`docs/architecture.md`](../docs/architecture.md#two-layer-topology-threat-model-and-guarantees).
- **Disabled upstream features:** Remote SSH hosts, mobile pairing, Embedded Browser, AI provider account management, and MCP server management are disabled in Orca Personal.
- **Third-party software:** Vulnerabilities in `agy`, `Claude Code`, `Codex`, Git, or upstream dependencies unless Orca Personal worsens their impact.

## Supported Versions and Disclosure

- **Supported branch:** Fixes land on `personal`.
- **Bug bounties and CVEs:** This personal fork does not run a bug bounty program or assign CVEs.
- **Disclosure:** Confirmed fixes land directly on `personal` and ship in subsequent fork builds.
