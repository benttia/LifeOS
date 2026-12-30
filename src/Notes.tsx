import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Book,
  ChevronDown,
  Plus,
  LockKeyhole,
  Star,
  PanelLeft,
  PenLine,
  FileText,
  Upload,
  ArrowUpToLine,
  History,
  Trash2,
  Download,
} from 'lucide-react'
import { useLife, exportText } from './life'
import { active, now, today, type Journal } from './model'
import { ancestors, folders, keysFor } from './privacy'
import { blankJournal } from './daily/rules'
import { Modal, useAction } from './ui'
import './notes.css'
const NotePreview = lazy(() => import('./NotePreview'))

export function makeNote(date: string, space: string, folder: string, title: string, body = ''): Journal {
  return { ...blankJournal(date, space), note_file: true, title, body, folder_id: folder }
}
export function Notes() {
  const {
    date,
    records,
    settings,
    save,
    notify,
    spaceId,
    focusId,
    isLocked,
    unlockItem,
    hasLock,
    toggleProtection,
    lockItem,
    lockableNotes,
  } = useLife()
  const books = folders(settings)
  const all = active(records, 'journal').filter((j) => !spaceId || j.space_id === spaceId)
  const [folder, pick] = useState('')
  const [id, select] = useState(focusId || '')
  const [draft, set] = useState<Journal>()
  const [q, query] = useState('')
  const [mode, view] = useState<'edit' | 'preview' | 'both'>('edit')
  const [full, wide] = useState(false)
  const [history, versions] = useState(false)
  const [extra, show] = useState(false)
  const [create, form] = useState<{ title: string; parent: string; id?: string }>()
  const [problem, warn] = useState('')
  const [saving, pending] = useState(false)
  const savingRef = useRef(false)
  const editRevision = useRef(0)
  const file = useRef<HTMLInputElement>(null)
  const focusNew = useRef(false)
  useLayoutEffect(() => {
    if (focusNew.current) {
      focusNew.current = false
      document.querySelector<HTMLInputElement>('.nb-title')?.select()
    }
  }, [id])
  const body = useRef<HTMLTextAreaElement>(null)
  const { busy, error, run } = useAction()
  const currentBook = books.find((b) => b.id === folder)
  const children = (parent = ''): typeof books => books.filter((b) => (b.parent || '') === parent)
  const ordered: typeof books = []
  function visit(p = '', level = 0) {
    if (level > books.length) return
    for (const b of children(p)) {
      ordered.push(b)
      visit(b.id, level + 1)
    }
  }
  visit()
  const lockedFolder = (f: string) => ancestors(settings, f).find(isLocked)
  const keyword = q.trim().toLowerCase()
  const rows = all
    .filter(
      (j) =>
        (!folder ||
          (folder === '*'
            ? j.favorite
            : ancestors(settings, j.folder_id || 'daily').includes('folder:' + folder))) &&
        (!keyword || [j.title, j.body, j.date, ...j.tags].join(' ').toLowerCase().includes(keyword)),
    )
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated_at.localeCompare(a.updated_at))
  // Never silently turn an older entry into today's writing surface.
  useLayoutEffect(() => {
    if (id || draft || keyword || !rows.length) return
    const first = rows.find((n) => n.date === date) || rows[0]
    select(first.id)
    view(first.date === date ? 'edit' : 'preview')
  }, [id, draft, keyword, rows, date])
  const hidden = lockableNotes.filter(
    (n) => (!folder || folder === n.folder) && !lockedFolder(n.folder) && !!n.gate,
  )
  const saved = all.find((n) => n.id === id)
  const note = draft || saved
  const protectedBy = note ? keysFor(note, settings) : []
  const projects = active(records, 'project')
  const tasks = active(records, 'task').filter((t) => !note?.project_id || t.project_id === note.project_id)
  const change = (patch: Partial<Journal>) => {
    if (note) {
      editRevision.current++
      warn('')
      set({ ...note, ...patch })
    }
  }
  async function flush() {
    if (!draft) return true
    if (savingRef.current) return false

    savingRef.current = true
    const revision = editRevision.current
    pending(true)
    try {
      if (saved && saved.updated_at !== draft.updated_at)
        throw Error('笔记在编辑期间发生变化，请先复制当前内容再重新打开。')
      const entry = {
        ...draft,
        title:
          draft.title.trim() ||
          draft.body
            .split('\n')[0]
            .replace(/^#+\s*/, '')
            .trim()
            .slice(0, 60) ||
          '未命名笔记',
        updated_at: now(),
      }
      if (
        saved &&
        (entry.body !== saved.body || entry.title !== saved.title) &&
        (saved.body || saved.title)
      ) {
        const older = entry.versions || []
        const within = older[0] && Date.parse(now()) - Date.parse(older[0].at) < 60000
        entry.versions = within
          ? older
          : [{ title: saved.title, body: saved.body, at: now() }, ...older].slice(0, 30)
      }
      await save(entry)
      set((latest) =>
        latest === draft
          ? undefined
          : latest
            ? { ...latest, updated_at: entry.updated_at, versions: entry.versions }
            : latest,
      )
      warn('')
      // Keep the editor on this note if the user continued typing during a slow write.
      // The newer draft will autosave before another navigation can replace it.
      return revision === editRevision.current
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      savingRef.current = false
      pending(false)
    }
  }
  useEffect(() => {
    if (!draft) return
    const handle = window.setTimeout(() => {
      if (!problem) void flush()
    }, 850)
    const leave = (e: Event) => {
      e.preventDefault()
      void flush().then((ok) => {
        if (ok) setTimeout(() => (e as CustomEvent).detail?.(), 0)
      })
    }
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('lifeos:leave', leave)
    window.addEventListener('beforeunload', prevent)
    return () => {
      clearTimeout(handle)
      window.removeEventListener('lifeos:leave', leave)
      window.removeEventListener('beforeunload', prevent)
    }
  })
  async function choose(f: string, n = '') {
    if (!(await flush())) return
    const done = () => {
      pick(f)
      select(n)
      query('')
      view('edit')
      show(false)
      warn('')
    }
    const gate = lockedFolder(f)
    if (gate) unlockItem(gate, done)
    else done()
  }
  async function add(text = '', title = '', daily = false) {
    const dest = daily ? 'daily' : currentBook?.id || 'general'
    const day = daily ? today() : date
    const gate = lockedFolder(dest)
    if (!(await flush())) return
    const createNote = () => {
      focusNew.current = true
      const j = makeNote(day, spaceId, dest, title || (dest === 'daily' ? day + ' 日记' : '未命名笔记'), text)
      if (daily) pick(dest)
      else if (folder === '*') j.favorite = true
      select(j.id)
      set(j)
      view('edit')
      query('')
      warn('')
      show(false)
    }
    if (gate) unlockItem(gate, createNote)
    else createNote()
  }
  const tools = (prefix: string, end = '') => {
    if (!note || !body.current) return
    const t = body.current,
      a = t.selectionStart,
      b = t.selectionEnd
    change({ body: t.value.slice(0, a) + prefix + t.value.slice(a, b) + end + t.value.slice(b) })
    requestAnimationFrame(() => {
      t.focus()
      t.setSelectionRange(a + prefix.length, b + prefix.length)
    })
  }
  return (
    <div className={'nb-shell' + (full ? ' expand' : '')}>
      {!full && (
        <>
          <aside className="nb-shelf">
            <div className="between">
              <h2>笔记本</h2>
              <button
                className="icon-btn"
                aria-label="新建笔记本"
                title="新建笔记本"
                onClick={() => form({ parent: '', title: '' })}
              >
                <Plus />
              </button>
            </div>
            <button aria-pressed={!folder} onClick={() => choose('')}>
              <FileText />
              全部笔记
            </button>
            <button aria-pressed={folder === '*'} onClick={() => choose('*')}>
              <Star />
              收藏
            </button>
            <hr />
            {ordered.map((b) => (
              <button
                key={b.id}
                aria-pressed={b.id === folder}
                style={{ paddingLeft: 10 + 12 * Math.min(5, ancestors(settings, b.id).length - 1) }}
                onClick={() => choose(b.id)}
              >
                {lockedFolder(b.id) ? <LockKeyhole /> : <Book />}
                <span className="ellipsis">{b.title}</span>
              </button>
            ))}
            {currentBook && (
              <div className="nb-sub">
                <button className="link" onClick={() => form({ title: '', parent: folder })}>
                  ＋ 子笔记本
                </button>
                <button
                  className="link"
                  onClick={() => form({ ...currentBook, parent: currentBook.parent || '' })}
                >
                  重命名
                </button>
                <button
                  className="link"
                  disabled={!!draft}
                  onClick={() => toggleProtection('folder:' + folder)}
                >
                  {hasLock('folder:' + folder) ? '取消笔记本保护' : '保护笔记本'}
                </button>
              </div>
            )}
          </aside>
          <aside className="nb-list">
            <div className="row">
              <button className="btn primary" onClick={() => add()}>
                <PenLine />
                新建笔记
              </button>
              <button
                className="icon-btn"
                aria-label="导入 Markdown"
                title="导入 Markdown"
                onClick={() => file.current?.click()}
              >
                <Upload />
              </button>
              <input
                type="file"
                ref={file}
                accept=".md,.markdown,.txt"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) add(await f.text(), f.name.replace(/\.[^.]+$/, ''))
                }}
              />
            </div>
            <input placeholder="搜索标题、正文或标签" value={q} onChange={(e) => query(e.target.value)} />
            {hidden.map((n) => (
              <button
                key={n.id}
                className="nb-entry"
                onClick={async () => {
                  if (await flush())
                    unlockItem(n.gate!, () => {
                      select(n.id)
                      view('edit')
                      show(false)
                    })
                }}
              >
                <LockKeyhole /> 加密笔记 · {n.date}
              </button>
            ))}
            {rows.map((n) => (
              <button
                key={n.id}
                className="nb-entry"
                aria-pressed={n.id === id}
                onClick={async () => {
                  if (await flush()) {
                    select(n.id)
                    show(false)
                    view('edit')
                  }
                }}
              >
                <b className="ellipsis">
                  {n.favorite ? '★ ' : ''}
                  {n.pinned ? '↑ ' : ''}
                  {n.title}
                </b>
                <small className="ellipsis">
                  {n.date}　{n.body.trim().slice(0, 45) || '暂无正文'}
                </small>
              </button>
            ))}
            {!rows.length && !hidden.length && (
              <p className="muted">{q ? '没有匹配的笔记' : '这里还没有笔记'}</p>
            )}
          </aside>
        </>
      )}
      {note ? (
        <section className="nb-write">
          <div className="row wrap">
            <button
              className="icon-btn"
              aria-label="切换专注写作"
              title={full ? '退出专注写作' : '专注写作'}
              aria-pressed={full}
              onClick={() => wide(!full)}
            >
              <PanelLeft />
            </button>
            <div className="seg">
              {(['edit', 'both', 'preview'] as const).map((m, i) => (
                <button key={m} aria-pressed={mode === m} onClick={() => view(m)}>
                  {['编辑', '双栏', '预览'][i]}
                </button>
              ))}
            </div>
            <span style={{ flex: 1 }} />
            <button
              className="icon-btn"
              aria-label="收藏笔记"
              title={note.favorite ? '取消收藏' : '收藏笔记'}
              aria-pressed={!!note.favorite}
              onClick={() => change({ favorite: !note.favorite })}
            >
              <Star />
            </button>
            <button
              className="icon-btn"
              aria-label="置顶笔记"
              title={note.pinned ? '取消置顶' : '置顶笔记'}
              aria-pressed={!!note.pinned}
              onClick={() => change({ pinned: !note.pinned })}
            >
              <ArrowUpToLine />
            </button>
            <button
              className="icon-btn"
              aria-label="历史版本"
              title="历史版本"
              onClick={() => versions(true)}
            >
              <History />
            </button>
            <button className="link nb-more" aria-expanded={extra} onClick={() => show(!extra)}>
              更多 <ChevronDown />
            </button>
          </div>
          <input
            className="nb-title"
            aria-label="笔记标题"
            readOnly={mode === 'preview'}
            value={note.title}
            onChange={(e) => change({ title: e.target.value })}
          />
          <div className="row wrap muted">
            <span>{note.date}</span>
            <span>{books.find((f) => f.id === (note.folder_id || 'daily'))?.title}</span>
            {mode === 'preview' && note.date !== today() && (!folder || folder === 'daily') && (
              <button className="link" onClick={() => add('', '', true)}>
                写今日日记
              </button>
            )}
            {protectedBy.length > 0 && (
              <button
                className="link"
                onClick={() => {
                  if (!draft) lockItem(protectedBy[0])
                }}
                disabled={!!draft}
              >
                <LockKeyhole />
                重新锁定
              </button>
            )}
            <span style={{ flex: 1 }} />
            <button className="link" disabled={!draft || saving} onClick={() => flush()}>
              {saving ? '保存中…' : draft ? '保存笔记' : '已保存'}
            </button>
          </div>
          {extra && (
            <div className="nb-extra fields">
              <label>
                所在笔记本
                <select
                  value={note.folder_id || 'daily'}
                  onChange={(e) => change({ folder_id: e.target.value })}
                >
                  {ordered.map((b) => (
                    <option
                      key={b.id}
                      value={b.id}
                      disabled={
                        !!lockedFolder(b.id) ||
                        !!protectedBy.find(
                          (k) => k.startsWith('folder:') && !ancestors(settings, b.id).includes(k),
                        )
                      }
                    >
                      {b.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                标签
                <input
                  value={note.tags.join('，')}
                  placeholder="用逗号分隔"
                  onChange={(e) => change({ tags: e.target.value.split(/[,，]/) })}
                />
              </label>
              <label>
                关联项目
                <select
                  value={note.project_id || ''}
                  onChange={(e) => change({ project_id: e.target.value || null, task_id: null })}
                >
                  <option value="">无</option>
                  {projects.map((p) => (
                    <option key={p.id}>{p.title}</option>
                  ))}
                </select>
              </label>
              <label>
                关联任务
                <select
                  value={note.task_id || ''}
                  onChange={(e) => change({ task_id: e.target.value || null })}
                >
                  <option value="">无</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              {(['mood', 'energy'] as const).map((k) => (
                <label key={k}>
                  {k === 'mood' ? '心情' : '精力'}
                  <select value={note[k] || ''} onChange={(e) => change({ [k]: +e.target.value || null })}>
                    <option value="">未设置</option>
                    {[1, 2, 3, 4, 5].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="row wrap">
                <button
                  className="link"
                  disabled={!!draft}
                  onClick={() => toggleProtection('note:' + note.id)}
                >
                  {hasLock('note:' + note.id) ? '取消笔记保护' : '保护这篇笔记'}
                </button>
                <button
                  className="link"
                  onClick={() => change({ status: note.status === 'draft' ? 'completed' : 'draft' })}
                >
                  {note.status === 'draft' ? '标为完成' : '改为草稿'}
                </button>
                <button
                  className="link"
                  onClick={() =>
                    run(async () => {
                      await exportText('LifeOS-' + note.date + '.md', note.body)
                    })
                  }
                >
                  <Download />
                  导出明文
                </button>
                <button
                  className="link danger"
                  disabled={!!draft || busy}
                  onClick={() =>
                    run(async () => {
                      await save({ ...note, deleted_at: now(), updated_at: now() })
                      select('')
                      notify('笔记已移入回收站')
                    })
                  }
                >
                  <Trash2 />
                  移到回收站
                </button>
              </div>
            </div>
          )}
          {error}
          {problem && <p className="warning">{problem}</p>}
          {mode !== 'preview' && (
            <div className="row wrap nb-tools">
              {[
                ['标题', '## '],
                ['粗体', '**', '**'],
                ['引用', '> '],
                ['列表', '- '],
                ['待办', '- [ ] '],
                ['表格', '\n| 项目 | 内容 |\n| --- | --- |\n|  |  |\n'],
              ].map(([name, a, b]) => (
                <button key={name} onClick={() => tools(a, b)}>
                  {name}
                </button>
              ))}
            </div>
          )}
          <div className="nb-paper">
            {mode !== 'preview' && (
              <textarea
                ref={body}
                aria-label="笔记正文"
                placeholder="开始写作，支持 Markdown…"
                value={note.body}
                onChange={(e) => change({ body: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 's' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault()
                    void flush()
                  }
                }}
              />
            )}
            {mode !== 'edit' && (
              <article>
                <Suspense fallback={<p>正在排版…</p>}>
                  <NotePreview body={note.body} />
                </Suspense>
              </article>
            )}
          </div>
          <small className="muted">Markdown · {note.body.trim().length} 字</small>
          {history && (
            <Modal title="历史版本" onClose={() => versions(false)}>
              <div className="stack">
                {!note.versions?.length && <p>编辑后自动保留最近 30 个版本。</p>}
                {note.versions?.map((v, i) => (
                  <details key={v.at + ':' + i}>
                    <summary>
                      {v.at.slice(0, 16).replace('T', ' ')} · {v.title}
                    </summary>
                    <pre style={{ whiteSpace: 'pre-wrap' }}>{v.body}</pre>
                    <button
                      className="btn"
                      disabled={saving || (note.body === v.body && note.title === v.title)}
                      onClick={() => {
                        // Restoring deserves its own checkpoint even inside the autosave window.
                        change({
                          body: v.body,
                          title: v.title,
                          versions: [
                            { title: note.title, body: note.body, at: now() },
                            ...(note.versions || []),
                          ].slice(0, 30),
                        })
                        versions(false)
                      }}
                    >
                      恢复此版本
                    </button>
                  </details>
                ))}
              </div>
            </Modal>
          )}
        </section>
      ) : (
        <section className="nb-empty">
          <Book size={36} />
          <h2>{currentBook?.title || '记事本'}</h2>
          <p>选择一篇笔记，或新建 Markdown 笔记。</p>
          <button className="btn" onClick={() => add()}>
            开始写作
          </button>
          {error}
        </section>
      )}
      {create && (
        <Modal
          title={create.id ? '重命名' : create.parent ? '新建子笔记本' : '新建笔记本'}
          onClose={() => form(undefined)}
        >
          <form
            className="fields"
            onSubmit={(e) => {
              e.preventDefault()
              void run(async () => {
                const title = create.title.trim()
                if (
                  !title ||
                  books.some(
                    (b) => b.title === title && (b.parent || '') === create.parent && b.id !== create.id,
                  )
                )
                  throw Error('请填写未使用的笔记本名称。')
                const f = { ...create, title, id: create.id || crypto.randomUUID() }
                await save({
                  ...settings,
                  updated_at: now(),
                  notebooks: create.id ? books.map((b) => (b.id === f.id ? f : b)) : [...books, f],
                })
                form(undefined)
                pick(f.id)
                if (!draft) select('')
              })
            }}
          >
            <label>
              笔记本名称
              <input
                required
                data-focus
                value={create.title}
                onChange={(e) => form({ ...create, title: e.target.value })}
              />
            </label>
            {error}
            <button className="btn primary" disabled={busy}>
              保存
            </button>
          </form>
        </Modal>
      )}
    </div>
  )
}
