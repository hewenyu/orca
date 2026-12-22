<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

Entorno local para proyectos de larga duración. Un director asigna cada tarea a un agente y revisa lo que entrega. Puedes abrir varias instancias de agy, Claude Code y Codex con funciones distintas.

Configura Git, GitHub CLI y los agentes en la terminal. Yueban IDE no requiere una cuenta ni consulta las cuotas de los proveedores.

Crea el flujo de trabajo en el modo de creación y guárdalo en `.orca/team.json`. El modo de desarrollo aplica los cambios al asignar la siguiente tarea después de la revisión.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[Inicio](../../README.md) · [Guía de orquestación](two-layer-orchestration.md) · [Licencia](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
