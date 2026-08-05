use crate::{
    domain::{
        Action, CardCandidate, Goal, JournalEntry, KnowledgeCard, Note, Project, ReviewEntry,
        WorkspaceSnapshot,
    },
    vault::{decode_markdown, encode_markdown, FileBaseline},
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path};
use yaml_serde::Value as YamlValue;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ManagedSchema {
    Workspace,
    Project,
    Note,
    Goal,
    Action,
    Journal,
    Review,
    CardCandidate,
    KnowledgeCard,
}

impl ManagedSchema {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Workspace => "lifeos.workspace/v1",
            Self::Project => "lifeos.project/v1",
            Self::Note => "lifeos.note/v1",
            Self::Goal => "lifeos.goal/v1",
            Self::Action => "lifeos.action/v1",
            Self::Journal => "lifeos.journal/v1",
            Self::Review => "lifeos.review/v1",
            Self::CardCandidate => "lifeos.card-candidate/v1",
            Self::KnowledgeCard => "lifeos.knowledge-card/v1",
        }
    }

    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "lifeos.workspace/v1" => Ok(Self::Workspace),
            "lifeos.project/v1" => Ok(Self::Project),
            "lifeos.note/v1" => Ok(Self::Note),
            "lifeos.goal/v1" => Ok(Self::Goal),
            "lifeos.action/v1" => Ok(Self::Action),
            "lifeos.journal/v1" => Ok(Self::Journal),
            "lifeos.review/v1" => Ok(Self::Review),
            "lifeos.card-candidate/v1" => Ok(Self::CardCandidate),
            "lifeos.knowledge-card/v1" => Ok(Self::KnowledgeCard),
            _ => Err(format!("未知 LifeOS schema：{value}")),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub enum ManagedEntity<'a> {
    Workspace(&'a WorkspaceSnapshot),
    Project(&'a Project),
    Note {
        workspace_id: &'a str,
        note: &'a Note,
    },
    Goal {
        workspace_id: &'a str,
        goal: &'a Goal,
    },
    Action {
        workspace_id: &'a str,
        action: &'a Action,
    },
    Journal {
        workspace_id: &'a str,
        entry: &'a JournalEntry,
    },
    Review {
        workspace_id: &'a str,
        entry: &'a ReviewEntry,
    },
    CardCandidate {
        workspace_id: &'a str,
        candidate: &'a CardCandidate,
    },
    KnowledgeCard {
        workspace_id: &'a str,
        card: &'a KnowledgeCard,
    },
}

impl ManagedEntity<'_> {
    fn schema(self) -> ManagedSchema {
        match self {
            Self::Workspace(_) => ManagedSchema::Workspace,
            Self::Project(_) => ManagedSchema::Project,
            Self::Note { .. } => ManagedSchema::Note,
            Self::Goal { .. } => ManagedSchema::Goal,
            Self::Action { .. } => ManagedSchema::Action,
            Self::Journal { .. } => ManagedSchema::Journal,
            Self::Review { .. } => ManagedSchema::Review,
            Self::CardCandidate { .. } => ManagedSchema::CardCandidate,
            Self::KnowledgeCard { .. } => ManagedSchema::KnowledgeCard,
        }
    }

    fn lifeos_id(&self) -> &str {
        match self {
            Self::Workspace(item) => &item.id,
            Self::Project(item) => &item.id,
            Self::Note { note, .. } => &note.id,
            Self::Goal { goal, .. } => &goal.id,
            Self::Action { action, .. } => &action.id,
            Self::Journal { entry, .. } => &entry.id,
            Self::Review { entry, .. } => &entry.id,
            Self::CardCandidate { candidate, .. } => &candidate.id,
            Self::KnowledgeCard { card, .. } => &card.id,
        }
    }
}

/// Parsed representation of one LifeOS-managed Markdown document.
///
/// `fields` deliberately retains every safe YAML value, including fields LifeOS
/// does not understand. `original_content` is kept so a read-only round trip is
/// byte-for-byte identical.
#[derive(Debug, Clone)]
pub struct ManagedDocument {
    pub relative_path: String,
    pub schema: ManagedSchema,
    pub lifeos_id: String,
    pub fields: BTreeMap<String, YamlValue>,
    pub body: String,
    pub sha256: String,
    pub revision: u64,
    original_content: String,
}

impl ManagedDocument {
    pub fn from_baseline(baseline: &FileBaseline) -> Result<Self, String> {
        let document = Self::from_markdown(&baseline.relative_path, &baseline.content)?;
        if document.sha256 != baseline.sha256 {
            return Err("FileBaseline 内容哈希与 sha256 不一致".into());
        }
        if document.revision != baseline.revision {
            return Err("FileBaseline 内容 revision 与基线 revision 不一致".into());
        }
        Ok(document)
    }

