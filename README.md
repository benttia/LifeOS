# LifeOS

[![LifeOS CI](https://github.com/benttia/LifeOS/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/benttia/LifeOS/actions/workflows/ci.yml)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)](https://react.dev/)
[![Local First](https://img.shields.io/badge/data-local--first-64745F)](#本地数据与安全)

LifeOS 是面向个人长期使用的本地优先 macOS 工作台。它以项目和多级笔记承载主要内容，将目标、行动、时间、预算和实际支出连接为可持续维护的个人工作闭环。

当前为 `0.1.0` 的个人使用验证版本：核心功能可离线使用，不依赖账号、云服务或 AI；产品仍在持续的真实使用与稳定性验证中。

## 产品能力

### 围绕项目组织工作

- 用项目承载一个明确的长期事项，并在项目内组织多级文件夹与 Markdown 笔记；
- 从笔记中提炼目标或新建行动，保留来源关系；
- 为项目配置可编辑工作流，并由工作流阶段生成项目看板；
- 在同一项目中追踪目标进展、行动状态、计划时间、实际投入与预算执行；
- 支持归档与恢复项目，以及应用重启后的状态恢复。

### 在全局视图掌握日常节奏

| 模块 | 用途 |
|---|---|
| 今日工作台 | 汇总今日行动、收集箱、遗留任务、实时计时、习惯和日记入口 |
| 目标管理 | 跨项目查看目标、行动完成、执行状态和实际投入 |
| 时间管理 | 管理计划、开始、暂停、继续、完成、精确计时和估算补录 |
| 财务管理 | 管理账户、分类、收入、支出、转账、退款、信用卡账期和净资产 |
| 项目预算 | 为项目分配预算，并将实际支出回写到预算执行情况 |
| 习惯、日记与复盘 | 记录习惯、每日反思、周月复盘和项目复盘 |
| 全局搜索 | 搜索项目、文件夹、笔记、目标和行动，并跳转到对应上下文 |

### 已包含的个人工作区

| 工作区 | 当前闭环 |
|---|---|
| 个人创作室 | 内容、素材、平台版本、发布记录、手动数据和周复盘 |
| 上岸作战室 | 考试配置、训练、错题、模考和证据化复盘 |
| 变美训练营 | 体重、体态、训练、习惯、私密照片和周期复盘 |
| 成长档案馆 | 日记、知识卡片、月度复盘和项目复盘 |

## 获取与安装

### 普通使用者

发布物发布到 [GitHub Releases](https://github.com/benttia/LifeOS/releases) 后，可下载 `.dmg` 文件并完成以下操作：

1. 打开下载的 DMG；
2. 将 `LifeOS.app` 拖到“应用程序（Applications）”；
3. 从“应用程序”启动 LifeOS。

当前 DMG 是无 Developer ID 签名、未公证的本地安装包。首次启动时，macOS Gatekeeper 可能阻止打开；请在系统设置的“隐私与安全性”中确认允许。产品暂不提供自动更新，升级时请下载新版 DMG 并替换应用程序中的旧版本。

> 当前构建与持续集成以 Apple Silicon（`arm64`）macOS 为目标。GitHub Release 仅在维护者手动发布后才会出现；没有发布物时，请使用下方源码启动方式。

### 从源码启动

环境要求：macOS、Node.js 24、Corepack、pnpm `10.33.0`、Rust stable、Xcode Command Line Tools，以及 Tauri 2 的 macOS 系统依赖。

```bash
git clone https://github.com/benttia/LifeOS.git
cd LifeOS
git switch main

corepack enable
corepack prepare pnpm@10.33.0 --activate
pnpm install --frozen-lockfile
pnpm tauri dev
```

`pnpm tauri dev` 会启动正式的 Tauri 桌面窗口。Vault 选择、附件导入和本地文件能力应在该窗口中验收。

仅进行界面开发时可运行：

```bash
pnpm dev
```

浏览器预览使用隔离的浏览器 Repository，不会连接或模拟正式的 Obsidian Vault，因此不能用于正式数据验收。

## 本地数据与安全

LifeOS 的正式数据默认保存在本机 JSON 工作区；用户也可在桌面应用的“存储设置与恢复”中主动选择 Obsidian Vault，并完成零写预检和单向迁移。没有登录、云同步、后台遥测或 AI 服务是使用核心功能的前提。

- 前端不直接获得任意文件系统权限，敏感文件操作由 Rust 层完成；
- JSON 写入采用同目录临时文件、原子替换与轮换备份；
- Vault 写入有事务清单、日志、暂存和备份，外部修改冲突会拒绝陈旧覆盖；
- 附件以受管相对路径保存，并使用 SHA-256 和导入日志校验；
- 浏览器 `localStorage` 只服务于界面开发预览，不是正式数据源。

使用 Obsidian Vault 时，普通 Markdown 正文可继续在 Obsidian 中编辑；LifeOS 再次保存前会检测冲突。迁移期间请不要手动修改 Vault 的 `.lifeos/` 事务目录。

## 技术架构

```mermaid
flowchart LR
    UI["React 19 + TypeScript"] -->|"Tauri IPC"| CMD["Rust Commands"]
    CMD --> DOMAIN["领域模型与状态机"]
    DOMAIN --> REPO["Repository Router"]
    REPO --> JSON["本地 JSON 工作区"]
    REPO --> VAULT["Obsidian Vault Markdown"]
    REPO --> ATT["受管附件库"]
```

| 层级 | 技术 |
|---|---|
| 桌面容器 | Tauri 2 |
| 前端 | React 19、TypeScript、Vite |
| 本地核心 | Rust stable |
| 测试与检查 | Vitest、Cargo Test、Clippy |
| 包管理 | pnpm 10.33 |
| 持续集成 | GitHub Actions（macOS） |

当前没有引入 SQLite。正式事实源保持为 JSON 过渡工作区或 Obsidian Vault Markdown；后续如需复杂索引，应保证索引可由事实源重建。

## 开发、检查与打包

| 命令 | 用途 |
|---|---|
| `pnpm test` | 运行前端 Vitest 测试 |
| `pnpm build` | 执行 TypeScript 检查并构建前端 |
| `pnpm check` | 运行格式检查、构建、前端测试、Clippy 和 Rust 测试 |
| `pnpm verify:offline` | 检查正式代码没有越过本地离线边界 |
| `pnpm verify:resilience` | 运行恢复、回滚、原子写入与备份失败专项测试 |
| `pnpm stability:gate` | 运行完整稳定性门禁 |
| `pnpm tauri build` | 构建 Tauri 应用 |
| `pnpm package:macos:unsigned-dmg` | 生成无签名 macOS DMG 与 SHA-256 文件 |

建议在提交前执行：

```bash
pnpm stability:gate
```

无签名 DMG 会输出到 `dist/macos/`。维护者可通过 GitHub Actions 的 `Publish unsigned macOS DMG` 工作流，选择已有 Git 标签并手动发布到 GitHub Releases。

## 分支协作

| 分支 | 用途 |
|---|---|
| `main` | 通用能力、稳定性修复和可复用架构 |
| `personalized/lee` | 当前用户的页面、规则和工作流定制 |

在个性化分支验证且确定可复用的能力，应以独立、可审查的改动回流到 `main`。不要提交真实个人数据、Vault 内容、附件、凭据或构建产物。

## 当前限制

- 当前主要面向 macOS，尚未建立 Windows 交付链路；
- 发布物没有 Developer ID 签名与 Apple 公证，首次启动可能需要手动允许；
- 暂无自动更新、云同步、多用户协作和移动端；
- 暂无 AI 分析、自动导入、自动判题或自动发布；
- 跨设备 Vault 重新连接、时间与财务的周月深度统计仍在持续验证；
- 真实磁盘写满场景未作演练，当前以原子写入和备份失败测试覆盖相邻风险。

## 参与与反馈

提交改动前，请确保业务功能同时具备界面、领域规则、持久化和重启恢复；涉及数据结构、统计口径或迁移行为时，应同步更新契约与验收记录。欢迎通过 [GitHub Issues](https://github.com/benttia/LifeOS/issues) 记录问题或需求，并通过 Pull Request 提交可审查的改动。

## 许可证

仓库尚未添加开源许可证。在许可证明确前，源代码默认不授予复制、修改或再分发权利。
