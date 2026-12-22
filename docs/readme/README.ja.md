<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

長期プロジェクト向けのローカル開発環境です。1 人のディレクターが各エージェントに直接作業を依頼し、成果を確認します。agy、Claude Code、Codex をそれぞれ複数の役割で実行できます。

Git、GitHub CLI、各エージェントは端末で設定してください。Yueban IDE のアカウントは不要です。プロバイダーの利用上限も問い合わせません。

作成モードで手順を決め、`.orca/team.json` に保存します。開発中に手順を更新すると、進行中の作業の確認が済んでから次の依頼に反映されます。

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[ホーム](../../README.md) · [編成ガイド](two-layer-orchestration.md) · [ライセンス](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
