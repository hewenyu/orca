# Agent Note: Use one login environment for agent discovery and execution

Status: implemented

## Problem

A desktop launch may have a smaller PATH than an interactive terminal. A version manager may install every agent outside that PATH. Finding a script by absolute path alone also fails if its interpreter lives in the same missing directory. Chat settings control which additional variables a user wants to share.

## Decision

Probe the user's login shell from home with a fixed command. Bound the time and output, delimit the environment with NUL markers and ignore startup chatter. Use a shared in-memory snapshot for a burst of requests. Refresh in the background after ten seconds and retain the last good result if the profile fails. An isolated home with no explicit shell uses the launch environment.

Merge absolute login, launch and conventional installation directories for discovery, catalog probes and child commands. Keep shell values out of RPC, persistence and logs. Only the desktop can change shell sharing. As in the previous runtime, turning sharing off preserves the inherited process environment and adds locale, PATH, the agent socket and selected valid names from the login shell. Clear parent session markers before adding the new session identity. Partition model and skill listings by that selection.

For a new Codex chat, ask the app server for the skills enabled in that workspace without starting a thread. Share the result for one minute across chats that have the same workspace and shell policy. Once a chat starts, its own server supplies the list. A skills change notification invalidates that list. Only a server that lacks the method uses the Codex and agent skill directories. Forward a picked file only when both its name and path match a current entry and the message still mentions it.

## Alternatives considered

Changing the daemon's own environment would affect unrelated services. Starting a separate login shell in every workspace would repeatedly run startup files, admit workspace-local configuration and make discovery disagree with launch. Passing an entire login environment to the PTY host would expose variables outside the chat policy.

Scanning every agent directory for Codex would offer skills that the account disabled or another provider owns. Text alone cannot identify which of two files with the same name a person picked.

## Consequences

The initial probe can take up to five seconds. Its deadline also applies when a profile closes both output streams and keeps running. Subsequent launches can use a cached result while a refresh is in progress. Already running processes retain their original environment. A shell that cannot run the probe falls back to the existing process and installation paths.