    pub fn from_markdown(relative_path: &str, content: &str) -> Result<Self, String> {
        validate_relative_markdown_path(relative_path)?;
        let (fields, body) = decode_markdown(content)?;
        let schema = ManagedSchema::parse(&string_field(&fields, "lifeos_schema")?)?;
        let lifeos_id = string_field(&fields, "lifeos_id")?;
        validate_stable_id(&lifeos_id)?;
        let revision = u64_field(&fields, "revision")?;
        Ok(Self {
            relative_path: relative_path.into(),
            schema,
            lifeos_id,
            fields,
            body,
            sha256: sha256(content.as_bytes()),
            revision,
            original_content: content.into(),
        })
    }

    pub fn new(
        relative_path: &str,
        snapshot: &WorkspaceSnapshot,
        entity: ManagedEntity<'_>,
    ) -> Result<Self, String> {
        snapshot.validate()?;
        validate_relative_markdown_path(relative_path)?;
        validate_stable_id(entity.lifeos_id())?;
        require_entity_in_snapshot(snapshot, entity)?;
        let mut fields = BTreeMap::new();
        put(&mut fields, "lifeos_schema", entity.schema().as_str())?;
        put(&mut fields, "lifeos_id", entity.lifeos_id())?;
        put(&mut fields, "revision", snapshot.revision)?;
        let body = fill_new_fields(&mut fields, entity)?;
        let content = encode_markdown(&fields, &body)?;
        Self::from_markdown(relative_path, &content)
    }

    /// Returns the exact original bytes represented as UTF-8 when no patch is applied.
    pub fn original_content(&self) -> &str {
        &self.original_content
    }

    /// Builds a pending replacement without changing the baseline path or unknown YAML fields.
    pub fn patch(&self, entity: ManagedEntity<'_>) -> Result<String, String> {
        if entity.schema() != self.schema {
            return Err("调用者对象类型与文档 schema 不一致".into());
        }
        if entity.lifeos_id() != self.lifeos_id {
            return Err("调用者不能修改 lifeos_id".into());
        }
        let mut fields = self.fields.clone();
        assert_relation_identity(&fields, entity)?;
        let body = fill_patch_fields(&mut fields, &self.body, entity)?;
        put(
            &mut fields,
            "revision",
            self.revision.checked_add(1).ok_or("文件 revision 溢出")?,
        )?;
        encode_markdown(&fields, &body)
    }
}

fn require_entity_in_snapshot(
    snapshot: &WorkspaceSnapshot,
    entity: ManagedEntity<'_>,
) -> Result<(), String> {
    let matches = match entity {
        ManagedEntity::Workspace(item) => json_equal(item, snapshot)?,
        ManagedEntity::Project(item) => match snapshot
            .projects
            .iter()
            .find(|candidate| candidate.id == item.id)
        {
            Some(candidate) => json_equal(candidate, item)?,
            None => false,
        },
        ManagedEntity::Note { workspace_id, note } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .notes
                    .iter()
                    .find(|candidate| candidate.id == note.id)
                {
                    Some(candidate) => json_equal(candidate, note)?,
                    None => false,
                }
            }
        }
        ManagedEntity::Goal { workspace_id, goal } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .goals
                    .iter()
                    .find(|candidate| candidate.id == goal.id)
                {
                    Some(candidate) => json_equal(candidate, goal)?,
                    None => false,
                }
            }
        }
        ManagedEntity::Action {
            workspace_id,
            action,
        } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .actions
                    .iter()
                    .find(|candidate| candidate.id == action.id)
                {
                    Some(candidate) => json_equal(candidate, action)?,
                    None => false,
                }
            }
        }
        ManagedEntity::Journal {
            workspace_id,
            entry,
        } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .journal_entries
                    .iter()
                    .find(|candidate| candidate.id == entry.id)
                {
                    Some(candidate) => json_equal(candidate, entry)?,
                    None => false,
                }
            }
        }
        ManagedEntity::Review {
            workspace_id,
            entry,
        } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .review_entries
                    .iter()
                    .find(|candidate| candidate.id == entry.id)
                {
                    Some(candidate) => json_equal(candidate, entry)?,
                    None => false,
                }
            }
        }
        ManagedEntity::CardCandidate {
            workspace_id,
            candidate,
        } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .card_candidates
                    .iter()
                    .find(|item| item.id == candidate.id)
                {
                    Some(item) => json_equal(item, candidate)?,
                    None => false,
                }
            }
        }
        ManagedEntity::KnowledgeCard { workspace_id, card } => {
            if workspace_id != snapshot.id {
                false
            } else {
                match snapshot
                    .knowledge_cards
                    .iter()
                    .find(|item| item.id == card.id)
                {
                    Some(item) => json_equal(item, card)?,
                    None => false,
                }
            }
        }
    };
    if matches {
        Ok(())
    } else {
        Err("新文件对象必须完整存在于指定 WorkspaceSnapshot，且 workspace_id 必须匹配".into())
    }
}

