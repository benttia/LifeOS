---
title: LifeOS PRD v1.1 正式开发基线
created: 2026-08-03
updated: 2026-08-03
status: 实施中
scope: 项目、多级笔记、目标行动闭环
---

# LifeOS PRD v1.1 正式开发基线

> 本版本以已确认的完整产品方向和 `frontend-demo-v1` 视觉归档为输入。当前按单用户、macOS 优先、本地优先、首阶段不做登录与多人协作执行；这些假设可在后续评审中调整。

## 1. Executive Summary

### Problem Statement

用户需要在一个项目上下文中组织多级笔记、目标和行动，但现有 Demo 只有视觉与浏览器演示数据，无法可靠新增、编辑、关联或恢复真实记录。

### Proposed Solution

建立独立的 Tauri 正式应用，以项目为工作区边界、笔记为主要内容、目标与行动为项目级结构化对象；通过 Rust 领域命令将事实持久化到用户授权的本地工作区，并保持前端不直接操作任意文件。

### Success Criteria

- 用户可在 3 分钟内创建项目、建立两级以上笔记目录并保存正文。
- 用户可为项目创建目标，并将行动关联到目标或仅关联项目。
- 项目、笔记、目标和行动在应用重启后完整恢复，稳定 ID 不变化。
- 删除父笔记时不会静默删除子树；存在子节点时操作被阻止并提示处理方式。
- 领域模型与持久化层自动化测试全部通过，构建无 TypeScript 或 Rust 编译错误。

## 2. User Experience & Functionality

### User Personas

- 主要用户：使用 LifeOS 管理个人创作、备考、健康和成长项目的单一数据所有者。
- 未来维护者：扩展时间、预算和专属工作区，但不得破坏核心对象的稳定 ID 与关联关系。

### User Stories

#### US-01 创建和进入项目

As a 用户, I want to 创建一个有名称和说明的项目 so that 我能在独立上下文中管理相关内容。

Acceptance Criteria:

- 项目名称为 1—80 字，说明最多 500 字。
- 创建成功后立即进入项目；重启后仍可从项目列表打开。
- 项目默认状态为 `active`，归档项目不出现在默认列表。

#### US-02 管理多级笔记

As a 用户, I want to 在项目中创建文件夹和文档并形成多级结构 so that 笔记可以按主题长期积累。

Acceptance Criteria:

- 文件夹和文档均可位于项目根级或任一文件夹下。
- 层级深度 MVP 最多 8 层；不得把节点移动到自身或后代节点下。
- 文档标题为 1—120 字，正文首阶段支持纯文本和 Markdown。
- 当前文档编辑后可保存；离开再返回时内容一致。
- 同级节点按 `sort_order` 稳定排序。

#### US-03 管理目标

As a 用户, I want to 为项目设置可衡量或阶段型目标 so that 项目有明确结果方向。

Acceptance Criteria:

- 目标必须属于一个项目，支持 `numeric` 和 `staged` 两种类型。
- 数值目标可填写当前值、目标值、单位和截止日期。
- 状态支持 `active/paused/completed/abandoned`。
- 数值目标进度由当前值和目标值计算，不由行动完成数量冒充。

#### US-04 管理目标行动

As a 用户, I want to 将下一步行动关联到项目目标并更新状态 so that 目标可以被实际推进。

Acceptance Criteria:

- 行动必须属于项目，可选关联该项目内的一个目标。
- 状态支持 `inbox/planned/in_progress/completed/cancelled`。
- 完成时记录 `completed_at`，重新打开时清空该字段。
- 目标详情显示其未完成行动；项目视图显示所有项目行动。

#### US-05 完成闭环

As a 用户, I want to 从项目笔记提炼目标并安排具体行动 so that 资料、方向和执行不再分散。

Acceptance Criteria:

- 在同一项目工作区可切换笔记、目标与行动视图。
- 创建的目标和行动立即反映在项目摘要中。
- 所有写操作必须显示成功或可恢复的失败结果，不使用示例数据伪装成功。

### Non-Goals

- 本阶段不实现登录、多用户、共享、云同步和权限协作。
- 本阶段不实现时间、财务、习惯、附件、全文搜索和 AI 自动回写。
- 本阶段不完成创作、备考、健康和成长的全部专属业务表。
- 本阶段不抽象任意字段、公式引擎或万能工作流。
- 不将浏览器 `localStorage` 作为正式业务事实源。

## 3. AI System Requirements (If Applicable)

首个闭环不依赖 AI，不调用外部模型。仅在领域模型中保留稳定 ID 和来源关联字段，为未来“从笔记生成目标/行动候选”提供基础。

### Tool Requirements

- 无 AI 工具依赖。
- 未来接入必须通过可替换的 `AnalysisProvider`，且只生成候选变更。

### Evaluation Strategy

- 断网运行全部核心流程。
- 验证任何目标或行动变更都来自用户明确操作，而非自动写回。

## 4. Technical Specifications

### Architecture Overview

```mermaid
flowchart LR
  UI["React 项目工作区"] --> CMD["类型化 Tauri Commands"]
  CMD --> DOMAIN["Rust 领域服务"]
  DOMAIN --> REPO["WorkspaceRepository"]
  REPO --> MD["本地 JSON/Markdown 事实文件 v1"]
  DOMAIN --> EVENTS["领域校验与版本号"]
```

- React 负责交互与即时表单校验，不直接访问文件系统。
- Rust 负责稳定 ID、关系校验、层级约束、状态变更和原子持久化。
- 首个闭环使用单一版本化工作区文件降低迁移复杂度；在接入 Obsidian 双向编辑阶段迁移为模块化 Markdown 文件，领域 DTO 保持不变。
- 每次成功写入增加工作区 `revision`，为后续冲突检测提供基础。

### Integration Points

- Tauri IPC：`load_workspace`、`create_project`、`create_note`、`update_note`、`create_goal`、`create_action`、`set_action_status`。
- 本地数据：应用数据目录中的 `workspace-v1.json`；不存储到代码仓库。
- Obsidian Vault：本阶段仅保留仓储接口，下一阶段加入目录选择、Markdown 映射和外部修改检测。

### Security & Privacy

- 默认不联网，不上传笔记、目标或行动。
- 前端不接受任意文件路径，路径由 Rust 应用目录解析。
- 写入采用临时文件后原子替换；结构解析失败时保留原文件并返回错误。
- 所有删除在后续阶段采用软删除；本闭环不提供永久删除入口。

## 5. Risks & Roadmap

### Phased Rollout

- MVP-1：项目、多级笔记、目标与行动闭环。
- MVP-2：Vault 选择、Markdown 映射、冲突检测和备份恢复。
- v1.1：时间与项目预算、实际账目关联。
- v1.2：习惯、日记及四个定制工作区真实数据化。
- v2.0：可选同步、AI 候选分析与经过验证后的通用模块抽取。

### Technical Risks

- 临时 JSON 事实文件不是最终 Obsidian 形态；通过稳定领域 DTO、版本号与仓储边界降低迁移风险。
- 多级树容易出现环和悬挂父节点；Rust 领域层必须校验项目归属、父节点类型和最大深度。
- UI 演示稿与正式状态可能再次混淆；正式应用空状态禁止自动填充演示记录。
- Tauri 首次依赖安装和平台构建可能受本机系统依赖影响；前端与 Rust 测试需可独立运行。

