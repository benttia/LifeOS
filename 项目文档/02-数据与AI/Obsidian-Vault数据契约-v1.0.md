---
title: LifeOS Obsidian Vault 数据契约 v1.0
created: 2026-08-03
status: 实施基线
supersedes: MVP核心数据契约-v0.1 的项目、笔记、目标、任务章节
---

# LifeOS Obsidian Vault 数据契约 v1.0

## 1. 决策与边界

- Obsidian Markdown 是长期事实源；SQLite 只保存可删除重建的路径、哈希、搜索与派生索引。
- 项目是强边界，笔记是项目的主要内容；目标与行动必须属于一个项目。
- 项目、笔记、目标、行动采用一对象一文件，避免修改一条记录时覆盖全局任务池。
- 稳定 ID 决定对象身份，路径和文件名只用于人类阅读与定位。
- `MVP核心数据契约-v0.1` 中全局目标库、全局当前任务池、目标进展事件和任务级 revision 不再用于当前核心模型；其时间、习惯、财务与日记章节仅作为未来模块输入。

## 2. Vault 目录

```text
<Vault>/
├── .lifeos/
│   ├── connection.json          # 非事实元数据：契约版本与最近扫描摘要
│   ├── journal/                 # 未完成事务日志
│   └── backups/YYYY-MM-DD/<tx>/ # 写前备份及 manifest
├── 00-系统/LifeOS/
│   └── workspace.md
└── 02-项目/
    └── <slug>--<project-id>/
        ├── 项目.md
        ├── 笔记/
        │   ├── <slug>--<note-id>.md
        │   └── <slug>--<note-id>/_目录.md
        ├── 目标/<slug>--<goal-id>.md
        └── 行动/<slug>--<action-id>.md
└── 90-附件/LifeOS/项目附件/
    └── <project-id>/<attachment-id>--<safe-name>
└── 90-附件/LifeOS/健康进度照片/
    └── <YYYY-MM-DD>/<stage>/<view>/<attachment-id>--<safe-name>
```

- 文件夹笔记使用目录中的 `_目录.md` 保存实体信息；文档笔记使用普通 `.md`。
- LifeOS 创建或重命名笔记时同步调整可读 slug；ID 后缀保持不变。
- 外部只改名或同项目移动时，以 frontmatter ID 重新定位；不因路径变化自动改变 `parent_id`。
- 跨项目移动、重复 ID、大小写冲突进入人工处理，不自动猜测。

## 3. Markdown 格式

所有受管文件使用 UTF-8、LF 换行和 YAML frontmatter：

```yaml
---
lifeos_schema: lifeos.note/v1
lifeos_id: note_01...
workspace_id: ws_01...
project_id: prj_01...
parent_id: null
kind: document
title: 项目调研
sort_order: 0
created_at: 2026-08-03T10:00:00+08:00
updated_at: 2026-08-03T10:00:00+08:00
revision: 1
---
正文由用户和 LifeOS 共同编辑。
```

### 字段职责

| 对象 | Frontmatter | Markdown 正文 |
|---|---|---|
| Workspace | schema、ID、name、workflows、time/finance/habit 数组、creator_*、exam_*、revision、时间 | 可读说明；不保存派生统计、看板副本、时间汇总、预算实际额或账户余额 |
| Project | ID、workspace_id、name、status、workflow_id、current_stage_id、时间、revision | 项目说明 description |
| Note | ID、project_id、parent_id、kind、sort_order、title、时间、revision | 文档 content；文件夹正文为空 |
| Goal | ID、project_id、type、status、数值、单位、期限、source_note_ids、时间、revision | 可选人工备注，首版不映射领域字段 |
| Action | ID、project_id、goal_id、status、priority、planned_date、core_rank、completed_at、source_note_ids、时间、revision | 可选人工备注，首版不映射领域字段 |
| ReviewEntry | ID、scope、周期、project_id、问题版本、状态、三类来源 ID、时间、revision | 四个固定问题的人工回答 |
| Attachment | workspace.md 中记录 ID、project_id、note_id、文件名、媒体类型、字节数、SHA-256、相对路径和创建时间 | 二进制文件保存在 `90-附件`，不生成伴随 Markdown |

