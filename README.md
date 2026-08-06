# LifeOS

[![LifeOS CI](https://github.com/benttia/LifeOS/actions/workflows/ci.yml/badge.svg?branch=formal-product-mvp)](https://github.com/benttia/LifeOS/actions/workflows/ci.yml)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111)](https://react.dev/)
[![Local First](https://img.shields.io/badge/data-local--first-64745F)](#数据与安全边界)

LifeOS 是一款面向个人长期使用的本地优先桌面工作台。它以项目和多级笔记承载主要内容，将目标、行动、时间、预算和实际支出作为项目属性统一管理，并提供创作、公考、健康和成长等定制工作区。

当前产品采用纯手动首版，不接入 AI，不依赖在线服务完成核心记录。正式数据保存在本机 JSON 工作区或用户主动选择的 Obsidian Vault 中。

> 当前版本：`0.1.0`，正式开发分支为 `formal-product-mvp`。项目仍处于个人使用验证和稳定性加固阶段，不是面向公众发布的成品。

## 产品定位

LifeOS 不是把多个独立工具简单拼在一起，而是围绕同一份个人事实建立工作闭环：

- 笔记是项目的主要内容，支持项目内多级组织；
- 目标和行动描述项目要实现的结果与下一步；
- 时间记录行动的计划与实际投入；
- 财务是全局能力，项目保存预算，实际流水回写预算执行情况；
- 工作流直接应用于项目，看板根据项目事实派生；
- 定制工作区可以使用适合自身业务的交互，不强行套用万能公式；
- 通用模块将在真实使用验证后提取，不作为完成业务需求的前置条件。

## 已实现能力

### 全局工作台

| 模块 | 当前能力 |
|---|---|
| 今日工作台 | 今日核心行动、普通行动、收集箱、遗留任务、实时计时、习惯和日记入口 |
| 目标管理 | 项目目标的全局汇总，区分业务结果、行动完成数、执行状态和实际投入 |
| 时间管理 | 时间计划、开始、暂停、继续、完成、精确计时和估算补录 |
| 财务管理 | 全局账户、分类、收入、支出、转账、退款、信用卡账期和净资产派生 |
| 习惯追踪 | 每日、指定星期、每周目标、补记、撤销、暂停和恢复 |
| 日记与复盘 | 每日七问、周摘要、月度复盘、项目复盘和证据关联 |
| 全局搜索 | 搜索项目、文件夹、笔记、目标和行动，并返回对应上下文 |

### 项目工作区

- 创建、归档和恢复项目；
- 创建项目内多级文件夹与 Markdown 笔记；
- 从笔记提炼目标或创建行动，并保留来源关系；
- 管理项目级目标、行动、时间和预算；
- 创建可编辑工作流并应用到整个项目；
- 根据工作流阶段生成项目看板；
- 导入受管附件并进行哈希校验；
- 在应用重启后恢复稳定 ID、引用关系和业务状态。

### 定制工作区

| 工作区 | 已形成的手动闭环 |
|---|---|
| 个人创作室 | 母内容、素材笔记、双平台版本、发布记录、手动数据、自然周复盘和下周行动 |
| 上岸作战室 | 考试配置、阶段路线、训练、模块地图、错题、模考和证据化复盘 |
| 变美训练营 | 体重、体态、训练、习惯调理、私密照片和周期复盘 |
| 成长档案馆 | 日记、候选卡片审核、正式知识卡片、月度复盘和项目复盘 |

## 技术架构

正式应用使用 Tauri 2 承载本地桌面窗口。React 负责交互，Rust 负责领域规则和所有敏感文件操作。

```mermaid
flowchart LR
    UI["React 19 + TypeScript"] -->|"Tauri IPC"| CMD["Rust Commands"]
    CMD --> DOMAIN["领域模型与状态机"]
    DOMAIN --> ROUTER["Repository Router"]
    ROUTER --> JSON["本地 JSON 工作区"]
    ROUTER --> VAULT["Obsidian Vault Markdown"]
    ROUTER --> ATT["受管附件库"]
    JSON --> SAFE["StoreToken / 原子写入 / 轮换备份"]
    VAULT --> TX["事务日志 / 冲突检测 / 继续或回滚"]
    ATT --> HASH["SHA-256 / 导入日志 / 路径约束"]
```

### 技术栈

| 层级 | 技术 |
|---|---|
| 桌面容器 | Tauri 2 |
| 前端 | React 19、TypeScript 5.9、Vite 8 |
| 本地核心 | Rust stable |
| 测试 | Vitest、Cargo Test、Clippy |
| 包管理 | pnpm 10.33 |
| 持续集成 | GitHub Actions，macOS 14 Runner |
| 正式事实源 | JSON 过渡工作区或 Obsidian Vault Markdown |

当前没有引入 SQLite。需要复杂索引时，优先从 Vault 重建可删除索引，避免形成第二份不可解释的事实源。

## 数据与安全边界

### 本地优先

- 正式产品不要求登录或联网；
- 前端不直接获得任意文件系统访问权限；
- Vault 必须由用户主动选择，Rust 会规范化并校验路径；
- 浏览器 `localStorage` 只用于界面开发预览，不是正式产品数据源；
- 当前没有 AI、云同步、多用户协作或后台遥测。

### 写入保护

- 每次写入都校验工作区 revision 和内容代际哈希；
- JSON 写入使用同目录临时文件和原子替换；
- JSON 保存前轮换备份，失败时保留当前事实字节；
- Vault 写入使用事务 manifest、journal、staging 和 backup；
- 外部修改导致代际变化时拒绝陈旧覆盖；
- 迁移过程中断后只能继续或回滚，不允许静默双写；
- Vault 路径丢失时失败关闭，不自动回退到旧 JSON；
- 附件使用 SHA-256、受管相对路径和导入日志进行校验。

### Obsidian Vault

首次运行默认使用本地 JSON。用户可以在桌面 App 的「存储设置与恢复」中选择 Vault，先执行零写预检，再确认单向迁移。

Vault 中的主要受管路径包括：

```text
00-系统/LifeOS/
02-项目/
日记/
复盘/
10-卡片盒/
90-附件/LifeOS/
.lifeos/
```

不要在迁移期间手动修改 `.lifeos/` 事务目录。普通 Markdown 正文允许在 Obsidian 中编辑，但 LifeOS 再次保存前会进行冲突检测。

## 仓库结构

```text
LifeOS/
├── apps/desktop/             # 正式 Tauri 桌面应用
│   ├── src/                  # React 界面、前端 Repository 和测试
│   └── src-tauri/            # Rust 领域、存储、迁移和恢复实现
├── demo/                     # 已归档的需求确认 Demo，仅作视觉参考
├── scripts/                  # 稳定性检查与 macOS 打包脚本
├── 设计稿/                   # 页面设计稿和延期工作区参考
├── 项目文档/                 # PRD、数据契约、架构、路线图和验收记录
├── .github/workflows/ci.yml  # macOS CI 与无签名交付门禁
└── 00-交接包说明.md          # 项目资料阅读入口
```

## 快速开始

### 环境要求

- macOS；
- Node.js 24；
- Corepack；
- pnpm 10.33.0；
- Rust stable；
- Xcode Command Line Tools；
- Tauri 2 在 macOS 上要求的系统依赖。

### 获取源码

```bash
git clone https://github.com/benttia/LifeOS.git
cd LifeOS
git switch formal-product-mvp
```

### 安装依赖

```bash
corepack enable
corepack prepare pnpm@10.33.0 --activate
pnpm install --frozen-lockfile
```

### 启动正式桌面 App

```bash
pnpm tauri dev
```

该命令启动 Vite 开发服务和 Tauri 原生窗口。正式 Vault 选择、附件导入和本地文件能力只能在 Tauri 窗口中验收。

### 仅预览前端界面

```bash
pnpm dev
```

浏览器模式用于界面开发，会使用隔离的浏览器 Repository。它不会连接或模拟 Obsidian Vault，不可用于正式数据验收。

## 质量检查

| 命令 | 用途 |
|---|---|
| `pnpm test` | 运行前端 Vitest 测试 |
| `pnpm build` | 执行 TypeScript 检查并构建前端 |
| `pnpm check` | 运行格式检查、前端构建与测试、Clippy 和完整 Rust 测试 |
| `pnpm verify:offline` | 检查正式代码没有越过本地离线边界 |
| `pnpm verify:resilience` | 运行恢复、回滚、原子写入和备份失败专项测试 |
| `pnpm stability:gate` | 运行当前完整稳定性门禁 |

提交前建议执行：

```bash
pnpm stability:gate
```

GitHub Actions 会在 `main`、`formal-product-mvp` 和 Pull Request 上执行同类门禁，并构建无签名 macOS 验收包。

## macOS 构建与交付

### 构建 Tauri 应用

```bash
pnpm tauri build
```

### 生成无签名验收包

```bash
pnpm package:macos:unsigned
```

产物位于 `dist/macos/`，包括：

- `LifeOS_0.1.0_macos-unsigned.zip`；
- `LifeOS_0.1.0_macos-unsigned.zip.sha256`。

无签名 ZIP 只用于本人设备或受控验收。当前计划明确不处理 Developer ID 签名及其依赖的公证，因此该产物不作为公开分发包，也不保证绕过 macOS Gatekeeper。正式安装与升级流程仍在后续路线图中。

## 隔离验收目录

原生测试可以通过 `LIFEOS_APP_DATA_DIR` 指向独立的绝对目录，避免接触日常数据：

```bash
export LIFEOS_APP_DATA_DIR="/private/tmp/lifeos-acceptance"
pnpm tauri dev
```

应用会拒绝相对路径、根目录、包含 `..` 的路径、普通文件和符号链接目标。该变量用于开发与验收，不建议作为日常数据迁移工具。

## 当前进度与路线图

### 已完成

- 项目、多级笔记、目标行动、工作流与看板闭环；
- 今日行动与实际时间联动；
- 全局财务、项目预算和实际支出闭环；
- 习惯、日记、月度复盘和项目复盘；
- 4 个定制工作区的纯手动首版；
- JSON 安全写入、备份恢复、Vault 迁移、事务恢复和附件保护；
- 离线边界检查、恢复专项门禁和无签名 macOS 构建。

### 下一阶段

1. 完成目录权限撤销和跨目录备份恢复演练；
2. 完成窄屏、纯键盘和辅助功能验收；
3. 进行连续真实使用，记录稳定性、性能和业务缺口；
4. 补充时间和财务的周月深度统计与提醒；
5. 在真实使用后提取稳定的通用模块；
6. 规划无签名条件下适用的安装与升级流程。

真实磁盘写满演练按用户决定不执行。项目保留确定性的原子写入和备份失败测试，但不宣称已经覆盖真实 `ENOSPC` 场景。

## 已知限制

- 当前主要面向 macOS 本地使用，尚未建立 Windows 交付链路；
- 当前发布物没有 Developer ID 签名与公证；
- 安装、自动升级和正式版本迁移流程尚未完成；
- 没有云同步、多用户协作和移动端；
- 没有 AI 分析、自动导入、自动判题或自动发布；
- 时间与财务的周月深度统计仍需补充；
- Vault 换设备或换目录后的正式重新连接流程仍在稳定性阶段完善；
- 连续 30 天真实使用验收尚未完成。

## 项目文档

- [交接包与建议阅读顺序](./00-交接包说明.md)
- [项目状态](./项目文档/00-项目管理/项目状态.md)
- [产品范围与版本计划](./项目文档/01-产品设计/产品范围与版本计划.md)
- [正式开发 PRD](./项目文档/00-项目管理/PRD-v1.1-正式开发基线.md)
- [核心数据模型](./项目文档/02-数据与AI/核心闭环数据模型-v1.0.md)
- [Obsidian Vault 数据契约](./项目文档/02-数据与AI/Obsidian-Vault数据契约-v1.0.md)
- [技术架构状态](./项目文档/05-研发与交付/技术架构状态.md)
- [测试与验收框架](./项目文档/05-研发与交付/测试与验收框架.md)
- [稳定性与无签名交付验收矩阵](./项目文档/05-研发与交付/稳定性与无签名交付验收矩阵-2026-08-05.md)

## 参与开发

当前仓库服务于个人产品的正式开发。提交改动前请遵循以下原则：

1. 不使用演示数据伪装功能完成；
2. 业务功能必须形成界面、领域规则、持久化和重启恢复闭环；
3. 前端不得绕过 Rust 领域服务直接写入正式文件；
4. 数据结构、统计口径和迁移行为发生变化时，必须同步更新契约与验收记录；
5. 不提交真实个人数据、Vault 内容、附件、凭据或构建产物；
6. Pull Request 合并前必须通过 `pnpm stability:gate`。

欢迎通过 [GitHub Issues](https://github.com/benttia/LifeOS/issues) 记录缺陷或需求，通过 Pull Request 提交可审查改动。

## 许可证

仓库当前尚未添加开源许可证。在许可证明确前，源代码默认不授予复制、修改或再分发权利。
