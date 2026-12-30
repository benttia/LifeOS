import { Tools } from './system/Tools'
import { useState, type ReactNode } from 'react'
import {
  ArchiveRestore,
  CalendarDays,
  Check,
  ChevronDown,
  Database,
  FolderOpen,
  HardDrive,
  Layers,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react'
import { type Calendar, statusText } from './calendar'
import { command, desktop, type Conflict, type Library } from './library'
import { hm, now, type Settings } from './model'
import { displayAccount } from './money/household'
import { useLife } from './life'
import { Modal, useAction } from './ui'
import { DesktopSettings } from './desktop'

const fieldNames: Record<string, string> = {
  name: '支出名称',
  body: '正文',
  finance: '家庭账户和预算',
  title: '标题',
  note: '备注',
  area_id: '生活领域',
  project_id: '项目',
  space_id: '工作区',
  task_id: '事项',
  planned_date: '安排日期',
  amount_minor: '金额（分）',
  account_id: '账户',
  merchant: '商户',
  category_id: '类别',
  status: '状态',
  deleted_at: '移除时间',
  start_at: '开始',
  end_at: '结束',
  duration_minutes: '分钟数',
  calendarIds: '日历选择',
  calendarAreas: '日历映射',
  reminder: '提醒',
  accounts: '账户',
  expenseCategories: '支出分类',
  incomeCategories: '收入分类',
  areas: '生活领域',
  billingEnd: '账单日',
  dueDay: '还款日',
}
const pretty = (v: unknown) => (v == null ? '（空）' : typeof v === 'object' ? JSON.stringify(v) : String(v))
export function ConflictDialog({ conflict }: { conflict: Conflict }) {
  const [keep, setKeep] = useState(
    () => new Set(conflict.fields.flatMap((f, i) => (f.preferExternal ? [i] : []))),
  )
  const [busy, setBusy] = useState(false)
  const { fields, edits, message, finish } = conflict
  function choose(only: boolean) {
    if (!busy) {
      setBusy(true)
      void finish(only, keep)
    }
  }
  return (
    <Modal title="资料库有外部修改" onClose={() => choose(true)} closeLabel="保留外部版本并关闭">
      <div className="fields">
        <div className="warning">{message}</div>
        <p>
          {fields.length
            ? '两边改动了同一条记录。逐项选择要保存的值，其他记录和 Markdown 正文保留外部版本。'
            : '本次修改与外部改动没有重叠。合并后将保留外部文件的正文和其他记录。'}
        </p>
        {fields.map(({ key, local, external, id }, i) => (
          <div className="diff" key={id + key}>
            <strong>{fieldNames[key] || key || '外部已移除记录'}</strong>
            {[local, external].map((v, n) => (
              <button
                key={n}
                aria-pressed={keep.has(i) === Boolean(n)}
                onClick={() => {
                  const next = new Set(keep)
                  if (n) next.add(i)
                  else next.delete(i)
                  setKeep(next)
                }}
              >
                {n ? '外部' : '本次'} ·{' '}
                {key === 'finance' || (!key && edits.some((e) => e.kind === 'settings'))
                  ? '设置内容已隐藏'
                  : pretty(v)}
              </button>
            ))}
          </div>
        ))}
        {!fields.length && <small className="muted">本次涉及 {edits.length} 条记录</small>}
        <div className="between">
          <button className="btn" disabled={busy} onClick={() => choose(true)}>
            保留外部版本
          </button>
          <button className="btn primary" disabled={busy} onClick={() => choose(false)}>
            {fields.length && !keep.size ? '使用本次修改' : '合并并保存'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Tags({
  label,
  values,
  update,
  accounts = false,
}: {
  label: string
  values: string[]
  update: (v: string[]) => void
  accounts?: boolean
}) {
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const { settings, records } = useLife()
  const display = (s: string) => (accounts ? displayAccount(settings, s) : s)
  function add() {
    const value = name.trim()
    if (!value) return
    if (values.some((v) => v === value || display(v) === display(value))) {
      setNotice('已有同名选项')
      return
    }
    update([...values, value])
    setName('')
    setNotice('')
  }
  return (
    <div className="tag-section">
      <div className="between">
        <b>{label}</b>
        <div className="row">
          <input
            aria-label={'新增' + label}
            placeholder="输入名称"
            maxLength={30}
            value={name}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                add()
              }
            }}
            onChange={(e) => {
              setName(e.target.value)
              setNotice('')
            }}
          />
          <button
            type="button"
            className="btn"
            onClick={add}
            aria-label={'添加' + label}
            disabled={!name.trim()}
          >
            添加
          </button>
        </div>
      </div>
      {notice && <small role="alert">{notice}</small>}
      <div className="tag-list">
        {values.map((v) => (
          <span key={v}>
            {display(v)}
            {values.length > 1 &&
              !(
                accounts &&
                (['cash', 'bank', 'credit'].includes(v) ||
                  settings.finance?.accounts?.some((a) => a.id === v) ||
                  records.some(
                    (r) => r.kind === 'transaction' && (r.account_id === v || r.target_account_id === v),
                  ))
              ) && (
                <button
                  type="button"
                  aria-label={'移除' + display(v)}
                  onClick={() => update(values.filter((i) => i !== v))}
                >
                  <X size={13} />
                </button>
              )}
          </span>
        ))}
      </div>
    </div>
  )
}

function Block({
  title,
  icon,
  children,
  summary,
}: {
  title: string
  icon: ReactNode
  children: ReactNode
  summary?: string
}) {
  const label = (
    <h2>
      {icon}
      {title}
    </h2>
  )
  if (summary)
    return (
      <details className="card setting-section preference-details">
        <summary>
          {label}
          <span className="muted">{summary}</span>
          <ChevronDown size={16} />
        </summary>
        <div className="stack">{children}</div>
      </details>
    )
  return (
    <section className="card setting-section">
      {label}
      {children}
    </section>
  )
}

export function SettingsPage({
  unsaved,
  settings,
  lib,
  calendar,
  change,
  notify,
}: {
  unsaved: boolean
  settings: Settings
  lib: Library
  calendar: Calendar
  change: (next: Settings) => void
  notify: (msg: string) => void
}) {
  const { busy, run, error } = useAction()
  const { isLocked, unlockItem } = useLife()
  const { status, calendars, refresh, pending, restricted, last } = calendar
  const profile = settings.profile || {
    name: '',
    birthday: '',
    shortcuts: true,
    theme: 'sage',
    reminderPush: true,
  }
  function set(patch: Partial<Settings>) {
    change({ ...settings, ...patch })
  }
  function enable(id: string, yes: boolean) {
    set({ calendarIds: yes ? [...settings.calendarIds, id] : settings.calendarIds.filter((v) => v !== id) })
  }
  return (
    <div className="settings">
      <div className="stack">
        <Block title="个人偏好" icon={<Layers />}>
          <div className="form-grid">
            <label>
              称呼
              <input
                value={settings.profile?.name || ''}
                maxLength={28}
                onChange={(e) => set({ profile: { ...profile, name: e.target.value } })}
              />
            </label>
            <label>
              生日（可选）
              <input
                type="date"
                value={profile.birthday}
                max={now().slice(0, 10)}
                onChange={(e) => set({ profile: { ...profile, birthday: e.target.value } })}
              />
            </label>
            <label>
              手帐配色
              <select
                value={profile.theme}
                onChange={(e) => set({ profile: { ...profile, theme: e.target.value } })}
              >
                <option value="sage">鼠尾草绿</option>
                <option value="rose">灰粉</option>
                <option value="blue">雾蓝</option>
              </select>
            </label>
            <label>
              定期备份
              <select value={settings.backupDays || 0} onChange={(e) => set({ backupDays: +e.target.value })}>
                <option value="0">仅手动与写前备份</option>
                <option value="1">每天</option>
                <option value="7">每周</option>
                <option value="30">每 30 天</option>
              </select>
            </label>
          </div>
          <label className="checkline">
            <input
              type="checkbox"
              checked={profile.shortcuts}
              onChange={(e) => set({ profile: { ...profile, shortcuts: e.target.checked } })}
            />
            启用快捷键　⌘K 搜索　⌘B 记账　⌘J 记事本
          </label>
          <label className="checkline">
            <input
              type="checkbox"
              checked={profile.reminderPush !== false}
              onChange={(e) => set({ profile: { ...profile, reminderPush: e.target.checked } })}
            />
            提醒与通知 · 任务到期和番茄专注使用系统通知
          </label>
        </Block>
        <Block title="生活领域" summary={settings.areas.length + ' 个时间分类'} icon={<Layers />}>
          <Tags
            label="时间分类"
            values={settings.areas}
            update={(areas) =>
              set({
                areas,
                calendarAreas: Object.fromEntries(
                  Object.entries(settings.calendarAreas).filter(([, a]) => areas.includes(a)),
                ),
              })
            }
          />
          <p className="muted">移除选项会从新建记录的列表中隐藏，保留历史记录的分类。</p>
        </Block>
        <Block
          title="记账偏好"
          summary={settings.accounts.length + ' 个账户 · 收支分类与账单日'}
          icon={<Wallet />}
        >
          {isLocked('book:personal') ? (
            <button className="link" disabled={unsaved} onClick={() => unlockItem('book:personal')}>
              解锁个人账本来编辑账户
            </button>
          ) : (
            <Tags label="账户" accounts values={settings.accounts} update={(accounts) => set({ accounts })} />
          )}
          <Tags
            label="支出分类"
            values={settings.expenseCategories}
            update={(expenseCategories) => set({ expenseCategories })}
          />
          <Tags
            label="收入分类"
            values={settings.incomeCategories}
            update={(incomeCategories) => set({ incomeCategories })}
          />
          <div className="form-grid setting-sub">
            <label>
              信用卡账单日
              <select value={settings.billingEnd} onChange={(e) => set({ billingEnd: +e.target.value })}>
                {Array.from({ length: 28 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    每月 {i + 1} 日
                  </option>
                ))}
              </select>
            </label>
            <label>
              还款日
              <select value={settings.dueDay} onChange={(e) => set({ dueDay: +e.target.value })}>
                {Array.from({ length: 31 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    每月 {i + 1} 日
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="muted">
            上月 {settings.billingEnd + 1} 日至本月 {settings.billingEnd}{' '}
            日归入本月账期。没有对应还款日时，请核对银行账单。
          </p>
        </Block>
        <DesktopSettings />
      </div>
      <div className="stack">
        <Block title="数据与隐私" icon={<ShieldCheck />}>
          <Tools lib={lib} unsaved={unsaved} />
        </Block>
        <Block title="苹果日历" icon={<CalendarDays />}>
          <div className="between">
            <span className={'badge ' + (restricted ? 'danger' : '')}>
              {statusText[status]}
              {last ? ' · ' + hm(last) + ' 刷新' : ''}
            </span>
            <button
              className="btn"
              disabled={!desktop || pending}
              onClick={() => void refresh(status !== 'authorized')}
            >
              <RefreshCw />
              {pending ? '读取中…' : status === 'authorized' ? '刷新列表' : '连接苹果日历'}
            </button>
          </div>
          <p className="muted">
            macOS 要求授予完全访问权限才能读取日程。LifeOS
            仅读取你选中的日历，不会写回。日历安排和实际耗时分别统计。
          </p>
          {restricted && (
            <div className="warning">
              读取受限。请在系统设置中的“隐私与安全性 → 日历”允许 LifeOS 访问，再刷新。手动记录仍可使用。
            </div>
          )}
          {calendar.error && <div className="warning">{calendar.error}</div>}
          {status === 'authorized' && !calendars.length && <small>暂未找到可读取的日历</small>}
          {calendars.map((c) => (
            <div key={c.id} className="cal-choice between">
              <label>
                <input
                  type="checkbox"
                  checked={settings.calendarIds.includes(c.id)}
                  onChange={(e) => enable(c.id, e.target.checked)}
                />
                <i style={{ background: c.color }} />
                {c.title}
              </label>
              <select
                aria-label={c.title + '对应的领域'}
                value={settings.calendarAreas[c.id] || ''}
                onChange={(e) =>
                  set({ calendarAreas: { ...settings.calendarAreas, [c.id]: e.target.value } })
                }
              >
                <option value="">待分类</option>
                {settings.areas.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
          ))}
          {status === 'authorized' &&
            settings.calendarIds
              .filter((id) => !calendars.find((c) => c.id === id))
              .map((id) => (
                <div className="between" key={id}>
                  已选日历暂不可见
                  <button className="link" onClick={() => enable(id, false)}>
                    取消选择
                  </button>
                </div>
              ))}
        </Block>
        <Block title="本地资料库" icon={<Database />}>
          <code>{lib.snapshot!.root}</code>
          <p className="muted">
            事项集中保存，时间与账目按月写入 Markdown。SQLite 索引可随时重建。切换资料库不会迁移数据。
          </p>
          {desktop && (
            <div className="row wrap">
              <button
                className="btn"
                disabled={busy}
                onClick={() => run(() => command<void>('reveal_vault'))}
              >
                <FolderOpen />
                在访达中打开
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => run(() => command<void>('reveal_backups'))}
              >
                <ArchiveRestore />
                查看备份
              </button>
              <button
                className="btn"
                disabled={busy || unsaved}
                onClick={() =>
                  run(async () => {
                    const path = await command<string | null>('recover_copy')
                    if (path) notify('已恢复到 ' + path + '，可选择该文件夹打开。')
                  })
                }
              >
                恢复到空文件夹
              </button>
              <button
                className="btn"
                disabled={busy || unsaved}
                onClick={() =>
                  run(async () => {
                    await lib.reload(true)
                    notify('已重新读取 Markdown 并重建索引')
                  })
                }
              >
                <RefreshCw />
                重建索引
              </button>
              <button
                className="btn"
                disabled={busy || unsaved || lib.opening}
                onClick={() => void lib.open('select')}
              >
                选择其他资料库
              </button>
              <button
                className="link"
                disabled={busy || unsaved || lib.opening}
                onClick={() => void lib.open('local')}
              >
                <HardDrive />
                使用本地资料库
              </button>
            </div>
          )}
        </Block>
      </div>
      <div className="save-settings" data-dirty={unsaved}>
        {error}
        <span className="muted">
          {unsaved ? '有未保存的更改，请先保存再切换资料库。' : '记录和报表统一使用上海时间'}
        </span>
        <button
          className="btn primary"
          disabled={busy || lib.busy || pending}
          onClick={() =>
            run(async () => {
              await lib.save({ ...settings, updated_at: now() })
              notify('设置已保存')
            })
          }
        >
          <Check />
          保存设置
        </button>
      </div>
    </div>
  )
}
