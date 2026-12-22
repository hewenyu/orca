# AGENTS.md — Documentation Standard

This file defines where each kind of fact lives and how documentation is written. It applies to `README.md`, `docs/`, root `AGENTS.md`, and subtree `AGENTS.md` files; [Agent Notes](../.agents/notes/README.md) follow their own format.

## One Home per Fact

| Tier                         | Job                                                                                            | Does not belong there                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Root `AGENTS.md`             | Standing orders needed in every session, one to three lines each, linking their home           | Stories, examples, procedures, anything restated from a linked home |
| Subtree `AGENTS.md`          | Orders specific to that subtree                                                                | Repo-wide rules the root already carries                            |
| `docs/architecture.md`       | Current boundaries, two-layer topology, modes, harnesses, and seams of Orca Personal           | Type definitions, per-module detail, decision rationale             |
| `docs/packaging-and-sync.md` | Current `Orca Personal` packaging identity, CLI launcher contract, and selective upstream sync | Decision rationale or history                                       |
| `docs/development.md`        | Local setup, dev profiles, builds, and troubleshooting procedures                              | Architecture reference or design rationale                          |
| `docs/archive/upstream/`     | Frozen upstream `stablyai/orca` docs kept for `git cherry-pick` reference                      | Active Orca Personal contracts or new docs                          |
| `.agents/notes/`             | Decision rationale and rejected alternatives                                                   | Current-state reference                                             |
| `scripts/governance/`        | Mechanically checked word budgets, note format, links, doc ownership, and brand isolation      | Unchecked prose rules                                               |

Placement: rationale goes in `.agents/notes/`; current contracts and procedures go in `docs/`; standing orders go in root `AGENTS.md` with a link.

## Writing Rules

- **Document current state.** Keep "previously", "we decided", and change history in `.agents/notes/`, not in `docs/`.
- **One Diátaxis mode per doc.** Keep reference (`docs/architecture.md`), how-to (`docs/development.md`), and rationale (`.agents/notes/`) separate and linked.
- **Link instead of restating.** Search before adding a rule; if it already has a home, link it.
- **No status annotations** ("WIP", "TODO", "done") in reference docs; status rots.
- **Name the exact thing.** Prefer file paths, symbols, commands, and fields over metaphors.

## Word Budgets

`scripts/governance/doc-budgets.manifest.json` sets ceilings checked by `node scripts/governance/verify-doc-budgets.mjs`. When a doc exceeds budget, relocate content to its owning tier first, condense second, and raise ceilings only with justification in a PR.
