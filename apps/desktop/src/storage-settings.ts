import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";

export type StorageStatus = {
  state: string;
  connectionGeneration: number;
  vaultPath?: string | null;
  transactionId?: string | null;
  message: string;
  canPreview: boolean;
  canResume: boolean;
  canRollback: boolean;
};

export type MigrationMapping = { objectType: string; relativePath: string };
export type MigrationConflict = { relativePath: string; reason: string };
export type MigrationSummary = {
  expectedFiles: number;
  mappings: MigrationMapping[];
  conflicts: MigrationConflict[];
  warnings: string[];
  applied: boolean;
};

export type StorageMigrationResult = {
  status: StorageStatus;
  summary?: MigrationSummary | null;
};

export const storageSettingsApi = {
  status: () => invoke<StorageStatus>("get_storage_status"),
  preview: (vaultPath: string) => invoke<MigrationSummary>("preview_vault_migration", { input: { vaultPath } }),
  start: (expectedConnectionGeneration: number, vaultPath: string) => invoke<StorageMigrationResult>("start_vault_migration", { input: { expectedConnectionGeneration, vaultPath } }),
  resume: (transactionId: string) => invoke<StorageMigrationResult>("resume_vault_migration", { input: { txid: transactionId } }),
  rollback: (transactionId: string) => invoke<StorageStatus>("rollback_vault_migration", { input: { txid: transactionId } }),
  async chooseDirectory() {
    const result = await openDialog({ directory: true, multiple: false, title: "选择 LifeOS 使用的 Obsidian Vault" });
    return typeof result === "string" ? result : null;
  },
};

export function storageActionVisibility(status: StorageStatus | null, preview: MigrationSummary | null, desktop: boolean) {
  const enabled = desktop && status != null;
  return {
    chooseDirectory: Boolean(enabled && status?.canPreview),
    startMigration: Boolean(enabled && status?.canPreview && preview && !preview.applied && preview.conflicts.length === 0),
    resume: Boolean(enabled && status?.canResume && status.transactionId),
    rollback: Boolean(enabled && status?.canRollback && status.transactionId),
  };
}

export function migrationResultOutcome(result: StorageMigrationResult) {
  const cleanupPending = result.status.state === "vaultActiveCleanupPending";
  const mustRepreview = result.status.state === "jsonActive" && Boolean(result.summary?.conflicts.length);
  return {
    cleanupPending,
    mustRepreview,
    shouldReload: result.status.state === "vaultActive" && !cleanupPending,
    message: cleanupPending
      ? `已切换但清理待完成。${result.status.message || "请继续迁移完成旧存储清理。"}`
      : mustRepreview
        ? "Vault 内容已变化，存储已安全保持为本地 JSON。请重新选择 Vault 并预检。"
        : result.status.message,
  };
}

export function writeFailureRefreshOutcome(status: StorageStatus) {
  const cleanupPending = status.state === "vaultActiveCleanupPending";
  const mustRepreview = status.state === "jsonActive";
  return {
    cleanupPending,
    mustRepreview,
    shouldReload: status.state === "vaultActive" && !cleanupPending,
    message: cleanupPending
      ? `已切换但清理待完成。${status.message || "可以继续迁移完成旧存储清理。"}`
      : mustRepreview
        ? "存储仍使用本地 JSON。为避免使用过期预检，请重新选择 Vault 并预检。"
        : status.message,
  };
}

export function storageStateLabel(state: string) {
  const labels: Record<string, string> = {
    jsonActive: "本地 JSON 工作区",
    vaultActive: "Obsidian Vault 已连接",
    vaultActiveCleanupPending: "已切换但清理待完成",
    migrationLocked: "迁移处理中",
    vaultReady: "Vault 等待确认",
    recoveryRequired: "存储需要恢复",
  };
  return labels[state] ?? "本地存储状态";
}
