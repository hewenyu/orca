<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

Локальная среда для долгосрочных проектов. Руководитель поручает задачи исполнителям напрямую и проверяет каждый результат. Можно запустить несколько экземпляров agy, Claude Code или Codex для разных ролей.

Настройте Git, GitHub CLI и агентов в терминале. Yueban IDE не требует учётной записи и не запрашивает остаток квоты у поставщиков.

Задайте порядок работы в режиме создания и сохраните его в `.orca/team.json`. В режиме разработки изменения вступят в силу при выдаче следующего задания после проверки текущего результата.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[Главная](../../README.md) · [Руководство по работе с агентами](two-layer-orchestration.md) · [Лицензия](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
