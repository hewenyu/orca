<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

Локальне середовище для довгострокових проєктів. Керівник безпосередньо розподіляє завдання між агентами та перевіряє кожен результат. Для різних ролей можна запустити кілька екземплярів agy, Claude Code або Codex.

Налаштуйте Git, GitHub CLI та агентів у терміналі. Yueban IDE не вимагає облікового запису й не перевіряє залишок квоти постачальників.

Створіть робочий процес у режимі створення та збережіть його у `.orca/team.json`. У режимі розробки зміни застосовуються до наступного завдання після перевірки поточного результату.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[Головна](../../README.md) · [Посібник з організації роботи](two-layer-orchestration.md) · [Ліцензія](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
