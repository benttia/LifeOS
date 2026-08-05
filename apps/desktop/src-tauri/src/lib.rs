mod commands;
mod domain;
#[allow(dead_code)]
// Legacy direct APIs remain available to the JSON store adapter only by versioned methods.
mod repository;
#[allow(dead_code)]
// Storage contains internal recovery primitives beyond the public command surface.
mod storage;
pub mod vault;

use std::sync::Mutex;

pub struct AppState {
    write_lock: Mutex<()>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            write_lock: Mutex::new(()),
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_storage_status,
            commands::preview_vault_migration,
            commands::start_vault_migration,
            commands::resume_vault_migration,
            commands::rollback_vault_migration,
            commands::load_workspace,
            commands::restore_latest_backup,
            commands::create_project,
            commands::set_project_status,
            commands::save_workflow,
            commands::apply_workflow,
            commands::import_attachment,
            commands::reveal_attachment,
            commands::create_note,
            commands::update_note,
            commands::create_goal,
            commands::update_goal,
            commands::create_action,
            commands::set_action_status,
            commands::schedule_action,
            commands::create_time_plan,
            commands::set_time_plan_status,
            commands::record_time_session,
            commands::start_timer,
            commands::stop_timer,
            commands::finish_action_execution,
            commands::initialize_finance_defaults,
            commands::save_finance_account,
            commands::save_finance_category,
            commands::save_project_budget,
            commands::record_finance_transaction,
            commands::set_finance_transaction_status,
            commands::initialize_habit_defaults,
            commands::save_habit,
            commands::record_habit_log,
            commands::clear_habit_log,
            commands::set_habit_paused,
            commands::save_journal_entry,
            commands::set_journal_status,
            commands::save_review_entry,
            commands::set_review_status,
            commands::save_creator_content,
            commands::save_creator_publication,
            commands::save_creator_metric,
            commands::save_creator_weekly_review,
            commands::save_exam_campaign,
            commands::save_exam_phase_plan,
            commands::record_exam_training,
            commands::save_exam_mistake,
            commands::save_exam_mock_exam,
            commands::save_exam_review,
            commands::save_beauty_profile,
            commands::save_weight_entry,
            commands::save_posture_item,
            commands::record_beauty_training,
            commands::import_health_photo,
            commands::health_photo_preview,
            commands::save_beauty_review,
            commands::create_card_candidate,
            commands::update_card_candidate,
            commands::review_card_candidate,
            commands::update_knowledge_card,
        ])
        .run(tauri::generate_context!())
        .expect("failed to run LifeOS");
}
