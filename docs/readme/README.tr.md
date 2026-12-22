<img src="../../resources/logo.svg" alt="" width="76" />

# Yueban IDE · 月伴 IDE

Uzun süren projeler için yerel geliştirme ortamı. Tek bir yönetici işleri doğrudan aracılara atar ve her teslimi inceler. Farklı roller için birden fazla agy, Claude Code veya Codex örneği çalıştırabilirsiniz.

Git, GitHub CLI ve aracıları terminalde yapılandırın. Yueban IDE hesap gerektirmez ve sağlayıcı kotalarını sorgulamaz.

Oluşturma modunda iş akışını tanımlayıp `.orca/team.json` dosyasına kaydedin. Geliştirme sırasında yapılan değişiklikler mevcut iş incelendikten sonraki ilk atamada uygulanır.

[Node.js 24.16+ (24.x) · pnpm 12.18.0 · Bun 1.5.0 · Python 3 · C++](../development.md)

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

[Ana sayfa](../../README.md) · [Düzenleme kılavuzu](two-layer-orchestration.md) · [Lisans](../../LICENSE)

[Orca](https://github.com/stablyai/orca) © 2026 Lovecast Inc. · MIT
