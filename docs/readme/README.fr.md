<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

Environnement local pour les projets de longue durée. Un directeur confie les tâches aux agents et vérifie chaque livraison. Plusieurs instances de agy, Claude Code ou Codex peuvent avoir des rôles différents.

Configurez Git, GitHub CLI et vos agents dans le terminal. Yueban IDE ne nécessite aucun compte et ne consulte pas les quotas des fournisseurs.

Créez le processus en mode Création et enregistrez-le dans `.orca/team.json`. En mode Développement, les modifications prennent effet à la prochaine attribution après validation.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[Accueil](../../README.md) · [Guide d’orchestration](two-layer-orchestration.md) · [Licence](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
