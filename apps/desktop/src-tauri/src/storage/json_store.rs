use super::{
    attachment::{json_attachment_root, recover_attachment_imports, verify_attachments_at_root},
    connection::{ConnectionSnapshot, ConnectionStore, StorageConnection},
    DomainMutation, LoadedWorkspace, StoreError, StoreToken, WorkspaceStore,
};
use crate::repository::{VersionedRepositoryError, VersionedWorkspace, WorkspaceRepository};
use std::path::{Path, PathBuf};

pub struct JsonWorkspaceStore {
    repository: WorkspaceRepository,
    connection: ConnectionStore,
    attachment_root: PathBuf,
}

impl JsonWorkspaceStore {
    pub fn new(app_data_dir: &Path) -> Self {
        Self {
            repository: WorkspaceRepository::new(app_data_dir),
            connection: ConnectionStore::new(app_data_dir),
            attachment_root: json_attachment_root(app_data_dir),
        }
    }
}

impl WorkspaceStore for JsonWorkspaceStore {
    fn load(&self) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            require_json_active(&connection)?;
            let (snapshot, token) = into_loaded_parts(
                self.repository
                    .load_versioned()
                    .map_err(map_versioned_error)?,
            );
            recover_attachment_imports(
                self.attachment_root
                    .parent()
                    .ok_or_else(|| StoreError::Repository("附件库根目录无效".into()))?,
                &connection.connection,
                &snapshot.attachments,
            )?;
            verify_attachments_at_root(&self.attachment_root, &snapshot.attachments)?;
            Ok(LoadedWorkspace {
                snapshot,
                connection,
                token,
                notices: Vec::new(),
            })
        })
    }

    fn restore_latest_backup(
        &self,
        expected_token: Option<StoreToken>,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            require_json_active(&connection)?;
            let (snapshot, token) =
                into_loaded_parts(
                    self.repository
                        .restore_latest_backup_versioned(expected_token.as_ref().map(|token| {
                            (token.workspace_revision, token.generation_sha256.as_str())
                        }))
                        .map_err(map_versioned_error)?,
                );
            verify_attachments_at_root(&self.attachment_root, &snapshot.attachments)?;
            Ok(LoadedWorkspace {
                snapshot,
                connection,
                token,
                notices: Vec::new(),
            })
        })
    }

    fn mutate(
        &self,
        expected_token: StoreToken,
        mutation: DomainMutation,
    ) -> Result<LoadedWorkspace, StoreError> {
        self.connection.with_exclusive(|connection_store| {
            let connection = connection_store.load_unlocked()?;
            require_json_active(&connection)?;
            let (snapshot, token) = into_loaded_parts(
                self.repository
                    .mutate_versioned(
                        expected_token.workspace_revision,
                        &expected_token.generation_sha256,
                        move |workspace| apply_domain_mutation(workspace, mutation),
                    )
                    .map_err(map_versioned_error)?,
            );
            verify_attachments_at_root(&self.attachment_root, &snapshot.attachments)?;
            Ok(LoadedWorkspace {
                snapshot,
                connection,
                token,
                notices: Vec::new(),
            })
        })
    }
}

fn into_loaded_parts(
    versioned: VersionedWorkspace,
) -> (crate::domain::WorkspaceSnapshot, StoreToken) {
    let token = StoreToken {
        workspace_revision: versioned.snapshot.revision,
        generation_sha256: versioned.generation_sha256,
    };
    (versioned.snapshot, token)
}

fn map_versioned_error(error: VersionedRepositoryError) -> StoreError {
    match error {
        VersionedRepositoryError::RevisionConflict { expected, actual } => {
            StoreError::RevisionConflict { expected, actual }
        }
        VersionedRepositoryError::GenerationConflict { expected, actual } => {
            StoreError::GenerationConflict { expected, actual }
        }
        VersionedRepositoryError::RestoreConfirmationRequired => {
            StoreError::RestoreConfirmationRequired
        }
        VersionedRepositoryError::Operation(message) => StoreError::Repository(message),
        VersionedRepositoryError::Validation(message) => StoreError::Validation(message),
    }
}

