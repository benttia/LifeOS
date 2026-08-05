#!/usr/bin/env bash

set -euo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
manifest="${repository_root}/apps/desktop/src-tauri/Cargo.toml"

cd -- "${repository_root}"
cargo test --manifest-path "${manifest}" recovery
cargo test --manifest-path "${manifest}" restore
cargo test --manifest-path "${manifest}" rollback
cargo test --manifest-path "${manifest}" atomic
cargo test --manifest-path "${manifest}" backup_rotation_failure_preserves_current_workspace_bytes
cargo test --manifest-path "${manifest}" uses_unique_temp_files_and_leaves_none_after_success

echo "Resilience suite passed: recovery, restore, rollback, atomic write and backup-failure paths"