- LifeOS 只修改契约声明字段和 `lifeos_*` 命名空间。
- 未知 YAML 字段和非笔记正文必须原样保留；重复键、非法 YAML、无法安全保留的 anchor/tag 一律停止写入。
- `source_note_ids` 只允许引用同项目文档。
- `attachments` 只允许引用同项目文档，路径必须与项目 ID、附件 ID 和受管目录完全一致；声明文件缺失、类型不符、大小或 SHA-256 不一致时停止读取和写入。
- `workflows` 保存在 `workspace.md` 的受管 YAML 中；阶段稳定 ID、顺序、名称和色调随工作区事务更新。项目文件中的工作流和阶段必须同时设置，且阶段必须属于所选流程。
- 当前正式数据版本将 `time_plans/time_sessions` 作为工作区受管 YAML 数组，统一经过 Workspace revision、哈希冲突和 Vault journal。计划与实际分别保存，派生统计不写回。达到规模阈值后，只允许通过版本化迁移改为月文件，迁移期间仍保持单一可写事实源。
- 当前财务闭环将账户、分类、项目预算和流水作为 `workspace.md` 受管 YAML 数组，使用同一 StoreToken、事务 journal 和恢复路径。金额以分保存，预算实际额、月收支、账期消费、账户余额和净资产均由有效流水派生；达到分页阈值后只允许版本化迁移为月文件，不能并行双写。
- 当前习惯闭环将习惯配置、同日唯一结果和暂停区间分别作为 `workspace.md` 的 `habits`、`habit_logs`、`habit_pauses` 受管 YAML 数组，使用同一 StoreToken、事务 journal 和恢复路径。累计天数、最近 30 天五状态与周目标统计全部派生；达到分页阈值后只允许版本化迁移为月文件，不能并行双写。
- 个人创作室首版将母内容元数据、双平台版本、手动指标快照和周复盘分别作为 `workspace.md` 的 `creator_contents`、`creator_publications`、`creator_metrics`、`creator_weekly_reviews` 受管 YAML 数组。实际稿件和素材正文继续保存在项目 Note 文件；周复盘下一步复用项目 Action。百日进度、库存统计和指标汇总均实时派生，不写入重复字段。
- 上岸作战室首版将考试配置、阶段路线、训练、错题、模考和备考复盘分别作为 `workspace.md` 的 `exam_campaigns`、`exam_phase_plans`、`exam_trainings`、`exam_mistakes`、`exam_mock_exams`、`exam_reviews` 受管 YAML 数组。训练保存稳定的 Action 与 TimeSession 引用；备考笔记继续保存在项目 Note 文件。模块正确率、学习日、有效学时和门槛完成度全部实时派生。
- 变美训练营首版将项目健康档案、体重、体态、训练、照片和周期复盘分别作为 `workspace.md` 的 `beauty_profiles`、`weight_entries`、`posture_items`、`beauty_trainings`、`health_photos`、`beauty_reviews` 受管 YAML 数组。训练保存稳定的 Action 与 TimeSession 引用；健康照片必须关联同项目文档与受管附件，调理状态直接复用全局 `habit_logs`。目标差距、阶段变化和训练投入全部实时派生。
- 基础日记使用独立路径 `日记/YYYY/MM/YYYY-MM-DD.md` 和 `lifeos.journal/v1`。frontmatter 保存稳定 ID、日期、可选心情/能量、问题版本、草稿/完成状态与时间戳；正文按七个固定二级标题保存回答。日期、问题版本和工作区关系不可在原地修改，外部修改由文件哈希与 StoreToken 冲突检查拦截。
- 月度复盘使用 `复盘/月度/YYYY-MM--<review_id>.md`，项目复盘使用 `复盘/项目/<project_id>/YYYY-MM--<review_id>.md`，schema 均为 `lifeos.review/v1`。范围、周期、项目和问题版本属于冻结身份字段；正文按四个固定二级标题保存人工回答，frontmatter 保存日记、文档和正式卡片来源 ID。
- 手动候选卡片保存于 `10-卡片盒/候选卡片/<candidate_id>.md`，schema 为 `lifeos.card-candidate/v1`；正式卡片按类型进入 `10-卡片盒/观点卡片|概念卡片|方法卡片/`，schema 为 `lifeos.knowledge-card/v1`。来源日记、问题序号、原文摘录和候选关系属于冻结身份字段；接受候选与创建正式卡片必须在同一文件事务中完成。
- 文件 revision 每次成功写入递增；workspace revision 表示一次完整领域事务。

