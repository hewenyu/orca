<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

장기 프로젝트를 위한 로컬 개발 환경입니다. 한 명의 디렉터가 각 작업을 에이전트에게 직접 배정하고 결과를 검토합니다. agy, Claude Code, Codex를 여러 인스턴스로 실행해 서로 다른 역할을 맡길 수 있습니다.

Git, GitHub CLI, 각 에이전트는 터미널에서 설정하세요. Yueban IDE는 계정이 필요 없으며 제공업체의 남은 사용량을 조회하지 않습니다.

생성 모드에서 워크플로를 정하고 `.orca/team.json`에 저장하세요. 개발 중에 변경하면 현재 작업을 검토한 뒤 다음 배정부터 적용됩니다.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[홈](../../README.md) · [오케스트레이션 안내](two-layer-orchestration.md) · [라이선스](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
