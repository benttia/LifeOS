import { keysFor } from '../privacy'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { command } from '../library'
import { useLife } from '../life'
import { useAction } from '../ui'
import { Sparkles, UserRound, ShieldCheck } from 'lucide-react'
import { base, newTask, today } from '../model'
import { archiveNote, sortedSpaces } from '../spaces/data'
import { analysisInput, analysisOptions, digest, reportPeriod, rangeName, units, type Unit } from './insights'

type Account = { endpoint: string; token: string; model: string }
export const AccountContext = createContext<{ account?: Account; set: (a?: Account) => void }>({
  set: () => {},
})
export function AssistantProvider({ children }: { children: ReactNode }) {
  const [account, set] = useState<Account>()
  useEffect(() => {
    const clear = () => set(undefined)
    window.addEventListener('lifeos:lock', clear)
    return () => window.removeEventListener('lifeos:lock', clear)
  }, [])
  return <AccountContext.Provider value={{ account, set }}>{children}</AccountContext.Provider>
}
const prompts = [
  '汇总本期生活记录，提出三条具体建议。',
  '解读目标进展，列出下一个行动。',
  '对照计划与实际时间，指出估时偏差。',
  '回顾习惯记录，找出有助于坚持的条件。',
  '把未完成事项拆解成可独立执行的小任务。',
  '从日记提炼一条可归档的观点，保留原意。',
  '分析收支结构，说明主要变化。',
]
export function AccountPanel() {
  const { account, set } = useContext(AccountContext)
  const [endpoint, address] = useState('')
  const [model, select] = useState('')
  const [token, key] = useState('')
  const { busy, error, run } = useAction()
  const [message, status] = useState('')
  return (
    <section
      className="card stack"
      data-update-pending={busy || (!account && !!(endpoint || model || token)) || undefined}
    >
      <div className="between">
        <h2>
          <UserRound />
          AI 账户
        </h2>
        <span className="badge">{account ? '本次已配置' : '未连接'}</span>
      </div>
      {account ? (
        <>
          <p>
            <i className="status-dot" />
            {account.model}
          </p>
          <small>{account.endpoint}</small>
          <div className="row wrap">
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  status('正在检查…')
                  try {
                    await command('request_ai', { ...account, prompt: '只回复 OK' })
                    status('连接正常')
                  } finally {
                    status((s) => (s === '正在检查…' ? '' : s))
                  }
                })
              }
            >
              发送测试请求
            </button>
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                set()
                status('')
              }}
            >
              断开账户
            </button>
          </div>
          <small>测试请求的内容仅为“只回复 OK”，可能产生服务费用。</small>
          {message && <div className="hint">{message}</div>}
        </>
      ) : (
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const url = new URL(endpoint.trim())
              if (
                url.protocol !== 'https:' ||
                url.username ||
                url.password ||
                url.hash ||
                url.search ||
                !model.trim() ||
                !token.trim()
              )
                throw Error('请填写 HTTPS 完整地址、模型和密钥，不要在网址中携带凭据。')
              set({ endpoint: url.href, model: model.trim(), token: token.trim() })
              key('')
            })
          }}
        >
          <label>
            服务地址
            <input
              type="url"
              required
              value={endpoint}
              placeholder="https://…/v1/chat/completions"
              onChange={(e) => address(e.target.value)}
            />
          </label>
          <label>
            模型名称
            <input required value={model} onChange={(e) => select(e.target.value)} />
          </label>
          <label>
            账户 API 密钥
            <input
              required
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => key(e.target.value)}
            />
          </label>
          <button className="btn primary">配置本次连接</button>
        </form>
      )}
      {error}
      <small className="muted">
        支持兼容 Chat Completions
        的服务。凭据只在本次应用会话中使用，锁定、退出或切换资料库后需重新连接。离线记录与统计不受影响。
      </small>
    </section>
  )
}
export function Assistant() {
  const { account } = useContext(AccountContext)
  const { records, save, notify, date, settings } = useLife()
  const [unit, select] = useState<Unit>('week')
  const [end, change] = useState(date)
  const [choices, setChoices] = useState<string[]>([])
  const [prompt, write] = useState(prompts[0])
  const [preview, setPreview] = useState<{ text: string; source: string; account: Account }>()
  const [suggestion, suggest] = useState('')
  const [source, describe] = useState('')
  const [title, name] = useState('')
  const [archive, pick] = useState('')
  const [sent, status] = useState('')
  const [draft, action] = useState('')
  const { busy, run, error } = useAction()
  const range = reportPeriod(end, unit)
  const spaces = sortedSpaces(records).filter((s) => s.variant === 'archive')
  useEffect(() => {
    setPreview(undefined)
  }, [account, unit, end, prompt, choices])
  useEffect(() => {
    if (!account) {
      suggest('')
      describe('')
      action('')
      name('')
      status('')
    }
  }, [account])
  async function send() {
    if (!preview || account !== preview.account) return
    const r = await command<{ text: string }>('request_ai', { ...account, prompt: preview.text })
    suggest(r.text)
    describe(preview.source)
    setPreview(undefined)
    name('')
    action('')
    status('')
  }
  async function accept(kind: 'report' | 'card' | 'task') {
    if (kind === 'task') {
      if (!draft.trim()) throw Error('请先写下要采纳的一项行动')
      await save(newTask(draft.trim(), today()))
      action('')
      notify('已加入今日事项')
      return
    }
    const label = title.trim() || 'AI 建议 · ' + source
    if (kind === 'report')
      await save({
        ...base('report'),
        date: today(),
        title: label,
        body: 'AI 建议 · ' + source + '\n\n' + suggestion,
      })
    else {
      const space = spaces.find((s) => s.id === archive)
      if (!space) throw Error('请先选择成长档案馆')
      await save(archiveNote(space, label, suggestion, 'AI 建议 · ' + source, today()))
    }
    status(kind === 'card' ? '已保存至成长档案馆' : '已保存至综合报告')
  }
  return (
    <div
      className="sys-grid sys-page"
      data-update-pending={
        busy || !!(preview || suggestion || draft) || !prompts.includes(prompt) || undefined
      }
    >
      <div className="stack">
        <AccountPanel />
        <section className="card stack">
          <h2>
            <ShieldCheck />
            数据范围
          </h2>
          <p>
            发送前可以删改预览正文。收支与日记需要单独选择，家庭余额和资料库路径不会加入分析。AI
            无法直接修改原记录。
          </p>
        </section>
      </div>
      <div className="stack">
        <section className="card fields">
          <h2>
            <Sparkles />
            生活回顾
          </h2>
          <div className="form-grid">
            <label>
              回顾周期
              <select value={unit} onChange={(e) => select(e.target.value as Unit)}>
                {Object.entries(units).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              所在日期
              <input type="date" value={end} onChange={(e) => e.target.value && change(e.target.value)} />
            </label>
          </div>
          <small>{rangeName(range)} · 只发送勾选的内容</small>
          <div className="row wrap">
            {analysisOptions.map((v) => (
              <label className="checkline" key={v}>
                <input
                  type="checkbox"
                  checked={choices.includes(v)}
                  onChange={(e) =>
                    setChoices(e.target.checked ? [...choices, v] : choices.filter((t) => t !== v))
                  }
                />
                {v}
              </label>
            ))}
          </div>
          <label>
            提示词模板
            <select onChange={(e) => write(e.target.value)}>
              {prompts.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            分析要求
            <textarea value={prompt} rows={3} onChange={(e) => write(e.target.value)} />
          </label>
          <button
            className="btn primary"
            disabled={busy || !account || !prompt.trim() || !!preview}
            onClick={() => {
              if (account)
                setPreview({
                  account,
                  text: analysisInput(
                    digest(
                      records.filter((r) => !keysFor(r, settings).length),
                      range,
                    ),
                    choices,
                    prompt,
                  ),
                  source: rangeName(range) + ' · ' + (choices.join('、') || '自定义问题'),
                })
            }}
          >
            预览将发送的内容
          </button>
          {preview && account && (
            <div className="stack ai-notes">
              <b>发送到 {account.endpoint}</b>
              <small>{account.model} · 请核对文本和接收方，调用可能产生费用</small>
              <textarea
                aria-label="发送内容预览"
                rows={9}
                value={preview.text}
                onChange={(e) => setPreview({ ...preview, text: e.target.value })}
              />
              <div className="between">
                <button className="link" disabled={busy} onClick={() => setPreview(undefined)}>
                  取消发送
                </button>
                <button
                  className="btn primary"
                  disabled={busy || !preview.text.trim()}
                  onClick={() => run(send)}
                >
                  {busy ? '等待回复…' : '确认发送'}
                </button>
              </div>
            </div>
          )}
          {error}
        </section>
        {suggestion && (
          <section className="card fields">
            <div className="between">
              <h2>
                <Sparkles />
                AI 建议
              </h2>
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  suggest('')
                  action('')
                  status('')
                }}
              >
                忽略建议
              </button>
            </div>
            <small>{source}</small>
            <label>
              标题
              <input value={title} onChange={(e) => name(e.target.value)} />
            </label>
            <label>
              建议正文
              <textarea rows={10} value={suggestion} onChange={(e) => suggest(e.target.value)} />
            </label>
            <button
              className="btn"
              disabled={busy || !suggestion.trim()}
              onClick={() => run(() => accept('report'))}
            >
              确认保存为报告
            </button>
            {!!spaces.length && (
              <div className="row wrap">
                <select aria-label="选择档案馆" value={archive} onChange={(e) => pick(e.target.value)}>
                  <option value="">选择成长档案馆</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  disabled={!archive || busy || !suggestion.trim()}
                  onClick={() => run(() => accept('card'))}
                >
                  确认入档
                </button>
              </div>
            )}
            <label>
              选一条行动作为新任务
              <input value={draft} onChange={(e) => action(e.target.value)} />
            </label>
            <button
              className="btn"
              disabled={busy || !draft.trim()}
              onClick={() => run(() => accept('task'))}
            >
              确认添加此任务
            </button>
            {sent && <p role="status">{sent}</p>}
          </section>
        )}
      </div>
    </div>
  )
}
