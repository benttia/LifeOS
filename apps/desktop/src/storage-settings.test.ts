import { describe, expect, it } from "vitest";
import { migrationResultOutcome, storageActionVisibility, storageStateLabel, writeFailureRefreshOutcome, type MigrationSummary, type StorageStatus } from "./storage-settings";

const status = (changes: Partial<StorageStatus> = {}): StorageStatus => ({ state: "jsonActive", connectionGeneration: 3, message: "", canPreview: true, canResume: false, canRollback: false, ...changes });
const preview = (changes: Partial<MigrationSummary> = {}): MigrationSummary => ({ expectedFiles: 4, mappings: [], conflicts: [], warnings: [], applied: false, ...changes });

describe("storage settings action visibility", () => {
  it("never exposes migration actions in browser development mode", () => {
    expect(storageActionVisibility(status(), preview(), false)).toEqual({ chooseDirectory: false, startMigration: false, resume: false, rollback: false });
  });

  it("allows start only after a clean unapplied preview", () => {
    expect(storageActionVisibility(status(), null, true).startMigration).toBe(false);
    expect(storageActionVisibility(status(), preview({ conflicts: [{ relativePath: "项目.md", reason: "已存在" }] }), true).startMigration).toBe(false);
    expect(storageActionVisibility(status(), preview({ applied: true }), true).startMigration).toBe(false);
    expect(storageActionVisibility(status(), preview(), true).startMigration).toBe(true);
  });

  it("shows recovery actions only when the backend capability and internal transaction id agree", () => {
    const recoverable = status({ state: "recoveryRequired", canPreview: false, canResume: true, canRollback: true, transactionId: "private-tx" });
    expect(storageActionVisibility(recoverable, null, true)).toMatchObject({ resume: true, rollback: true });
    expect(storageActionVisibility({ ...recoverable, transactionId: null }, null, true)).toMatchObject({ resume: false, rollback: false });
  });

  it("keeps only continue visible after Vault switch when cleanup is pending", () => {
    const pending = status({ state: "vaultActiveCleanupPending", canPreview: false, canResume: true, transactionId: "private-tx" });
    expect(storageActionVisibility(pending, preview(), true)).toEqual({ chooseDirectory: false, startMigration: false, resume: true, rollback: false });
  });

  it("treats a committed migration with pending cleanup as success without reloading", () => {
    const pending = status({ state: "vaultActiveCleanupPending", canPreview: false, canResume: true, transactionId: "private-tx" });
    expect(migrationResultOutcome({ status: { ...pending, message: "旧 JSON 清理失败" } })).toEqual({ cleanupPending: true, mustRepreview: false, shouldReload: false, message: "已切换但清理待完成。旧 JSON 清理失败" });
    expect(migrationResultOutcome({ status: status({ state: "vaultActive", canPreview: false }) })).toMatchObject({ cleanupPending: false, shouldReload: true });
  });

  it("reconciles a lost write response without retrying the write", () => {
    expect(writeFailureRefreshOutcome(status({ state: "vaultActive", canPreview: false }))).toMatchObject({ shouldReload: true, mustRepreview: false });
    expect(writeFailureRefreshOutcome(status())).toMatchObject({ shouldReload: false, mustRepreview: true });
    expect(writeFailureRefreshOutcome(status({ state: "vaultActiveCleanupPending", canPreview: false, canResume: true, transactionId: "private-tx" }))).toMatchObject({ cleanupPending: true, shouldReload: false, mustRepreview: false });
  });

  it("invalidates a preview when a start result safely returns to JSON with conflicts", () => {
    expect(migrationResultOutcome({ status: status(), summary: preview({ conflicts: [{ relativePath: "冲突.md", reason: "文件已存在" }] }) })).toMatchObject({ mustRepreview: true, shouldReload: false });
  });

  it("provides user-facing labels without revealing transaction details", () => {
    expect(storageStateLabel("jsonActive")).toBe("本地 JSON 工作区");
    expect(storageStateLabel("recoveryRequired")).toBe("存储需要恢复");
    expect(storageStateLabel("vaultActiveCleanupPending")).toBe("已切换但清理待完成");
  });
});