fn require_json_active(snapshot: &ConnectionSnapshot) -> Result<(), StoreError> {
    match &snapshot.connection {
        StorageConnection::JsonActive => Ok(()),
        state @ (StorageConnection::MigrationLocked { .. }
        | StorageConnection::ContinueInProgress { .. }
        | StorageConnection::RollbackInProgress { .. }
        | StorageConnection::VaultReady { .. }) => {
            Err(StoreError::WriteLocked(Box::new(state.clone())))
        }
        StorageConnection::VaultActive { vault_path, .. } => {
            Err(StoreError::VaultUnavailable(vault_path.clone()))
        }
        StorageConnection::RecoveryRequired { reason, .. } => {
            Err(StoreError::RecoveryRequired(reason.clone()))
        }
    }
}

pub(crate) fn apply_domain_mutation(
    workspace: &mut crate::domain::WorkspaceSnapshot,
    mutation: DomainMutation,
) -> Result<(), String> {
    match mutation {
        DomainMutation::CreateProject { name, description } => {
            workspace.create_project(name, description)?;
        }
        DomainMutation::SetProjectStatus { project_id, status } => {
            workspace.set_project_status(&project_id, status)?;
        }
        DomainMutation::SaveWorkflow {
            workflow_id,
            name,
            stages,
        } => {
            workspace.save_workflow(workflow_id, name, stages)?;
        }
        DomainMutation::ApplyWorkflow {
            project_id,
            workflow_id,
            stage_id,
        } => {
            workspace.apply_workflow(&project_id, workflow_id, stage_id)?;
        }
        DomainMutation::AddAttachment {
            id,
            project_id,
            note_id,
            file_name,
            media_type,
            byte_size,
            sha256,
            relative_path,
        } => workspace.add_attachment(
            id,
            project_id,
            note_id,
            file_name,
            media_type,
            byte_size,
            sha256,
            relative_path,
        )?,
        DomainMutation::CreateNote {
            project_id,
            parent_id,
            kind,
            title,
        } => {
            workspace.create_note(project_id, parent_id, kind, title)?;
        }
        DomainMutation::UpdateNote {
            note_id,
            title,
            content,
        } => workspace.update_note(&note_id, title, content)?,
        DomainMutation::CreateGoal {
            project_id,
            title,
            goal_type,
            current_value,
            target_value,
            unit,
            deadline,
            source_note_ids,
        } => {
            workspace.create_goal(
                project_id,
                title,
                goal_type,
                current_value,
                target_value,
                unit,
                deadline,
                source_note_ids,
            )?;
        }
        DomainMutation::UpdateGoal {
            goal_id,
            title,
            current_value,
            target_value,
            unit,
            deadline,
            status,
            source_note_ids,
        } => workspace.update_goal(
            &goal_id,
            title,
            current_value,
            target_value,
            unit,
            deadline,
            status,
            source_note_ids,
        )?,
        DomainMutation::CreateAction {
            project_id,
            goal_id,
            title,
            source_note_ids,
        } => {
            workspace.create_action(project_id, goal_id, title, source_note_ids)?;
        }
        DomainMutation::SetActionStatus { action_id, status } => {
            workspace.set_action_status(&action_id, status)?;
        }
        DomainMutation::ScheduleAction {
            action_id,
            planned_date,
            core_rank,
        } => workspace.schedule_action(&action_id, planned_date, core_rank)?,
        DomainMutation::CreateTimePlan {
            title,
            action_id,
            project_id,
            start_at,
            end_at,
        } => {
            workspace.create_time_plan(title, action_id, project_id, start_at, end_at)?;
        }
        DomainMutation::SetTimePlanStatus { plan_id, status } => {
            workspace.set_time_plan_status(&plan_id, status)?
        }
        DomainMutation::RecordTimeSession {
            title,
            action_id,
            plan_id,
            project_id,
            date,
            start_at,
            end_at,
            duration_minutes,
            precision,
            capture_mode,
            note,
        } => {
            workspace.record_time_session(
                title,
                action_id,
                plan_id,
                project_id,
                date,
                start_at,
                end_at,
                duration_minutes,
                precision,
                capture_mode,
                note,
            )?;
        }
        DomainMutation::StartTimer {
            title,
            action_id,
            plan_id,
            project_id,
            date,
        } => {
            workspace.start_timer(title, action_id, plan_id, project_id, date)?;
        }
        DomainMutation::StopTimer { session_id } => workspace.stop_timer(&session_id)?,
        DomainMutation::FinishActionExecution {
            action_id,
            session_id,
        } => workspace.finish_action_execution(&action_id, session_id.as_deref())?,
        DomainMutation::InitializeFinanceDefaults => workspace.initialize_finance_defaults()?,
        DomainMutation::SaveFinanceAccount {
            account_id,
            name,
            account_type,
            opening_balance_minor,
            active,
        } => {
            workspace.save_finance_account(
                account_id,
                name,
                account_type,
                opening_balance_minor,
                active,
            )?;
        }
        DomainMutation::SaveFinanceCategory {
            category_id,
            name,
            kind,
            active,
        } => {
            workspace.save_finance_category(category_id, name, kind, active)?;
        }
        DomainMutation::SaveProjectBudget {
            budget_id,
            project_id,
            name,
            amount_minor,
            category_id,
            start_date,
            end_date,
            status,
        } => {
            workspace.save_project_budget(
                budget_id,
                project_id,
                name,
                amount_minor,
                category_id,
                start_date,
                end_date,
                status,
            )?;
        }
        DomainMutation::RecordFinanceTransaction {
            transaction_type,
            occurred_at,
            amount_minor,
            account_id,
            target_account_id,
            channel,
            category_id,
            project_id,
            project_budget_id,
            merchant,
            note,
            linked_transaction_id,
        } => {
            workspace.record_finance_transaction(
                transaction_type,
                occurred_at,
                amount_minor,
                account_id,
                target_account_id,
                channel,
                category_id,
                project_id,
                project_budget_id,
                merchant,
                note,
                linked_transaction_id,
            )?;
        }
        DomainMutation::SetFinanceTransactionStatus {
            transaction_id,
            status,
        } => workspace.set_finance_transaction_status(&transaction_id, status)?,
        DomainMutation::InitializeHabitDefaults => workspace.initialize_habit_defaults()?,
        DomainMutation::SaveHabit {
            habit_id,
            name,
            group,
            rule_text,
            frequency_type,
            weekdays,
            weekly_target,
            start_date,
            active,
        } => {
            workspace.save_habit(
                habit_id,
                name,
                group,
                rule_text,
                frequency_type,
                weekdays,
                weekly_target,
                start_date,
                active,
            )?;
        }
        DomainMutation::RecordHabitLog {
            habit_id,
            date,
            status,
            note,
        } => {
            workspace.record_habit_log(&habit_id, date, status, note)?;
        }
        DomainMutation::ClearHabitLog { habit_id, date } => {
            workspace.clear_habit_log(&habit_id, &date)?
        }
        DomainMutation::SetHabitPaused {
            habit_id,
            paused,
            date,
        } => workspace.set_habit_paused(&habit_id, paused, date)?,
        DomainMutation::SaveJournalEntry {
            date,
            mood,
            energy,
            answers,
        } => {
            workspace.save_journal_entry(date, mood, energy, answers)?;
        }
        DomainMutation::SetJournalStatus { date, status } => {
            workspace.set_journal_status(&date, status)?;
        }
        DomainMutation::SaveReviewEntry {
            review_id,
            scope,
            period_start,
            period_end,
            project_id,
            answers,
            source_journal_ids,
            source_note_ids,
            source_card_ids,
        } => {
            workspace.save_review_entry(
                review_id,
                scope,
                period_start,
                period_end,
                project_id,
                answers,
                source_journal_ids,
                source_note_ids,
                source_card_ids,
            )?;
        }
        DomainMutation::SetReviewStatus { review_id, status } => {
            workspace.set_review_status(&review_id, status)?;
        }
        DomainMutation::SaveCreatorContent {
            content_id,
            project_id,
            title,
            series,
            theme,
            stage,
            sequence_no,
            manuscript_note_id,
            material_note_ids,
        } => {
            workspace.save_creator_content(
                content_id,
                project_id,
                title,
                series,
                theme,
                stage,
                sequence_no,
                manuscript_note_id,
                material_note_ids,
            )?;
        }
        DomainMutation::SaveCreatorPublication {
            publication_id,
            content_id,
            platform,
            status,
            title,
            copy,
            tags,
            planned_date,
            published_at,
            url,
        } => {
            workspace.save_creator_publication(
                publication_id,
                content_id,
                platform,
                status,
                title,
                copy,
                tags,
                planned_date,
                published_at,
                url,
            )?;
        }
        DomainMutation::SaveCreatorMetric {
            metric_id,
            publication_id,
            captured_date,
            views,
            likes,
            comments,
            favorites,
            shares,
            followers_gained,
        } => {
            workspace.save_creator_metric(
                metric_id,
                publication_id,
                captured_date,
                views,
                likes,
                comments,
                favorites,
                shares,
                followers_gained,
            )?;
        }
        DomainMutation::SaveCreatorWeeklyReview {
            review_id,
            project_id,
            week_start,
            week_end,
            status,
            answers,
            source_metric_ids,
            next_action_ids,
        } => {
            workspace.save_creator_weekly_review(
                review_id,
                project_id,
                week_start,
                week_end,
                status,
                answers,
                source_metric_ids,
                next_action_ids,
            )?;
        }
        DomainMutation::SaveExamCampaign {
            campaign_id,
            project_id,
            goal_id,
            exam_name,
            exam_date,
            current_phase,
            primary_module,
            status,
        } => {
            workspace.save_exam_campaign(
                campaign_id,
                project_id,
                goal_id,
                exam_name,
                exam_date,
                current_phase,
                primary_module,
                status,
            )?;
        }
        DomainMutation::SaveExamPhasePlan {
            phase_id,
            name,
            status,
            primary_module,
            goal,
            entry_criteria,
            completion_criteria,
            start_date,
            end_date,
        } => {
            workspace.save_exam_phase_plan(
                phase_id,
                name,
                status,
                primary_module,
                goal,
                entry_criteria,
                completion_criteria,
                start_date,
                end_date,
            )?;
        }
        DomainMutation::RecordExamTraining {
            campaign_id,
            date,
            module,
            submodule,
            mode,
            duration_minutes,
            question_count,
            correct_count,
            reviewed_mistake_count,
            bottleneck,
            note_id,
        } => {
            workspace.record_exam_training(
                campaign_id,
                date,
                module,
                submodule,
                mode,
                duration_minutes,
                question_count,
                correct_count,
                reviewed_mistake_count,
                bottleneck,
                note_id,
            )?;
        }
        DomainMutation::SaveExamMistake {
            mistake_id,
            campaign_id,
            training_id,
            module,
            question_ref,
            error_cause,
            correct_method,
            status,
            redo_date,
            note_id,
        } => {
            workspace.save_exam_mistake(
                mistake_id,
                campaign_id,
                training_id,
                module,
                question_ref,
                error_cause,
                correct_method,
                status,
                redo_date,
                note_id,
            )?;
        }
        DomainMutation::SaveExamMockExam {
            mock_exam_id,
            campaign_id,
            name,
            date,
            duration_minutes,
            question_count,
            correct_count,
            score,
            section_summary,
            next_action_ids,
        } => {
            workspace.save_exam_mock_exam(
                mock_exam_id,
                campaign_id,
                name,
                date,
                duration_minutes,
                question_count,
                correct_count,
                score,
                section_summary,
                next_action_ids,
            )?;
        }
        DomainMutation::SaveExamReview {
            review_id,
            campaign_id,
            scope,
            period_start,
            period_end,
            status,
            answers,
            source_training_ids,
            source_mistake_ids,
            source_mock_exam_ids,
            next_action_ids,
        } => {
            workspace.save_exam_review(
                review_id,
                campaign_id,
                scope,
                period_start,
                period_end,
                status,
                answers,
                source_training_ids,
                source_mistake_ids,
                source_mock_exam_ids,
                next_action_ids,
            )?;
        }
        DomainMutation::SaveBeautyProfile {
            profile_id,
            project_id,
            goal_id,
            target_weight_kg,
            current_theme,
            current_stage,
            status,
        } => {
            workspace.save_beauty_profile(
                profile_id,
                project_id,
                goal_id,
                target_weight_kg,
                current_theme,
                current_stage,
                status,
            )?;
        }
        DomainMutation::SaveWeightEntry {
            entry_id,
            profile_id,
            date,
            weight_kg,
            appetite,
            energy,
            note,
        } => {
            workspace.save_weight_entry(
                entry_id, profile_id, date, weight_kg, appetite, energy, note,
            )?;
        }
        DomainMutation::SavePostureItem {
            item_id,
            profile_id,
            name,
            status,
            current_stage,
            plan,
            frequency,
            subjective,
            professional_note,
            assessment_date,
            next_review_date,
        } => {
            workspace.save_posture_item(
                item_id,
                profile_id,
                name,
                status,
                current_stage,
                plan,
                frequency,
                subjective,
                professional_note,
                assessment_date,
                next_review_date,
            )?;
        }
        DomainMutation::RecordBeautyTraining {
            profile_id,
            date,
            kind,
            theme,
            duration_minutes,
            intensity,
            subjective,
            note_id,
        } => {
            workspace.record_beauty_training(
                profile_id,
                date,
                kind,
                theme,
                duration_minutes,
                intensity,
                subjective,
                note_id,
            )?;
        }
        DomainMutation::AddHealthPhotoWithAttachment {
            profile_id,
            date,
            stage,
            view,
            weight_kg,
            observation,
            attachment_id,
            project_id,
            note_id,
            file_name,
            media_type,
            byte_size,
            sha256,
            relative_path,
        } => {
            workspace.add_attachment(
                attachment_id.clone(),
                project_id,
                note_id,
                file_name,
                media_type,
                byte_size,
                sha256,
                relative_path,
            )?;
            workspace.add_health_photo(
                profile_id,
                attachment_id,
                date,
                stage,
                view,
                weight_kg,
                observation,
            )?;
        }
        DomainMutation::SaveBeautyReview {
            review_id,
            profile_id,
            period_start,
            period_end,
            status,
            answers,
            source_weight_entry_ids,
            source_training_ids,
            source_photo_ids,
            next_action_ids,
        } => {
            workspace.save_beauty_review(
                review_id,
                profile_id,
                period_start,
                period_end,
                status,
                answers,
                source_weight_entry_ids,
                source_training_ids,
                source_photo_ids,
                next_action_ids,
            )?;
        }
        DomainMutation::CreateCardCandidate {
            source_journal_id,
            source_prompt_index,
            source_excerpt,
            card_type,
            title,
            content,
        } => {
            workspace.create_card_candidate(
                source_journal_id,
                source_prompt_index,
                source_excerpt,
                card_type,
                title,
                content,
            )?;
        }
        DomainMutation::UpdateCardCandidate {
            candidate_id,
            card_type,
            title,
            content,
        } => {
            workspace.update_card_candidate(&candidate_id, card_type, title, content)?;
        }
        DomainMutation::ReviewCardCandidate {
            candidate_id,
            decision,
            rejection_reason,
        } => {
            workspace.review_card_candidate(&candidate_id, decision, rejection_reason)?;
        }
        DomainMutation::UpdateKnowledgeCard {
            card_id,
            card_type,
            title,
            summary,
            content,
            evidence,
            applicable_scenario,
            boundary,
            status,
        } => {
            workspace.update_knowledge_card(
                &card_id,
                card_type,
                title,
                summary,
                content,
                evidence,
                applicable_scenario,
                boundary,
                status,
            )?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_locked_rejects_business_mutations() {
        let directory = tempfile::tempdir().unwrap();
        ConnectionStore::new(directory.path())
            .compare_and_swap(
                0,
                StorageConnection::MigrationLocked {
                    txid: "tx_1".into(),
                    vault_path: "/tmp/Vault".into(),
                },
            )
            .unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        assert!(matches!(
            store.mutate(
                StoreToken {
                    workspace_revision: 0,
                    generation_sha256: "json:0".into(),
                },
                DomainMutation::CreateProject {
                    name: "不得写入".into(),
                    description: String::new(),
                }
            ),
            Err(StoreError::WriteLocked(state))
                if matches!(*state, StorageConnection::MigrationLocked { .. })
        ));
        assert!(matches!(
            store.load(),
            Err(StoreError::WriteLocked(state))
                if matches!(*state, StorageConnection::MigrationLocked { .. })
        ));
        assert!(matches!(
            store.restore_latest_backup(None),
            Err(StoreError::WriteLocked(state))
                if matches!(*state, StorageConnection::MigrationLocked { .. })
        ));
    }

    #[test]
    fn adapter_preserves_repository_compare_and_swap() {
        let directory = tempfile::tempdir().unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        let initial_loaded = store.load().unwrap();
        assert!(initial_loaded.notices.is_empty());
        let initial = initial_loaded.token;
        let saved = store
            .mutate(
                initial.clone(),
                DomainMutation::CreateProject {
                    name: "第一个项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        assert!(saved.notices.is_empty());
        assert_eq!(saved.snapshot.revision, 1);
        assert_eq!(saved.token.workspace_revision, 1);
        assert!(matches!(
            store.mutate(
                initial,
                DomainMutation::CreateProject {
                    name: "陈旧写入".into(),
                    description: String::new(),
                }
            ),
            Err(StoreError::RevisionConflict {
                expected: 0,
                actual: 1
            })
        ));
        let loaded = store.load().unwrap();
        assert!(loaded.notices.is_empty());
        assert_eq!(loaded.snapshot.revision, 1);
        assert_eq!(loaded.snapshot.projects.len(), 1);
        assert_eq!(loaded.token, saved.token);
    }

    #[test]
    fn backup_restore_preserves_revision_compare_and_swap() {
        let directory = tempfile::tempdir().unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        let initial = store.load().unwrap().token;
        let first = store
            .mutate(
                initial,
                DomainMutation::CreateProject {
                    name: "第一个项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();
        let second = store
            .mutate(
                first.token,
                DomainMutation::CreateProject {
                    name: "第二个项目".into(),
                    description: String::new(),
                },
            )
            .unwrap();

        assert!(matches!(
            store.restore_latest_backup(Some(StoreToken {
                workspace_revision: 1,
                generation_sha256: second.token.generation_sha256.clone(),
            })),
            Err(StoreError::RevisionConflict {
                expected: 1,
                actual: 2
            })
        ));
        let restored = store.restore_latest_backup(Some(second.token)).unwrap();
        assert_eq!(restored.snapshot.revision, 3);
        assert_eq!(restored.token.workspace_revision, 3);
        assert_eq!(restored.snapshot.projects.len(), 1);
    }

    #[test]
    fn same_revision_with_wrong_generation_is_rejected() {
        let directory = tempfile::tempdir().unwrap();
        let store = JsonWorkspaceStore::new(directory.path());
        let actual = store.load().unwrap().token;
        let forged = StoreToken {
            workspace_revision: actual.workspace_revision,
            generation_sha256: "json-sha256:wrong".into(),
        };
        assert!(matches!(
            store.mutate(
                forged,
                DomainMutation::CreateProject {
                    name: "不得写入".into(),
                    description: String::new(),
                }
            ),
            Err(StoreError::GenerationConflict { expected, actual })
                if expected == "json-sha256:wrong" && actual.starts_with("json-sha256:")
        ));
        assert_eq!(store.load().unwrap().snapshot.revision, 0);
    }
}
