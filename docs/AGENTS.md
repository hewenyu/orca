# AGENTS.md — Documentation Standard

Defines where facts live for `README.md`, `docs/`, and `AGENTS.md`; [Agent Notes](../.agents/notes/README.md) follow their own format.

## One Home per Fact

| Tier                         | Owns                                                                | Excludes                        |
| ---------------------------- | ------------------------------------------------------------------- | ------------------------------- |
| Root `AGENTS.md`             | Session standing orders (1–3 lines each) linking their home         | Examples, procedures, restating |
| Subtree `AGENTS.md`          | Subtree-specific orders                                             | Repo-wide rules                 |
| `docs/architecture.md`       | Boundaries, two-layer topology, modes, harnesses, disabled features | Types, module detail, rationale |
| `docs/packaging-and-sync.md` | `Sunshine` brand identity, CLI launcher, upstream cherry-picks      | Rationale or history            |
| `docs/development.md`        | Setup, dev profiles, builds, troubleshooting                        | Architecture or rationale       |
| `docs/archive/upstream/`     | Frozen `stablyai/orca` docs for `git cherry-pick` reference         | Active contracts or new docs    |
| `.agents/notes/`             | Decision rationale and rejected alternatives                        | Current-state reference         |
| `scripts/governance/`        | Budgets, note format, links, ownership, brand-isolation gates       | Unchecked prose rules           |

## Writing Rules

- **Current state only.** Keep "previously", "we decided", and history in `.agents/notes/`.
- **One Diátaxis mode per doc.** Keep reference, how-to, and rationale separate and linked.
- **Link; never hand-copy.** Link source-owned inventories instead of repeating them.
- **No status tags or transcripts.** Drop "WIP"/"TODO" and derivation paths; keep the contract.
- **Exact names, idiomatic prose.** Use paths, symbols, and commands over empty metaphors; translate domain terms idiomatically and keep code symbols literal.

## Project Terminology

| Term / Symbol    | Context     | Preferred zh / en        | Avoid  |
| ---------------- | ----------- | ------------------------ | ------ |
| `fixture`        | Tests / UI  | 测试样本 / 预设场景      | 夹具   |
| `harness`        | Agent CLI   | 代理运行时 / `harness`   | 线束   |
| `Agent Slot`     | Config / UI | `Agent Slot` / 槽位      | —      |
| `Layer 2 worker` | Topology    | 二层 worker / 一线执行者 | 子代理 |
| `baton / wave`   | Dev Mode    | 交接棒 / 批次            | —      |

## Word Budgets

`scripts/governance/doc-budgets.manifest.json` sets ceilings checked by `verify-doc-budgets.mjs`. Keep ~5% headroom; relocate first, condense second, and raise ceilings only with PR justification.
