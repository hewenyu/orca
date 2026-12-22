<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

Ambiente local para projetos de longa duração. Um diretor delega tarefas aos agentes e revisa cada entrega. Você pode executar várias instâncias do agy, Claude Code e Codex com funções diferentes.

Configure o Git, a CLI do GitHub e os agentes no terminal. O Yueban IDE não exige uma conta nem consulta as cotas dos provedores.

Defina o fluxo no modo de criação e salve-o em `.orca/team.json`. No modo de desenvolvimento, as alterações entram em vigor na próxima atribuição após a revisão.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[Início](../../README.md) · [Guia de orquestração](two-layer-orchestration.md) · [Licença](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
