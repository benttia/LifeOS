---
title: Sprint 2 Vault 技术验证验收矩阵
created: 2026-08-03
status: 执行中
owner: LifeOS Leader
---

# Sprint 2：Obsidian Vault 技术验证

## 目标

在去敏测试 Vault 中完成目录选择、Markdown 映射、安全写入、外部修改检测、冲突阻止和 JSON dry-run 迁移。此阶段不触碰用户正式 Vault，不引入时间、财务或 AI 写回。

## P0 验收

- [x] Vault v1 目录、frontmatter、正文、未知字段与迁移契约已冻结。
- [ ] 用户可通过原生目录选择器选择或创建测试 Vault。
- [ ] Rust 仅接受 canonicalize 后位于授权根目录内的路径。
- [ ] 可从 Vault 重建项目、多级笔记、目标、行动和来源关系。
- [ ] LifeOS 写入后可由 Obsidian 直接阅读，重启 App 后稳定 ID 不变。
- [ ] 外部修改后 hash 不同会拒绝覆盖并返回冲突信息。
- [ ] mtime 改变但内容 hash 相同不会误报冲突。
- [ ] 写前备份、原子替换和未完成 journal 均有恢复测试。
- [ ] JSON dry-run 不修改 Vault；apply 后重建快照与源数据一致。
- [ ] 切换事实源后 JSON 只读保留，不出现双写。

## Fixture 与交付门禁

- [ ] 中文、空格、Emoji 和 8 层笔记 fixture 通过。
- [ ] 未知 YAML、损坏 YAML、重复 ID和悬挂引用 fixture 通过。
- [ ] 外部改名、移动、同 mtime 不同 hash 和双写者 fixture 通过。
- [ ] symlink 越界、大小写碰撞和路径穿越被拒绝。
- [ ] `pnpm check` 全绿且新增 Vault Rust 测试纳入统一门禁。
- [ ] 真实 Tauri 窗口完成“选择测试 Vault → 迁移 → 外部编辑 → 冲突提示 → 重启恢复”。

## Definition of Done

只有测试 Vault 的 P0、fixture 与真实桌面流程全部有证据时，才允许询问用户是否连接正式 Vault。
