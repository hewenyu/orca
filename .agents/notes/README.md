# Agent Notes

An Agent Note records one decision affecting Orca Personal: why it was made and what was given up. `docs/` (excluding `docs/archive/`) states how the system works now; notes state why it works that way.

## When to Write One

Write or update a note in the same change only for lasting rationale that code, tests, and `docs/` do not explain:

| Write a note                                                     | Skip the note                                        |
| ---------------------------------------------------------------- | ---------------------------------------------------- |
| A new capability, module, dependency, or public interface        | Typo, formatting, or rename with no behavior change  |
| A data format, `.orca/` schema, protocol, or persistence change  | A local bug fix whose cause is obvious from the diff |
| Choosing between real alternatives, or rejecting a tempting one  | Local UI tweaks, copy edits, or dependency bumps     |
| A process or tooling rule (new gate, workflow, packaging policy) | Following an existing note's decision                |

Updating the note that owns a decision satisfies the rule; do not create duplicates. Keep multi-PR work under one `proposed/` note until its stated scope ships, update `docs/` per merged slice, and move the note to `implemented/` on the final slice.

## Layout

`{lifecycle}/{class}/yyyy-mm-dd-topic.md`. The date is when the topic was first proposed. The path is the index: never create `INDEX.md`, so parallel branches do not conflict. Search live lifecycles before designing:

```sh
grep -rli "<term>" .agents/notes/implemented .agents/notes/rejected .agents/notes/proposed | xargs head -n 3
```

Titles name the chosen option and the one it beat so searches find both.

- `proposed/` — reviewed before building; may use future tense.
- `implemented/` — shipped; present tense; kept current when paths or defaults move.
- `rejected/` — declined; kept only while it prevents a tempting mistake.
- `archived/` — frozen history; never edited; not current authority.

| Class            | Covers                                                       |
| ---------------- | ------------------------------------------------------------ |
| `feature`        | A new user- or model-facing capability                       |
| `bug-fix`        | A defect or gap exposed by an incident                       |
| `simplification` | Removing upstream features without adding capability         |
| `architecture`   | Structure of shipped source, topology, or packaging identity |
| `process`        | Tooling, governance gates, branch workflow, audit loop       |
| `testing`        | Test infrastructure and strategy                             |

## Format

Line 1 `# Agent Note: <title>`, line 2 blank, line 3 `Status: proposed | implemented | rejected — <reason>`. Body opens with `## Problem`. Headings and the Status line stay in English so `verify-agent-notes.mjs` parses them; section bodies may use Chinese or English. Every note requires `## Alternatives considered`.

- `proposed`: Problem, Proposal, Alternatives considered, Acceptance criteria, Risks
- `implemented`: Problem, Decision, Alternatives considered, Consequences
- `rejected`: frozen proposal with verdict on the Status line

## Transitions

- `proposed` -> `implemented`: move the file, set `Status: implemented`, rewrite `## Proposal` as present-tense `## Decision`, fold Acceptance criteria and Risks into `## Consequences`.
- `proposed` -> `rejected`: move the file, add the reason to the Status line, freeze.
- Reversing a decision: write a new note and cross-link both; never rewrite a note into a different decision.

`node scripts/governance/verify-agent-notes.mjs` enforces layout and format.