fn json_equal<T: Serialize>(left: &T, right: &T) -> Result<bool, String> {
    let left = serde_json::to_value(left).map_err(|error| format!("无法校验快照对象：{error}"))?;
    let right =
        serde_json::to_value(right).map_err(|error| format!("无法校验快照对象：{error}"))?;
    Ok(left == right)
}

fn fill_new_fields(
    fields: &mut BTreeMap<String, YamlValue>,
    entity: ManagedEntity<'_>,
) -> Result<String, String> {
    match entity {
        ManagedEntity::Workspace(item) => {
            put(fields, "name", &item.name)?;
            put(fields, "workflows", &item.workflows)?;
            put(fields, "time_plans", &item.time_plans)?;
            put(fields, "time_sessions", &item.time_sessions)?;
            put(fields, "finance_accounts", &item.finance_accounts)?;
            put(fields, "finance_categories", &item.finance_categories)?;
            put(fields, "project_budgets", &item.project_budgets)?;
            put(fields, "finance_transactions", &item.finance_transactions)?;
            put(fields, "habits", &item.habits)?;
            put(fields, "habit_logs", &item.habit_logs)?;
            put(fields, "habit_pauses", &item.habit_pauses)?;
            put(fields, "creator_contents", &item.creator_contents)?;
            put(fields, "creator_publications", &item.creator_publications)?;
            put(fields, "creator_metrics", &item.creator_metrics)?;
            put(
                fields,
                "creator_weekly_reviews",
                &item.creator_weekly_reviews,
            )?;
            put(fields, "exam_campaigns", &item.exam_campaigns)?;
            put(fields, "exam_phase_plans", &item.exam_phase_plans)?;
            put(fields, "exam_trainings", &item.exam_trainings)?;
            put(fields, "exam_mistakes", &item.exam_mistakes)?;
            put(fields, "exam_mock_exams", &item.exam_mock_exams)?;
            put(fields, "exam_reviews", &item.exam_reviews)?;
            put(fields, "beauty_profiles", &item.beauty_profiles)?;
            put(fields, "weight_entries", &item.weight_entries)?;
            put(fields, "posture_items", &item.posture_items)?;
            put(fields, "beauty_trainings", &item.beauty_trainings)?;
            put(fields, "health_photos", &item.health_photos)?;
            put(fields, "beauty_reviews", &item.beauty_reviews)?;
            put(fields, "attachments", &item.attachments)?;
            put(fields, "created_at", &item.created_at)?;
            put(fields, "updated_at", &item.updated_at)?;
            Ok("LifeOS 工作区\n".into())
        }
        ManagedEntity::Project(item) => {
            put(fields, "workspace_id", &item.workspace_id)?;
            put(fields, "name", &item.name)?;
            put(fields, "status", &item.status)?;
            put(fields, "workflow_id", &item.workflow_id)?;
            put(fields, "current_stage_id", &item.current_stage_id)?;
            put(fields, "created_at", &item.created_at)?;
            put(fields, "updated_at", &item.updated_at)?;
            Ok(item.description.clone())
        }
        ManagedEntity::Note { workspace_id, note } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "project_id", &note.project_id)?;
            put(fields, "parent_id", &note.parent_id)?;
            put(fields, "kind", &note.kind)?;
            put(fields, "title", &note.title)?;
            put(fields, "sort_order", note.sort_order)?;
            put(fields, "created_at", &note.created_at)?;
            put(fields, "updated_at", &note.updated_at)?;
            Ok(note.content.clone())
        }
        ManagedEntity::Goal { workspace_id, goal } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "project_id", &goal.project_id)?;
            put(fields, "title", &goal.title)?;
            put(fields, "type", &goal.r#type)?;
            put(fields, "status", &goal.status)?;
            put(fields, "current_value", goal.current_value)?;
            put(fields, "target_value", goal.target_value)?;
            put(fields, "unit", &goal.unit)?;
            put(fields, "deadline", &goal.deadline)?;
            put(fields, "source_note_ids", &goal.source_note_ids)?;
            put(fields, "created_at", &goal.created_at)?;
            put(fields, "updated_at", &goal.updated_at)?;
            Ok(String::new())
        }
        ManagedEntity::Action {
            workspace_id,
            action,
        } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "project_id", &action.project_id)?;
            put(fields, "goal_id", &action.goal_id)?;
            put(fields, "title", &action.title)?;
            put(fields, "status", &action.status)?;
            put(fields, "priority", &action.priority)?;
            put(fields, "planned_date", &action.planned_date)?;
            put(fields, "core_rank", action.core_rank)?;
            put(fields, "completed_at", &action.completed_at)?;
            put(fields, "source_note_ids", &action.source_note_ids)?;
            put(fields, "created_at", &action.created_at)?;
            put(fields, "updated_at", &action.updated_at)?;
            Ok(String::new())
        }
        ManagedEntity::Journal {
            workspace_id,
            entry,
        } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "title", format!("{} 日记", entry.date))?;
            put(fields, "date", &entry.date)?;
            put(fields, "mood", entry.mood)?;
            put(fields, "energy", entry.energy)?;
            put(fields, "prompt_version", &entry.prompt_version)?;
            put(fields, "status", &entry.status)?;
            put(fields, "created_at", &entry.created_at)?;
            put(fields, "updated_at", &entry.updated_at)?;
            Ok(journal_body(&entry.answers))
        }
        ManagedEntity::Review {
            workspace_id,
            entry,
        } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "title", review_title(entry))?;
            put(fields, "scope", &entry.scope)?;
            put(fields, "period_start", &entry.period_start)?;
            put(fields, "period_end", &entry.period_end)?;
            put(fields, "project_id", &entry.project_id)?;
            put(fields, "prompt_version", &entry.prompt_version)?;
            put(fields, "status", &entry.status)?;
            put(fields, "source_journal_ids", &entry.source_journal_ids)?;
            put(fields, "source_note_ids", &entry.source_note_ids)?;
            put(fields, "source_card_ids", &entry.source_card_ids)?;
            put(fields, "created_at", &entry.created_at)?;
            put(fields, "updated_at", &entry.updated_at)?;
            Ok(review_body(&entry.answers))
        }
        ManagedEntity::CardCandidate {
            workspace_id,
            candidate,
        } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "source_journal_id", &candidate.source_journal_id)?;
            put(fields, "source_prompt_index", candidate.source_prompt_index)?;
            put(fields, "source_excerpt", &candidate.source_excerpt)?;
            put(fields, "type", &candidate.r#type)?;
            put(fields, "title", &candidate.title)?;
            put(fields, "status", &candidate.status)?;
            put(fields, "rejection_reason", &candidate.rejection_reason)?;
            put(fields, "formal_card_id", &candidate.formal_card_id)?;
            put(fields, "reviewed_at", &candidate.reviewed_at)?;
            put(fields, "created_at", &candidate.created_at)?;
            put(fields, "updated_at", &candidate.updated_at)?;
            Ok(candidate.content.clone())
        }
        ManagedEntity::KnowledgeCard { workspace_id, card } => {
            put(fields, "workspace_id", workspace_id)?;
            put(fields, "type", &card.r#type)?;
            put(fields, "title", &card.title)?;
            put(fields, "summary", &card.summary)?;
            put(fields, "source_candidate_id", &card.source_candidate_id)?;
            put(fields, "source_journal_id", &card.source_journal_id)?;
            put(fields, "source_excerpt", &card.source_excerpt)?;
            put(fields, "evidence", &card.evidence)?;
            put(fields, "applicable_scenario", &card.applicable_scenario)?;
            put(fields, "boundary", &card.boundary)?;
            put(fields, "status", &card.status)?;
            put(fields, "created_at", &card.created_at)?;
            put(fields, "updated_at", &card.updated_at)?;
            Ok(card.content.clone())
        }
    }
}

