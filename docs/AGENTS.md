# AGENTS.md — Documentation standard

This file defines where each kind of fact lives and how documentation is written. It applies to `docs/personal/`, root `AGENTS.md`, and subtree `AGENTS.md` files; [Agent Notes](../.agents/notes/README.md) follow their own format.

## One home per fact

| Tier | Job | Does not belong there |
|---|---|---|
| Root `AGENTS.md` | Standing orders needed in every session, one to three lines each, linking their home | Stories, examples, procedures, anything restated from a linked home |
| Subtree `AGENTS.md` | Orders specific to that subtree | Repo-wide rules the root already carries |
| `docs/personal/architecture.md` | Current boundaries, two-layer topology, modes, harnesses, and seams of Orca Personal | Type definitions, per-module detail, decision rationale |
| `docs/personal/packaging-and-sync.md` | Current `Orca Personal` packaging identity and `upstream/main` → `main` → `personal` sync contract | Decision rationale or history |
| `.agents/notes/` | Decision rationale and rejected alternatives | Current-state reference |
| `scripts/governance/` | Mechanically checked word budgets, note format, links, and doc ownership | Unchecked prose rules |

Placement: rationale → `.agents/notes/`; current contracts & maps → `docs/personal/`; standing orders → root `AGENTS.md` with a link. Keep Orca Personal docs under `docs/personal/` so upstream `docs/` merges stay conflict-free.

## Writing rules

- **Document current state.** Keep "previously", "we decided", and change history in `.agents/notes/`, not in `docs/personal/`.
- **Link instead of restating.** Search before adding a rule; if it already has a home, link it.
- **No status annotations** ("WIP", "TODO", "done") in reference docs; status rots.
- **Name the exact thing.** Prefer file paths, symbols, commands, and fields over metaphors.

## Word budgets

`scripts/governance/doc-budgets.manifest.json` sets ceilings checked by `node scripts/governance/verify-doc-budgets.mjs`. When a doc exceeds budget: relocate content to its owning tier first, condense second, and raise ceilings only with justification in a PR.
