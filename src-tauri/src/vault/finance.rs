//! Validate the optional account and budgeting metadata kept in the settings shard.
//! Do not include balances, account labels or payment details in diagnostics.
use chrono::{DateTime, NaiveDate};
use serde_json::Value;
use std::collections::HashSet;

const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

fn items<'a>(v: &'a Value, key: &str) -> Result<&'a [Value], String> {
    match v.get(key) {
        None => Ok(&[]),
        Some(Value::Array(rows)) => Ok(rows),
        _ => Err(format!("财务配置 {key} 应为列表")),
    }
}

fn text<'a>(v: &'a Value, key: &str) -> Result<&'a str, String> {
    v[key]
        .as_str()
        .ok_or_else(|| format!("财务字段 {key} 应为文字"))
}

fn required<'a>(v: &'a Value, key: &str) -> Result<&'a str, String> {
    let s = text(v, key)?;
    if s.trim().is_empty() {
        return Err(format!("财务字段 {key} 不能为空"));
    }
    Ok(s)
}

fn flag(v: &Value, key: &str) -> Result<(), String> {
    if !v[key].is_boolean() {
        return Err(format!("财务字段 {key} 应为布尔值"));
    }
    Ok(())
}

fn amount(v: &Value, key: &str, zero_allowed: bool) -> Result<(), String> {
    let valid = v[key]
        .as_u64()
        .is_some_and(|n| n <= MAX_SAFE_INTEGER && (zero_allowed || n > 0));
    if !valid {
        let rule = if zero_allowed {
            "非负整数"
        } else {
            "正整数"
        };
        return Err(format!("财务字段 {key} 应为安全范围内的{rule}分"));
    }
    Ok(())
}

fn day(value: &str) -> Result<&str, String> {
    if value.len() == 10
        && value.is_ascii()
        && NaiveDate::parse_from_str(value, "%Y-%m-%d").is_ok_and(|d| d.to_string() == value)
    {
        return Ok(value);
    }
    Err("财务日期应为有效的 YYYY-MM-DD".into())
}

fn validate_accounts(accounts: &[Value]) -> Result<(), String> {
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    for account in accounts {
        if !ids.insert(required(account, "id")?.trim())
            || !names.insert(required(account, "label")?.trim())
        {
            return Err("家庭账户编号或名称重复".into());
        }
        required(account, "owner")?;
        for key in ["liability", "disabled", "included"] {
            flag(account, key)?;
        }
        let mut dates = HashSet::new();
        for row in account["openings"]
            .as_array()
            .ok_or("账户余额基准应为列表")?
        {
            if !dates.insert(day(text(row, "date")?)?) {
                return Err("同一账户的余额基准日期重复".into());
            }
            amount(row, "amount", true)?;
        }
    }
    Ok(())
}

fn validate_templates(templates: &[Value]) -> Result<(), String> {
    let mut ids = HashSet::new();
    for template in templates {
        if !ids.insert(required(template, "id")?) {
            return Err("记账模板编号重复".into());
        }
        required(template, "title")?;
        if !matches!(template["day"].as_u64(), Some(1..=31)) {
            return Err("记账模板的原始日期应为 1 至 31 日".into());
        }
        let next = text(template, "next")?;
        match text(template, "cycle")? {
            "none" if next.is_empty() => {}
            "week" | "month" | "year" => {
                day(next)?;
            }
            _ => return Err("记账模板的周期或下期日期无效".into()),
        }
        let fields = &template["fields"];
        amount(fields, "amount_minor", false)?;
        let source = required(fields, "account_id")?;
        if fields["currency"] != "CNY"
            || fields["status"] != "posted"
            || DateTime::parse_from_rfc3339(text(fields, "occurred_at")?).is_err()
        {
            return Err("记账模板的币种、状态或时间无效".into());
        }
        match text(fields, "type")? {
            "expense" | "income" => {
                required(fields, "category_id")?;
            }
            "transfer"
                if fields["category_id"].is_null()
                    && required(fields, "target_account_id")? != source => {}
            _ => return Err("记账模板的类型、分类或转入账户无效".into()),
        }
        for key in [
            "name",
            "merchant",
            "note",
            "project_id",
            "space_id",
            "payer",
            "target_account_id",
            "channel_id",
            "linked_transaction_id",
        ] {
            if !fields[key].is_null() {
                text(fields, key)?;
            }
        }
        if !fields["reimbursement"].is_null()
            && !matches!(fields["reimbursement"].as_str(), Some("pending" | "done"))
        {
            return Err("记账模板的报销状态无效".into());
        }
    }
    Ok(())
}

pub(super) fn validate(settings: &Value) -> Result<(), String> {
    let finance = &settings["finance"];
    if finance.is_null() {
        return Ok(());
    } // Original vaults have no finance section.
    if !finance.is_object() {
        return Err("财务配置 finance 应为对象".into());
    }
    // Defaults and templates may reference a renamed or disabled account.
    for key in ["defaultAccount", "defaultCategory", "defaultChannel"] {
        if finance.get(key).is_some() {
            text(finance, key)?;
        }
    }
    validate_accounts(items(finance, "accounts")?)?;
    validate_templates(items(finance, "templates")?)?;

    let mut budgets = HashSet::new();
    for row in items(finance, "budgets")? {
        let month = text(row, "month")?;
        day(&format!("{month}-01")).map_err(|_| "预算月份应为有效的 YYYY-MM")?;
        // Empty category means total budget; empty owner denotes the whole family.
        if !budgets.insert((month, text(row, "category")?)) {
            return Err("同月同一分类只能设置一个预算".into());
        }
        amount(row, "amount", false)?;
    }
    let mut periods = HashSet::new();
    let mut payments = HashSet::new();
    for row in items(finance, "statements")? {
        if !periods.insert(day(text(row, "end")?)?) {
            return Err("信用卡账期结束日期重复".into());
        }
        amount(row, "due", true)?;
        flag(row, "checked")?;
        if row.get("verified").is_some() {
            text(row, "verified")?;
        }
        for payment in row["payments"]
            .as_array()
            .ok_or("账期还款应为流水编号列表")?
        {
            let id = payment
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .ok_or("账期还款流水编号无效")?;
            if !payments.insert(id) {
                return Err("同一还款流水只能关联一次".into());
            }
        }
    }
    let mut snapshots = HashSet::new();
    for row in items(finance, "snapshots")? {
        if !snapshots.insert((day(text(row, "date")?)?, text(row, "owner")?)) {
            return Err("同一范围的报表快照日期重复".into());
        }
        amount(row, "assets", true)?;
        amount(row, "liabilities", true)?;
    }
    Ok(())
}

#[cfg(all(test, local_tests))]
include!("finance.test.rs");