fn fill_patch_fields(
    fields: &mut BTreeMap<String, YamlValue>,
    original_body: &str,
    entity: ManagedEntity<'_>,
) -> Result<String, String> {
    match entity {
        ManagedEntity::Workspace(item) => {
            put(fields, "name", &item.name)?;
            put(fields, "workflows", &item.workflows)?;
            put(fields, "time_plans", &item.time_plans)?;
            put(fields, "time_sessions", &item.time_sessions)?;
            put(fields, "finance_accounts", &item.finance_accounts)?;
            put(fields, "finance_categories", &item.finance_categories)?;
            put(fields, "project_budgets", &item.project_budgets)?;
            put(fields, "finance_transactions", &item.finance_transactions)?;
            put(fields, "habits", &item.habits)?;
            put(fields, "habit_logs", &item.habit_logs)?;
            put(fields, "habit_pauses", &item.habit_pauses)?;
            put(fields, "creator_contents", &item.creator_contents)?;
            put(fields, "creator_publications", &item.creator_publications)?;
            put(fields, "creator_metrics", &item.creator_metrics)?;
            put(
                fields,
                "creator_weekly_reviews",
                &item.creator_weekly_reviews,
            )?;
            put(fields, "exam_campaigns", &item.exam_campaigns)?;
            put(fields, "exam_phase_plans", &item.exam_phase_plans)?;
            put(fields, "exam_trainings", &item.exam_trainings)?;
            put(fields, "exam_mistakes", &item.exam_mistakes)?;
            put(fields, "exam_mock_exams", &item.exam_mock_exams)?;
            put(fields, "exam_reviews", &item.exam_reviews)?;
            put(fields, "beauty_profiles", &item.beauty_profiles)?;
            put(fields, "weight_entries", &item.weight_entries)?;
            put(fields, "posture_items", &item.posture_items)?;
            put(fields, "beauty_trainings", &item.beauty_trainings)?;
            put(fields, "health_photos", &item.health_photos)?;
            put(fields, "beauty_reviews", &item.beauty_reviews)?;
            put(fields, "attachments", &item.attachments)?;
            put(fields, "updated_at", &item.updated_at)?;
            Ok(original_body.into())
        }
        ManagedEntity::Project(item) => {
            put(fields, "name", &item.name)?;
            put(fields, "status", &item.status)?;
            put(fields, "workflow_id", &item.workflow_id)?;
            put(fields, "current_stage_id", &item.current_stage_id)?;
            put(fields, "updated_at", &item.updated_at)?;
            Ok(item.description.clone())
        }
        ManagedEntity::Note { note, .. } => {
            put(fields, "title", &note.title)?;
            put(fields, "sort_order", note.sort_order)?;
            put(fields, "updated_at", &note.updated_at)?;
            Ok(note.content.clone())
        }
        ManagedEntity::Goal { goal, .. } => {
            put(fields, "title", &goal.title)?;
            put(fields, "status", &goal.status)?;
            put(fields, "current_value", goal.current_value)?;
            put(fields, "target_value", goal.target_value)?;
            put(fields, "unit", &goal.unit)?;
            put(fields, "deadline", &goal.deadline)?;
            put(fields, "source_note_ids", &goal.source_note_ids)?;
            put(fields, "updated_at", &goal.updated_at)?;
            Ok(original_body.into())
        }
        ManagedEntity::Action { action, .. } => {
            put(fields, "title", &action.title)?;
            put(fields, "status", &action.status)?;
            put(fields, "priority", &action.priority)?;
            put(fields, "planned_date", &action.planned_date)?;
            put(fields, "core_rank", action.core_rank)?;
            put(fields, "completed_at", &action.completed_at)?;
            put(fields, "source_note_ids", &action.source_note_ids)?;
            put(fields, "updated_at", &action.updated_at)?;
            Ok(original_body.into())
        }
        ManagedEntity::Journal { entry, .. } => {
            put(fields, "title", format!("{} 日记", entry.date))?;
            put(fields, "mood", entry.mood)?;
            put(fields, "energy", entry.energy)?;
            put(fields, "status", &entry.status)?;
            put(fields, "updated_at", &entry.updated_at)?;
            Ok(journal_body(&entry.answers))
        }
        ManagedEntity::Review { entry, .. } => {
            put(fields, "title", review_title(entry))?;
            put(fields, "status", &entry.status)?;
            put(fields, "source_journal_ids", &entry.source_journal_ids)?;
            put(fields, "source_note_ids", &entry.source_note_ids)?;
            put(fields, "source_card_ids", &entry.source_card_ids)?;
            put(fields, "updated_at", &entry.updated_at)?;
            Ok(review_body(&entry.answers))
        }
        ManagedEntity::CardCandidate { candidate, .. } => {
            put(fields, "type", &candidate.r#type)?;
            put(fields, "title", &candidate.title)?;
            put(fields, "status", &candidate.status)?;
            put(fields, "rejection_reason", &candidate.rejection_reason)?;
            put(fields, "formal_card_id", &candidate.formal_card_id)?;
            put(fields, "reviewed_at", &candidate.reviewed_at)?;
            put(fields, "updated_at", &candidate.updated_at)?;
            Ok(candidate.content.clone())
        }
        ManagedEntity::KnowledgeCard { card, .. } => {
            put(fields, "type", &card.r#type)?;
            put(fields, "title", &card.title)?;
            put(fields, "summary", &card.summary)?;
            put(fields, "evidence", &card.evidence)?;
            put(fields, "applicable_scenario", &card.applicable_scenario)?;
            put(fields, "boundary", &card.boundary)?;
            put(fields, "status", &card.status)?;
            put(fields, "updated_at", &card.updated_at)?;
            Ok(card.content.clone())
        }
    }
}

fn assert_relation_identity(
    fields: &BTreeMap<String, YamlValue>,
    entity: ManagedEntity<'_>,
) -> Result<(), String> {
    let expected: Vec<(&str, YamlValue)> = match entity {
        ManagedEntity::Workspace(_) => Vec::new(),
        ManagedEntity::Project(item) => vec![("workspace_id", yaml(&item.workspace_id)?)],
        ManagedEntity::Note { workspace_id, note } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("project_id", yaml(&note.project_id)?),
            ("parent_id", yaml(&note.parent_id)?),
            ("kind", yaml(&note.kind)?),
        ],
        ManagedEntity::Goal { workspace_id, goal } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("project_id", yaml(&goal.project_id)?),
            ("type", yaml(&goal.r#type)?),
        ],
        ManagedEntity::Action {
            workspace_id,
            action,
        } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("project_id", yaml(&action.project_id)?),
            ("goal_id", yaml(&action.goal_id)?),
        ],
        ManagedEntity::Journal {
            workspace_id,
            entry,
        } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("date", yaml(&entry.date)?),
            ("prompt_version", yaml(&entry.prompt_version)?),
        ],
        ManagedEntity::Review {
            workspace_id,
            entry,
        } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("scope", yaml(&entry.scope)?),
            ("period_start", yaml(&entry.period_start)?),
            ("period_end", yaml(&entry.period_end)?),
            ("project_id", yaml(&entry.project_id)?),
            ("prompt_version", yaml(&entry.prompt_version)?),
        ],
        ManagedEntity::CardCandidate {
            workspace_id,
            candidate,
        } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("source_journal_id", yaml(&candidate.source_journal_id)?),
            ("source_prompt_index", yaml(candidate.source_prompt_index)?),
            ("source_excerpt", yaml(&candidate.source_excerpt)?),
        ],
        ManagedEntity::KnowledgeCard { workspace_id, card } => vec![
            ("workspace_id", yaml(workspace_id)?),
            ("type", yaml(&card.r#type)?),
            ("source_candidate_id", yaml(&card.source_candidate_id)?),
            ("source_journal_id", yaml(&card.source_journal_id)?),
            ("source_excerpt", yaml(&card.source_excerpt)?),
        ],
    };
    for (key, value) in expected {
        if fields.get(key) != Some(&value) {
            return Err(format!("调用者不能修改身份或关系字段 {key}"));
        }
    }
    Ok(())
}

