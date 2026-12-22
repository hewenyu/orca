<img src="resources/logo.svg" alt="" width="76" />

# 月伴 IDE · Yueban IDE

面向长周期项目的本地开发环境。你在一个工作区里与一位独裁者沟通，它直接给一线 Agent 派单、验收每次交付。项目流程跟着 Git 走，角色的本机启动配置留在电脑上。

[双层编排指南](docs/readme/two-layer-orchestration.md) · [构建环境](docs/development.md) · [English](#english) · [许可协议](LICENSE)

## 从一个任务开始

1. 在普通终端配置 Git。需要 GitHub 功能时，安装 `gh`，通过 `gh auth status` 检查本机状态。
2. 配置你实际要用的命令行工具。可选 **agy、Claude Code、Codex**，只装一种也能同时创建多个角色。
3. 打开本机仓库，在工作区标签栏进入「编排」。在「创造模式」选一个槽位作为独裁者，给其他槽位写上偏好，告诉独裁者你的目标。
4. 确认流程并保存 `.orca/team.json`。进入「开发模式」交给独裁者执行。工作中可以切回创造模式修改流程，当前一棒交回并验收后，下一棒使用新配置。

例如，可以创建「独裁者 agy」和「审美者 agy」，即便使用同一模型，两个角色也有各自的进程、上下文和运行状态。只有独裁者的决定可以触发编排派单。一线槽位不能通过编排接口互聊或派生下级，Harness 在单次任务中仍可使用原生子 Agent。

[查看运行中修改流程的界面示例](docs/readme/two-layer-orchestration.md#创造开发与中途调整)

## 运行开发版

需要 Node.js 24.16 或更高的 24.x 版本、pnpm 12.18.0、Bun 1.5.0、Python 3 和本机 C++ 工具链。桌面构建还会使用 `mobile/` 里的共享代码和依赖。

```bash
git clone --branch feat/two-layer-orchestration https://github.com/hewenyu/orca.git yueban-ide
cd yueban-ide
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm dev
```

## 本机边界

- **无需月伴账号。** 本版不提供第三方账号管理、供应商额度查询、自动换号、MCP 管理、跨机配对或内置浏览器。普通网页链接交给系统浏览器。
- **本机工具由你管理。** 登录、模型、权限和原生子 Agent 由各 Harness 配置。月伴 IDE 不替你切换模型，也不接入额外的写权限拦截或质量门禁。团队规范和验证交给项目与 Skill。
- **工作目录决定文件隔离。** 同一检出目录下的角色可看到彼此的文件改动。要隔离改动，请为任务创建独立 Git Worktree。运行的 CLI 和插件拥有其启动环境所允许的访问权限。
- **数据各有位置。** 安装版使用应用数据目录下的 `yueban-ide`，普通开发版使用 `yueban-dev`。可执行文件路径、参数和会话保存在本地。不要把密钥写进仓库流程或偏好备注。

## English

Yueban IDE is a local desktop workspace for long-running projects. One director assigns work directly to independent agy, Claude Code or Codex slots and reviews each delivery. Slots can share a CLI and model. Each turn runs in a separate process. The orchestration layer disallows worker-to-worker messaging and nested dispatch. Native subagents remain available inside each harness.

Use the commands above to build this branch. Configure Git, GitHub CLI and the harnesses you use in your own terminal. Open a local repository, choose **Orchestration** in the tab bar and define your slots and workflow in Create mode. Dev mode follows `.orca/team.json`. Edits take effect at the next dispatch after the current handoff and review.

The application needs no account and does not poll provider quotas. Your CLI tools and plugins may contact their own services. Review the [project guide](docs/readme/two-layer-orchestration.md) before sharing workflow files.

## 来源与许可

月伴 IDE 是基于 [Orca](https://github.com/stablyai/orca) 的个人二开版。上游作品版权归 Lovecast Inc. 所有。使用和再分发请保留 [MIT 许可与版权声明](LICENSE)。