## 4. 读取与冲突

扫描索引至少记录：`lifeos_id + canonical_path + mtime_ns + size + sha256 + revision`。

写入前必须重新读取目标文件：

1. 路径、mtime、size 与 SHA-256 全部一致：允许写入。
2. mtime 改变但 SHA-256 一致：刷新基线后允许写入。
3. SHA-256 改变：拒绝覆盖，生成冲突对象。
4. 文件消失、重复 ID、跨项目移动或解析失败：拒绝事务并要求人工处理。

冲突对象必须同时保留：基线版本、Vault 当前版本、LifeOS 待写版本。用户可选择保留 Vault、保留 LifeOS 或手动合并。Watcher 只负责标记索引失效，不直接写回。

## 5. 安全写入与恢复

- 用户通过原生目录选择器主动选择 Vault；React 不获得通用文件读写能力。
- Rust 对授权根目录执行 canonicalize；所有目标路径再次 canonicalize 并验证仍在根目录内。
- 拒绝绝对相对片段、`..`、NUL、越界 symlink、大小写碰撞和平台保留名称。
- 事务开始前，将受影响文件复制到 `.lifeos/backups/<date>/<txid>/` 并写 manifest。
- 使用同目录唯一临时文件，刷新文件和父目录后原子替换。
- journal 记录 planned/backed_up/committed 状态；启动发现未完成事务时只允许继续或回滚。
- 附件导入另有应用数据目录 journal：元数据提交前崩溃时，只回收本次创建且哈希匹配的孤立副本；已提交附件永不由恢复流程误删。
- 备份至少保留 30 天或最近 100 次事务，以先达到者为下限；清理由可测试的保留策略执行。

## 6. JSON 到 Vault 迁移

### Dry-run

- 只读 `workspace-v1.json`，执行全部领域校验。
- 生成对象与附件到目标路径的映射、源 SHA-256、预计文件数、冲突和警告报告。
- 不创建事实文件、不修改连接配置。

### Apply

1. 写入 Markdown 临时树和 `.lifeos/attachment-staging/<txid>` 附件暂存区。
2. 从临时树重新加载 WorkspaceSnapshot，并逐个复核源附件和暂存附件哈希。
3. 归一化比较源与重建快照，ID、关系、正文和附件元数据必须一致。
4. 按持久化迁移 manifest 安装附件，完成验证后原子切换事实源并保存连接元数据。
5. 原 JSON 和 JSON 附件保持停写，不自动删除；回滚只删除迁移创建且哈希匹配的 Vault 文件。

迁移以源 SHA-256 和 txid 保证幂等；失败不得出现 JSON 与 Vault 同时可写的双事实源。

## 7. Fixture 门禁

- 中文、空格和 Emoji 路径；
- 第 8 层笔记与第 9 层拒绝；
- 未知 YAML 字段保留；
- 重复 ID、悬挂引用、损坏 YAML；
- 外部改名、同项目移动与跨项目移动；
- mtime 相同但 hash 不同；
- 双写者陈旧基线；
- 临时文件、journal 和备份恢复；
- 大小写不敏感文件系统冲突；
- symlink 越界；
- JSON dry-run、幂等 apply 与重建一致性。
- 附件软链接拒绝、崩溃恢复、哈希篡改阻止、迁移回滚不误删既有文件。

上述门禁通过前，只允许使用去敏测试 Vault，不连接正式个人 Vault。