const JOURNAL_PROMPTS: [&str; 7] = [
    "今天发生了什么？",
    "今天的情绪、能量和身体感受如何？",
    "今天最值得肯定的一件事是什么？",
    "什么事情让我卡住或被触发？我真正需要的是什么？",
    "今天有什么反思、收获，或者想分享的观点？",
    "明天最重要的调整是什么？",
    "自由书写。",
];

fn journal_body(answers: &[String]) -> String {
    JOURNAL_PROMPTS
        .iter()
        .zip(answers)
        .map(|(prompt, answer)| format!("## {prompt}\n\n{answer}"))
        .collect::<Vec<_>>()
        .join("\n\n")
}

const REVIEW_PROMPTS: [&str; 4] = [
    "这个周期最重要的进展是什么？",
    "哪些结果没有达到预期，原因是什么？",
    "哪些做法值得保留，哪些需要停止？",
    "下一个周期最重要的调整是什么？",
];

fn review_body(answers: &[String]) -> String {
    REVIEW_PROMPTS
        .iter()
        .zip(answers)
        .map(|(prompt, answer)| format!("## {prompt}\n\n{answer}"))
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn review_title(entry: &ReviewEntry) -> String {
    match &entry.project_id {
        Some(project_id) => format!("{} 项目复盘 · {}", &entry.period_start[..7], project_id),
        None => format!("{} 月度复盘", &entry.period_start[..7]),
    }
}

fn put<T: Serialize>(
    fields: &mut BTreeMap<String, YamlValue>,
    key: &str,
    value: T,
) -> Result<(), String> {
    fields.insert(key.into(), yaml(value)?);
    Ok(())
}

fn yaml<T: Serialize>(value: T) -> Result<YamlValue, String> {
    yaml_serde::to_value(value).map_err(|error| format!("无法生成 YAML 字段：{error}"))
}

fn string_field(fields: &BTreeMap<String, YamlValue>, key: &str) -> Result<String, String> {
    yaml_serde::from_value(
        fields
            .get(key)
            .ok_or_else(|| format!("缺少 YAML 字段 {key}"))?
            .clone(),
    )
    .map_err(|_| format!("YAML 字段 {key} 必须是字符串"))
}

fn u64_field(fields: &BTreeMap<String, YamlValue>, key: &str) -> Result<u64, String> {
    yaml_serde::from_value(
        fields
            .get(key)
            .ok_or_else(|| format!("缺少 YAML 字段 {key}"))?
            .clone(),
    )
    .map_err(|_| format!("YAML 字段 {key} 必须是非负整数"))
}

fn sha256(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn validate_relative_markdown_path(value: &str) -> Result<(), String> {
    let path = Path::new(value);
    if value.trim().is_empty()
        || path.is_absolute()
        || path.extension().and_then(|part| part.to_str()) != Some("md")
        || path.components().any(|part| {
            matches!(
                part,
                std::path::Component::ParentDir
                    | std::path::Component::RootDir
                    | std::path::Component::Prefix(_)
            )
        })
    {
        return Err("受管文档必须使用安全的相对 Markdown 路径".into());
    }
    Ok(())
}

fn validate_stable_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || !id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
    {
        Err(format!("LifeOS ID 不能安全用于文件名：{id}"))
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const STAMP: &str = "2026-08-03T00:00:00+00:00";

    fn project() -> Project {
        Project {
            id: "prj_1".into(),
            workspace_id: "ws_1".into(),
            name: "项目".into(),
            description: "项目说明".into(),
            status: "active".into(),
            workflow_id: None,
            current_stage_id: None,
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        }
    }

    fn note() -> Note {
        Note {
            id: "note_1".into(),
            project_id: "prj_1".into(),
            parent_id: None,
            kind: "document".into(),
            title: "笔记".into(),
            content: "原正文".into(),
            sort_order: 0,
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        }
    }

    fn goal() -> Goal {
        Goal {
            id: "goal_1".into(),
            project_id: "prj_1".into(),
            title: "目标".into(),
            r#type: "numeric".into(),
            status: "active".into(),
            current_value: Some(1.0),
            target_value: Some(10.0),
            unit: Some("次".into()),
            deadline: None,
            source_note_ids: vec!["note_1".into()],
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        }
    }

    fn action() -> Action {
        Action {
            id: "act_1".into(),
            project_id: "prj_1".into(),
            goal_id: Some("goal_1".into()),
            title: "行动".into(),
            status: "inbox".into(),
            priority: "normal".into(),
            planned_date: None,
            core_rank: None,
            completed_at: None,
            source_note_ids: vec!["note_1".into()],
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        }
    }

    fn snapshot() -> WorkspaceSnapshot {
        WorkspaceSnapshot {
            schema_version: 1,
            id: "ws_1".into(),
            name: "工作区".into(),
            revision: 7,
            projects: vec![project()],
            notes: vec![note()],
            goals: vec![goal()],
            actions: vec![action()],
            workflows: vec![],
            time_plans: vec![],
            time_sessions: vec![],
            finance_accounts: vec![],
            finance_categories: vec![],
            project_budgets: vec![],
            finance_transactions: vec![],
            habits: vec![],
            habit_logs: vec![],
            habit_pauses: vec![],
            journal_entries: vec![],
            review_entries: vec![],
            creator_contents: vec![],
            creator_publications: vec![],
            creator_metrics: vec![],
            creator_weekly_reviews: vec![],
            exam_campaigns: vec![],
            exam_phase_plans: vec![],
            exam_trainings: vec![],
            exam_mistakes: vec![],
            exam_mock_exams: vec![],
            exam_reviews: vec![],
            beauty_profiles: vec![],
            weight_entries: vec![],
            posture_items: vec![],
            beauty_trainings: vec![],
            health_photos: vec![],
            beauty_reviews: vec![],
            card_candidates: vec![],
            knowledge_cards: vec![],
            attachments: vec![],
            created_at: STAMP.into(),
            updated_at: STAMP.into(),
        }
    }

    #[test]
    fn preserves_unknown_nested_yaml_semantics_and_increments_revision_once() {
        let snapshot = snapshot();
        let base = ManagedDocument::new(
            "02-项目/项目.md",
            &snapshot,
            ManagedEntity::Project(&snapshot.projects[0]),
        )
        .unwrap();
        let (mut fields, body) = decode_markdown(base.original_content()).unwrap();
        fields.insert(
            "plugin_data".into(),
            yaml_serde::from_str("nested:\n  enabled: true\n  labels: [alpha, beta]").unwrap(),
        );
        let input = encode_markdown(&fields, &body).unwrap();
        let document = ManagedDocument::from_markdown("02-项目/项目.md", &input).unwrap();
        let mut changed = project();
        changed.name = "新标题".into();
        let pending = document.patch(ManagedEntity::Project(&changed)).unwrap();
        let reparsed = ManagedDocument::from_markdown("02-项目/项目.md", &pending).unwrap();

        assert_eq!(reparsed.revision, 8);
        assert_eq!(
            reparsed.fields.get("plugin_data"),
            document.fields.get("plugin_data")
        );
        assert_eq!(reparsed.relative_path, document.relative_path);
    }

    #[test]
    fn goal_and_action_manual_bodies_are_never_overwritten() {
        let snapshot = snapshot();
        let manual = "人工正文\n\n- 不应被覆盖\n";
        {
            let path = "目标.md";
            let created = ManagedDocument::new(
                path,
                &snapshot,
                ManagedEntity::Goal {
                    workspace_id: &snapshot.id,
                    goal: &snapshot.goals[0],
                },
            )
            .unwrap();
            let (fields, _) = decode_markdown(created.original_content()).unwrap();
            let input = encode_markdown(&fields, manual).unwrap();
            let parsed = ManagedDocument::from_markdown(path, &input).unwrap();
            let mut item = snapshot.goals[0].clone();
            item.title = "新目标".into();
            let pending = parsed
                .patch(ManagedEntity::Goal {
                    workspace_id: &snapshot.id,
                    goal: &item,
                })
                .unwrap();
            assert_eq!(decode_markdown(&pending).unwrap().1, manual);
        }
        {
            let path = "行动.md";
            let created = ManagedDocument::new(
                path,
                &snapshot,
                ManagedEntity::Action {
                    workspace_id: &snapshot.id,
                    action: &snapshot.actions[0],
                },
            )
            .unwrap();
            let (fields, _) = decode_markdown(created.original_content()).unwrap();
            let input = encode_markdown(&fields, manual).unwrap();
            let parsed = ManagedDocument::from_markdown(path, &input).unwrap();
            let mut item = snapshot.actions[0].clone();
            item.title = "新行动".into();
            let pending = parsed
                .patch(ManagedEntity::Action {
                    workspace_id: &snapshot.id,
                    action: &item,
                })
                .unwrap();
            assert_eq!(decode_markdown(&pending).unwrap().1, manual);
        }
    }

    #[test]
    fn note_patch_updates_owned_body_but_rejects_identity_changes() {
        let snapshot = snapshot();
        let original = snapshot.notes[0].clone();
        let document = ManagedDocument::new(
            "笔记.md",
            &snapshot,
            ManagedEntity::Note {
                workspace_id: &snapshot.id,
                note: &original,
            },
        )
        .unwrap();
        let mut changed = original.clone();
        changed.title = "新笔记".into();
        changed.content = "新正文".into();
        let pending = document
            .patch(ManagedEntity::Note {
                workspace_id: "ws_1",
                note: &changed,
            })
            .unwrap();
        assert_eq!(decode_markdown(&pending).unwrap().1, "新正文");

        changed.id = "note_other".into();
        assert!(document
            .patch(ManagedEntity::Note {
                workspace_id: "ws_1",
                note: &changed,
            })
            .unwrap_err()
            .contains("lifeos_id"));
        changed.id = "note_1".into();
        changed.project_id = "prj_other".into();
        assert!(document
            .patch(ManagedEntity::Note {
                workspace_id: "ws_1",
                note: &changed,
            })
            .unwrap_err()
            .contains("project_id"));
    }

    #[test]
    fn unmodified_document_returns_original_bytes_and_invalid_yaml_is_rejected() {
        let input = "---\n# 保留原排版\nlifeos_schema: lifeos.note/v1\nlifeos_id: note_1\nworkspace_id: ws_1\nproject_id: prj_1\nparent_id: null\nkind: document\ntitle: 笔记\nsort_order: 0\nrevision: 1\ncreated_at: 2026-08-03T00:00:00+00:00\nupdated_at: 2026-08-03T00:00:00+00:00\ncustom: {z: 1, a: 2}\n---\n正文末尾无换行";
        let document = ManagedDocument::from_markdown("笔记.md", input).unwrap();
        assert_eq!(document.original_content().as_bytes(), input.as_bytes());
        assert_eq!(document.sha256, sha256(input.as_bytes()));
        assert!(ManagedDocument::from_markdown(
            "笔记.md",
            "---\nlifeos_schema: lifeos.note/v1\nlifeos_id: note_1\nrevision: [\n---\n"
        )
        .unwrap_err()
        .contains("YAML 损坏"));
    }

    #[test]
    fn new_document_supports_all_managed_schemas() {
        let workspace = snapshot();
        let cases = [
            ManagedDocument::new(
                "workspace.md",
                &workspace,
                ManagedEntity::Workspace(&workspace),
            )
            .unwrap(),
            ManagedDocument::new(
                "project.md",
                &workspace,
                ManagedEntity::Project(&workspace.projects[0]),
            )
            .unwrap(),
            ManagedDocument::new(
                "note.md",
                &workspace,
                ManagedEntity::Note {
                    workspace_id: &workspace.id,
                    note: &workspace.notes[0],
                },
            )
            .unwrap(),
            ManagedDocument::new(
                "goal.md",
                &workspace,
                ManagedEntity::Goal {
                    workspace_id: &workspace.id,
                    goal: &workspace.goals[0],
                },
            )
            .unwrap(),
            ManagedDocument::new(
                "action.md",
                &workspace,
                ManagedEntity::Action {
                    workspace_id: &workspace.id,
                    action: &workspace.actions[0],
                },
            )
            .unwrap(),
        ];
        assert_eq!(
            cases.iter().map(|item| item.schema).collect::<Vec<_>>(),
            vec![
                ManagedSchema::Workspace,
                ManagedSchema::Project,
                ManagedSchema::Note,
                ManagedSchema::Goal,
                ManagedSchema::Action,
            ]
        );
        assert!(cases
            .iter()
            .all(|document| document.revision == workspace.revision));
    }

    #[test]
    fn new_document_rejects_forged_entity_workspace_and_unsafe_id() {
        let workspace = snapshot();
        let mut forged = workspace.projects[0].clone();
        forged.name = "不属于快照的值".into();
        assert!(
            ManagedDocument::new("project.md", &workspace, ManagedEntity::Project(&forged))
                .unwrap_err()
                .contains("完整存在")
        );

        assert!(ManagedDocument::new(
            "note.md",
            &workspace,
            ManagedEntity::Note {
                workspace_id: "ws_other",
                note: &workspace.notes[0],
            }
        )
        .unwrap_err()
        .contains("workspace_id"));

        let mut unsafe_workspace = workspace.clone();
        unsafe_workspace.id = "ws/unsafe".into();
        for project in &mut unsafe_workspace.projects {
            project.workspace_id = unsafe_workspace.id.clone();
        }
        assert!(ManagedDocument::new(
            "workspace.md",
            &unsafe_workspace,
            ManagedEntity::Workspace(&unsafe_workspace)
        )
        .unwrap_err()
        .contains("安全用于文件名"));
    }
}
