---
title: Sprint 2 Vault 技术验证验收矩阵
created: 2026-08-03
updated: 2026-08-04
status: 核心技术验证通过，外部编辑交互验收待补
owner: LifeOS Leader
---

# Sprint 2：Obsidian Vault 技术验证

## 目标

在去敏测试 Vault 中完成目录选择、Markdown 映射、安全写入、外部修改检测、冲突阻止和 JSON dry-run 迁移。此阶段不触碰用户正式 Vault，不引入时间、财务或 AI 写回。

## P0 验收

- [x] Vault v1 目录、frontmatter、正文、未知字段与迁移契约已冻结。
- [x] 用户可通过原生目录选择器选择测试 Vault。
- [x] Rust 使用授权 Vault 根目录和安全路径解析，拒绝 symlink 根、symlink 目标与路径穿越。
- [x] 可从 Vault 重建项目、多级笔记、目标、行动和来源关系。
- [x] LifeOS 写入标准 Markdown 与 YAML frontmatter，重启 App 后稳定 ID 不变。
- [x] 外部修改后 hash 不同会拒绝覆盖并返回冲突信息。
- [x] 内容未变化时保留原始字节，不因元数据变化产生无意义写入。
- [x] 写前备份、原子替换和未完成 journal 均有恢复测试。
- [x] JSON dry-run 不修改 Vault；apply 后重建快照与源数据一致。
- [x] 切换事实源后 JSON 只读保留，不出现双写。

## Fixture 与交付门禁

- [ ] 中文、空格、Emoji 和 8 层笔记 fixture 通过。
- [x] 未知 YAML、损坏 YAML、重复 ID 和悬挂引用 fixture 通过。
- [x] 外部移动、相同元数据但不同 hash 和双写者场景通过。
- [x] symlink 越界和路径穿越被拒绝；大小写碰撞仍需补跨文件系统验证。
- [x] `pnpm check` 全绿且 Vault Rust 测试已纳入统一门禁。
- [ ] 真实 Tauri 窗口完成“选择测试 Vault → 迁移 → 外部编辑 → 冲突提示 → 重启恢复”。

2026-08-04 已完成真实 Tauri 窗口中的原生目录选择、零写预检、正向迁移、Vault 写回、JSON 停写、进程重启恢复和迁移前冲突阻止。尚缺“迁移后由外部编辑器改动托管文件，再由界面展示写入冲突”的人工步骤。详见 [[原生闭环与Vault验收记录-2026-08-04]]。

## Definition of Done

只有测试 Vault 的 P0、fixture 与真实桌面流程全部有证据时，才允许询问用户是否连接正式 Vault。
