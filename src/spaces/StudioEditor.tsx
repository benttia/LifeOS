import { useEffect, useRef, useState, useMemo } from 'react'
import { Copy, Maximize2, Minimize2, Plus, Trash2 } from 'lucide-react'
import { useLife } from '../life'
import { active, now, type Entry } from '../model'
import { Modal, useAction } from '../ui'
import { tagList } from '../daily/rules'
import { validateNote, variants, writeSpaceNote } from './data'
import { PublishForm } from './publishing/Publish'
import { preparePublication, publicationEdits, validatePublication } from './publishing/rules'
import { StudioAI } from './StudioAI'
import { ReferenceShelf, StudioLinks } from './StudioReferences'
import {
  checkpoint,
  checkedQueue,
  draftFrom,
  isWork,
  removeTopic,
  saveRecovery,
  studioLinks,
  versionChange,
} from './studio'
import type { Manuscript, Space, SpaceNote, StudioRecovery } from './types'

type Props = {
  space: Space
  initial: SpaceNote
  draft?: string
  recovery?: StudioRecovery
  close: (saved?: SpaceNote) => void
}

export function StudioEditor({ space, initial, draft, recovery, close }: Props) {
  const { records, notify, save, busy: writing } = useLife()
  const { busy, run, error } = useAction()
  const notes = useMemo(() => space.entries?.filter((t) => !t.deleted_at) ?? [], [space.entries])
  const old = notes.find((t) => t.id === initial.id)
  const [original] = useState(old)
  const [n, setN] = useState<SpaceNote>(initial)
  const [tags, setTags] = useState(initial.tags?.join(' ') ?? '')
  const [queue, enqueue] = useState<NonNullable<StudioRecovery['queue']>>(recovery?.queue ?? [])
  const [activeId, select] = useState(draft ?? initial.active_draft ?? '')
  const [view, changeView] = useState<'write' | 'publish'>(
    draft === undefined && ['作品', '待发布'].includes(initial.type) ? 'publish' : 'write',
  )
  const [focus, concentrate] = useState(false)
  const [removing, remove] = useState(false)
  const [move, moveTo] = useState('')
  const [discard, ask] = useState(false)
  const [uploading, upload] = useState(false)
  const [dirty, changed] = useState(false)
  const [status, statusText] = useState(recovery ? '已恢复自动草稿' : '')
  const [pending, backingUp] = useState(false)
  const switching = useRef(false)
  const [failed, failure] = useState(false)
  const [copied, copyText] = useState('')
  const [channel, platform] = useState(initial.drafts?.some((d) => d.channel === '抖音') ? '小红书' : '抖音')
  const [dropDraft, askToDrop] = useState('')
  const [origin, from] = useState('base')
  const [speed, setSpeed] = useState(240)
  const [replacement, chooseRange] = useState<{ id: string; start: number; end: number; text: string }>()
  const [revision, history] = useState(0)
  const body = useRef<HTMLTextAreaElement>(null)
  const work = isWork(n)
  const topic = n.type === '选题'
  const wide = work || topic
  const posts = work && view === 'publish'
  const drafts = n.drafts ?? []
  const current = drafts.find((d) => d.id === activeId)
  const item = current ?? n
  const channelLabel = (id: string) => {
    const d = drafts.find((d) => d.id === id)
    if (!d) return ''
    const group = drafts.filter((t) => t.channel === d.channel)
    return (d.channel || '平台稿') + (group.length > 1 ? ' ' + (group.indexOf(d) + 1) : '')
  }
  const finalized = !!item.finalized_at
  const parent = notes.find((t) => t.id === n.topic_id && t.type === '选题')
  const topics = notes.filter((t) => t.type === '选题')
  const targets = notes.filter((t) => t.topic_id === n.id)
  const referenced = useMemo(() => studioLinks(notes).get(n.id), [notes, n.id])
  const changedMaster =
    current && ((current.base_text ?? n.body) !== n.body || (current.base_title ?? n.title) !== n.title)
  const blocked = busy || uploading || pending || writing
  const dirtyRecord = () => {
    changed(true)
    statusText('待自动保存')
  }
  const positions = useRef<Record<string, { caret: number; scroll: number }>>({})
  function remember() {
    const node = body.current
    if (node) positions.current[activeId] = { caret: node.selectionStart, scroll: node.scrollTop }
  }
  function persisted(): SpaceNote {
    remember()
    return {
      ...n,
      ...positions.current[''],
      tags: tagList(tags),
      active_draft: activeId,
      drafts: n.drafts?.map((d) => ({ ...d, ...positions.current[d.id] })),
    }
  }
  function patch(changes: Partial<SpaceNote>, entries?: Entry[]) {
    dirtyRecord()
    setN((prev) => ({ ...prev, ...changes }))
    if (entries?.length)
      enqueue((prev) => {
        const next = new Map(prev.map((p) => [p.next.id, p]))
        for (const entry of entries)
          if (entry.kind === 'task')
            next.set(entry.id, {
              next: entry,
              previous: active(records, 'task').find((t) => t.id === entry.id),
            })
        return [...next.values()]
      })
  }
  function change(fields: Partial<Manuscript>) {
    if (current)
      patch({ drafts: drafts.map((d) => (d.id === current.id ? { ...d, ...fields, updated_at: now() } : d)) })
    else patch(fields)
  }
  function switchTo(id: string) {
    remember()
    if (activeId !== id) switching.current = true
    select(id)
    history(0)
    from('base')
    askToDrop('')
    chooseRange(undefined)
    changeView('write')
  }
  useEffect(() => {
    const node = body.current
    if (!node) return
    const pos = positions.current[activeId] ?? item
    node.setSelectionRange(pos.caret ?? 0, pos.caret ?? 0)
    node.scrollTop = pos.scroll ?? 0
  }, [activeId, posts])
  const conflict = useMemo(
    () =>
      JSON.stringify(old) !== JSON.stringify(original) || (recovery && recovery.original !== old?.updated_at),
    [old, original, recovery],
  )
  const backup = async (leave = false) => {
    if (conflict) throw Error('记录已在其他位置修改，请先复制当前内容。')
    switching.current = false
    backingUp(true)
    failure(false)
    try {
      await save(
        saveRecovery(space, n.id, { note: persisted(), queue, saved_at: now(), original: old?.updated_at }),
      )
      if (leave) close()
      else {
        statusText('已自动保存草稿')
        changed(false)
      }
    } catch (err) {
      failure(true)
      statusText('暂存失败，文字仍在此页。' + String(err))
      if (leave) throw err
    } finally {
      backingUp(false)
    }
  }
  const latest = useRef(n)
  latest.current = n
  const latestTags = useRef(tags)
  latestTags.current = tags
  useEffect(() => {
    if (!dirty || blocked || discard || removing || conflict || failed) return
    const timer = setTimeout(
      () =>
        void backup().then(() => {
          if (latest.current !== n || latestTags.current !== tags) {
            changed(true)
            statusText('待自动保存')
          }
        }),
      switching.current ? 0 : 1400,
    )
    return () => clearTimeout(timer)
  }, [n, tags, activeId, dirty, blocked, discard, removing, conflict, failed, space, queue])
  function dismiss() {
    if (blocked) return
    remember()
    if (dirty || recovery || space.recoveries?.some((r) => r.note.id === n.id)) ask(true)
    else close()
  }
  async function submit() {
    if (conflict) throw Error('记录已在其他位置修改，请复制需要保留的正文后重新打开。')
    const note = persisted()
    note.title = note.title.trim() || note.body.trim().split('\n')[0].slice(0, 80) || current?.title || ''
    if (!note.title && note.drafts?.length) note.title = note.drafts.find((d) => d.title)?.title || ''
    let saved: SpaceNote
    let updated = saveRecovery(space, n.id)
    if (removing && old) {
      saved = { ...old, deleted_at: now() }
      if (old.type === '选题') updated = removeTopic(updated, old.id, move || undefined)
    } else {
      if (topic && note.project_id) note.project_id = note.project_id.trim()
      saved = work ? preparePublication(note, old) : note
      validateNote(space, saved)
      if (work) {
        if (saved.drafts?.some((d) => !d.channel.trim())) throw Error('请给每份平台稿填写平台名称。')
        validatePublication(saved)
        saved = {
          ...saved,
          revisions: versionChange(saved, old),
          drafts: saved.drafts?.map((d) => ({
            ...d,
            revisions: versionChange(
              d,
              old?.drafts?.find((t) => t.id === d.id),
            ),
          })),
        }
      }
      if (saved.topic_id && !topics.some((t) => t.id === saved.topic_id))
        throw Error('主选题已移除，请重新选择或留空。')
    }
    const changes = publicationEdits(active(records, 'goal'), saved, old)
    // Topic tasks are only created on submit. Use the final project selection
    // even if it changed after the task was added to the draft.
    const tasks = topic
      ? queue.map((q) =>
          q.previous ? q : { ...q, next: { ...q.next, project_id: saved.project_id || null } },
        )
      : queue
    await save(
      writeSpaceNote(updated, saved),
      ...changes,
      ...(removing ? [] : checkedQueue(tasks, active(records, 'task'))),
    )
    notify(removing ? '记录已移除' : changes.length ? '记录和目标已更新' : '记录已保存')
    close(saved)
  }
  const mode = topic
    ? 'topic'
    : n.type === '观点'
      ? 'ideas'
      : current?.channel === '抖音'
        ? 'douyin'
        : current?.channel === '小红书'
          ? 'red'
          : 'outline'
  const selected =
    replacement &&
    replacement.id === activeId &&
    item.body.slice(replacement.start, replacement.end) === replacement.text
      ? replacement
      : undefined
  const masterDiff = useMemo(() => {
    if (!changedMaster) return { added: [], removed: [] }
    const previous = new Set((current?.base_text ?? '').split('\n'))
    const latest = new Set(n.body.split('\n'))
    return {
      added: [...latest].filter((p) => p && !previous.has(p)),
      removed: [...previous].filter((p) => p && !latest.has(p)),
    }
  }, [current?.base_text, n.body, changedMaster])
  const sources = [
    {
      id: 'current',
      label: selected ? '正文选段' : current?.channel || n.type,
      text:
        selected?.text ??
        [item.title, item.body, topic ? n.audience : '', topic ? n.thesis : ''].filter(Boolean).join('\n'),
    },
    ...(current ? [{ id: 'base', label: '母稿', text: [n.title, n.body].join('\n') }] : []),
    ...drafts
      .filter((d) => d.id !== current?.id)
      .map((d) => ({ id: d.id, label: d.channel + ' · ' + d.title, text: [d.title, d.body].join('\n') })),
    ...(parent
      ? [
          {
            id: 'topic',
            label: '选题',
            text: [parent.title, parent.audience, parent.thesis, parent.body].join('\n'),
          },
        ]
      : []),
    ...(item.refs ?? []).map((r) => ({ id: r.id, label: r.title, text: [r.title, r.body].join('\n') })),
  ].filter((r) => r.text.trim())
  function accept(text: string) {
    if (finalized) throw Error('请先新建修订稿。')
    change({
      body: selected ? item.body.slice(0, selected.start) + text + item.body.slice(selected.end) : text,
      revisions: checkpoint(item, 'AI 采纳前'),
    })
    chooseRange(undefined)
    history(0)
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(item.title + '\n\n' + item.body)
      copyText('已复制')
    } catch {
      body.current?.select()
      copyText('请按 ⌘C 复制所选正文')
    }
  }
  function unqueue(id: string) {
    enqueue((prev) => prev.filter((q) => q.next.id !== id))
  }
  const association = (
    <StudioLinks
      space={space}
      n={n}
      item={item}
      patch={patch}
      link={(ids) => change({ linked_entries: ids })}
      queued={queue.map((q) => q.next)}
      unqueue={unqueue}
    />
  )
  const charCount = Array.from(item.body.replace(/\s/g, '')).length
  return (
    <Modal
      title={posts ? '发布管理' : work ? '写稿' : topic ? '选题便签' : (old ? '编辑' : '新增') + n.type}
      onClose={dismiss}
    >
      <div
        className={
          'studio-editor fields sp-form' + (wide ? ' studio-wide' : '') + (focus ? ' is-focused' : '')
        }
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 's') {
            e.preventDefault()
            if (!blocked && !removing && !discard) void run(submit)
          }
        }}
      >
        <div className="studio-scroll" inert={busy}>
          {discard ? (
            <div className="stack">
              <h3>离开编辑器</h3>
              <p>草稿可以在创作台恢复。正式保存后才会更新发布、目标和任务。</p>
              <div className="row wrap">
                <button className="btn" onClick={() => ask(false)}>
                  继续编辑
                </button>
                <button
                  className="btn destructive"
                  disabled={blocked}
                  onClick={() =>
                    void run(async () => {
                      if (space.recoveries?.some((r) => r.note.id === n.id))
                        await save(saveRecovery(space, n.id))
                      close()
                    })
                  }
                >
                  放弃修改
                </button>
                <button
                  className="btn primary"
                  disabled={blocked || !!conflict}
                  onClick={() => void run(() => backup(true))}
                >
                  保留草稿并退出
                </button>
              </div>
            </div>
          ) : removing ? (
            <div className="stack">
              <p>
                确认移除「{old?.title}」？{old?.goal_id && '已关联作品目标将同时撤销计数。'}
              </p>
              {old?.type === '选题' && targets.length > 0 && (
                <>
                  <p>受影响的记录 · {targets.map((t) => t.title).join('、')}</p>
                  <label>
                    重新归属
                    <select aria-label="重新归属" value={move} onChange={(e) => moveTo(e.target.value)}>
                      <option value="">保留为未归类 / 独立稿件</option>
                      {topics
                        .filter((t) => t.id !== n.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>
                  </label>
                </>
              )}
              {referenced && (
                <div className="warning">
                  已有 {referenced.size} 条记录引用，历史引文将保留。建议在记录设置中选择归档。
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="studio-controls row wrap">
                {!focus && (
                  <>
                    <select
                      aria-label="记录类型"
                      disabled={
                        !!old ||
                        !!n.posts?.length ||
                        !!drafts.length ||
                        !!n.topic_id ||
                        !!n.refs?.length ||
                        queue.length > 0
                      }
                      value={n.type}
                      onChange={(e) => {
                        const type = e.target.value
                        patch({ type })
                        changeView(['待发布', '作品'].includes(type) ? 'publish' : 'write')
                      }}
                    >
                      {variants.creator.types.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                    <input
                      aria-label="记录日期"
                      type="date"
                      value={n.date}
                      onChange={(e) => patch({ date: e.target.value })}
                    />
                    {work && (
                      <>
                        <div className="seg wrap">
                          <button aria-pressed={!posts && !current} onClick={() => switchTo('')}>
                            母稿
                          </button>
                          {drafts.map((d) => (
                            <button
                              key={d.id}
                              aria-pressed={!posts && activeId === d.id}
                              onClick={() => switchTo(d.id)}
                            >
                              {channelLabel(d.id)}
                              {d.finalized_at ? ' · 定稿' : ''}
                            </button>
                          ))}
                        </div>
                        <button
                          className="btn"
                          aria-pressed={posts}
                          onClick={() => {
                            remember()
                            changeView(posts ? 'write' : 'publish')
                          }}
                        >
                          {posts ? '返回写作' : '发布管理'}
                        </button>
                      </>
                    )}
                  </>
                )}
                {wide && !posts && (
                  <button className="link" onClick={() => concentrate(!focus)}>
                    {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    {focus ? '显示参考栏' : '专注写作'}
                  </button>
                )}
              </div>
              {posts ? (
                <div className="studio-release">
                  <div className="stack">
                    <label>
                      标题
                      <input
                        aria-label="标题"
                        value={n.title}
                        readOnly={!!n.finalized_at}
                        maxLength={120}
                        onChange={(e) => patch({ title: e.target.value })}
                      />
                    </label>
                    <PublishForm
                      space={space}
                      n={n}
                      patch={patch}
                      queued={queue.map((q) => q.next)}
                      onUploading={upload}
                      onUnqueue={unqueue}
                    />
                  </div>
                  <aside className="stack">{association}</aside>
                </div>
              ) : (
                <div className="studio-layout">
                  <div className="studio-sheet">
                    <input
                      className="studio-heading"
                      aria-label="标题"
                      data-focus
                      readOnly={finalized}
                      placeholder={
                        current
                          ? '平台标题'
                          : topic
                            ? '想写一个什么问题？'
                            : work
                              ? '给这篇稿子起个名字'
                              : '标题'
                      }
                      maxLength={120}
                      value={item.title}
                      onChange={(e) => change({ title: e.target.value })}
                    />
                    {topic && !focus && (
                      <>
                        <input
                          aria-label="读者问题"
                          placeholder="写给谁？他们遇到了什么问题？"
                          value={n.audience ?? ''}
                          onChange={(e) => patch({ audience: e.target.value })}
                        />
                        <input
                          aria-label="核心观点"
                          placeholder="我想传达的核心观点"
                          value={n.thesis ?? ''}
                          onChange={(e) => patch({ thesis: e.target.value })}
                        />
                      </>
                    )}
                    <textarea
                      aria-label="内容或稿件"
                      className="studio-body"
                      ref={body}
                      readOnly={finalized}
                      rows={wide ? 9 : 5}
                      style={{ fontSize: n.font_size ?? 17, lineHeight: n.leading ?? 1.95 }}
                      placeholder={
                        work
                          ? '从第一句话开始…'
                          : topic
                            ? '写下切入角度、提纲或随想…'
                            : '记录原话、摘录或想法…'
                      }
                      value={item.body}
                      onChange={(e) => change({ body: e.target.value })}
                    />
                    <div className="row wrap studio-meter">
                      <small>{charCount} 字符</small>
                      {wide && (
                        <>
                          <select
                            aria-label="正文字号"
                            value={n.font_size ?? 17}
                            onChange={(e) => patch({ font_size: Number(e.target.value) })}
                          >
                            {[15, 17, 19, 21, 23].map((s) => (
                              <option key={s} value={s}>
                                {s} px
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label="正文行距"
                            value={n.leading ?? 1.95}
                            onChange={(e) => patch({ leading: Number(e.target.value) })}
                          >
                            {[1.6, 1.95, 2.3].map((s) => (
                              <option key={s} value={s}>
                                行距 {s}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      {current?.channel === '抖音' && (
                        <>
                          <select
                            aria-label="口播语速"
                            value={speed}
                            onChange={(e) => setSpeed(+e.target.value)}
                          >
                            {[180, 210, 240, 270, 300].map((s) => (
                              <option key={s} value={s}>
                                {s} 字/分
                              </option>
                            ))}
                          </select>
                          <small>约 {Math.ceil((charCount * 60) / speed)} 秒</small>
                        </>
                      )}
                      <button className="link" onClick={copy}>
                        <Copy size={14} />
                        {copied || '复制'}
                      </button>
                    </div>
                    {work && (
                      <div className="row wrap">
                        <button
                          className="link"
                          onClick={() =>
                            change({
                              finalized_at: finalized ? undefined : now(),
                              revisions: checkpoint(item, finalized ? '修订前定稿' : '定稿'),
                            })
                          }
                        >
                          {finalized ? '另起修订稿' : '保存定稿'}
                        </button>
                        {!finalized && (
                          <button
                            className="link"
                            onClick={() => change({ revisions: checkpoint(item, '手动留存') })}
                          >
                            保留版本
                          </button>
                        )}
                        <small>
                          {finalized
                            ? '已定稿，修订后可继续编辑。'
                            : current?.channel === '抖音'
                              ? '短句开场，方括号中可写停顿和画面提示。'
                              : current?.channel === '小红书'
                                ? '标题补充场景，正文列出读者可以照做的步骤。'
                                : '各平台稿独立修改，发布记录保留原文。'}
                        </small>
                      </div>
                    )}
                    {item.revisions?.length ? (
                      <details className="studio-history">
                        <summary>版本记录 · {item.revisions.length}</summary>
                        <small>保存最近 30 个版本。还原前保留当前内容。</small>
                        <select
                          aria-label="选择历史版本"
                          value={revision}
                          onChange={(e) => history(Number(e.target.value))}
                        >
                          {item.revisions.map((r, index) => (
                            <option value={index} key={index}>
                              {r.date.slice(0, 16).replace('T', ' ')} · {r.reason} · {r.title}
                            </option>
                          ))}
                        </select>
                        <p>{item.revisions[revision]?.body}</p>
                        <button
                          className="link"
                          disabled={finalized}
                          onClick={() => {
                            const prev = item.revisions?.[revision]
                            if (prev) {
                              change({
                                title: prev.title,
                                body: prev.body,
                                refs: prev.refs,
                                revisions: checkpoint(item, '还原前'),
                              })
                              history(0)
                            }
                          }}
                        >
                          还原此版本
                        </button>
                      </details>
                    ) : null}
                    {current && changedMaster && (
                      <details className="studio-history">
                        <summary>母稿有改动 · 查看差异</summary>
                        {n.title !== current.base_title && (
                          <div className="between wrap">
                            {current.base_title} → {n.title}
                            <button
                              disabled={finalized}
                              className="link"
                              onClick={() =>
                                change({ title: n.title, revisions: checkpoint(item, '采用标题前') })
                              }
                            >
                              采用新标题
                            </button>
                          </div>
                        )}
                        {masterDiff.removed.map((p, i) => (
                          <p key={i}>原段落 · {p}</p>
                        ))}
                        {masterDiff.added.map((p, i) => (
                          <div key={i}>
                            <p>新段落 · {p}</p>
                            <button
                              disabled={finalized}
                              className="link"
                              onClick={() =>
                                change({
                                  body: selected
                                    ? item.body.slice(0, selected.start) + p + item.body.slice(selected.end)
                                    : item.body + '\n' + p,
                                  revisions: checkpoint(item, '采用段落前'),
                                })
                              }
                            >
                              {selected ? '替换已选文字' : '追加到当前稿'}
                            </button>
                          </div>
                        ))}
                        <button
                          className="link"
                          onClick={() =>
                            patch({
                              drafts: drafts.map((d) =>
                                d.id === current.id ? { ...d, base_text: n.body, base_title: n.title } : d,
                              ),
                            })
                          }
                        >
                          已核对母稿
                        </button>
                      </details>
                    )}
                    {!finalized && (wide || n.type === '观点') && (
                      <div className="studio-ai-row row wrap">
                        <button
                          className="link"
                          onClick={() => {
                            const node = body.current!
                            if (selected) chooseRange(undefined)
                            else if (node.selectionEnd > node.selectionStart)
                              chooseRange({
                                id: activeId,
                                start: node.selectionStart,
                                end: node.selectionEnd,
                                text: item.body.slice(node.selectionStart, node.selectionEnd),
                              })
                            else {
                              node.focus()
                              node.setSelectionRange(0, item.body.split('\n')[0].length)
                              if (node.selectionEnd)
                                chooseRange({
                                  id: activeId,
                                  start: 0,
                                  end: node.selectionEnd,
                                  text: item.body.slice(0, node.selectionEnd),
                                })
                            }
                          }}
                        >
                          {selected ? '取消选段 · ' + selected.text.length + ' 字符' : '只改选中段落'}
                        </button>
                        <StudioAI
                          stage={mode}
                          sources={sources}
                          acceptLabel={selected ? '替换选段' : '替换当前正文'}
                          onAccept={accept}
                        />
                      </div>
                    )}
                  </div>
                  {!focus && (
                    <aside className="studio-sidebar stack">
                      {work && (
                        <div className="stack studio-new-draft">
                          <b>新增平台稿</b>
                          <div className="row">
                            <select
                              aria-label="平台稿渠道"
                              value={channel}
                              onChange={(e) => platform(e.target.value)}
                            >
                              <option>抖音</option>
                              <option>小红书</option>
                              <option>公众号</option>
                              <option>视频号</option>
                              <option>微博</option>
                              <option>其他</option>
                            </select>
                            <select
                              aria-label="稿件起点"
                              value={origin}
                              onChange={(e) => from(e.target.value)}
                            >
                              <option value="base">从母稿</option>
                              <option value="blank">空白</option>
                              {drafts.map((d) => (
                                <option key={d.id} value={d.id}>
                                  从{channelLabel(d.id)}
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            className="btn"
                            onClick={() => {
                              const d = draftFrom(
                                channel,
                                n,
                                origin === 'base' ? n : drafts.find((d) => d.id === origin),
                              )
                              patch({ drafts: [...drafts, d] })
                              switchTo(d.id)
                              platform(channel === '抖音' ? '小红书' : '抖音')
                            }}
                          >
                            <Plus />
                            新建{channel}稿
                          </button>
                          {current && (
                            <label>
                              平台名称
                              <input
                                maxLength={40}
                                value={current.channel}
                                readOnly={finalized}
                                onChange={(e) =>
                                  patch({
                                    drafts: drafts.map((d) =>
                                      d.id === current.id ? { ...d, channel: e.target.value } : d,
                                    ),
                                  })
                                }
                              />
                            </label>
                          )}
                          {current &&
                            !n.posts?.some((p) => p.draft_id === current.id) &&
                            (dropDraft === current.id ? (
                              <div className="warning">
                                将移除此平台稿及其版本记录。母稿和其他稿件保留。
                                <div className="row wrap">
                                  <button className="link" onClick={() => askToDrop('')}>
                                    取消
                                  </button>
                                  <button
                                    className="link danger"
                                    onClick={() => {
                                      patch({ drafts: drafts.filter((t) => t.id !== current.id) })
                                      switchTo('')
                                    }}
                                  >
                                    确认移除此稿
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button className="link danger" onClick={() => askToDrop(current.id)}>
                                移除此平台稿
                              </button>
                            ))}
                        </div>
                      )}
                      {(work || n.type === '素材') && (
                        <label>
                          主选题
                          <select
                            aria-label="主选题"
                            value={n.topic_id ?? ''}
                            onChange={(e) => patch({ topic_id: e.target.value || undefined })}
                          >
                            <option value="">{work ? '独立稿件' : '待归类'}</option>
                            {topics.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.title}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {parent && (
                        <div className="studio-topic">
                          <p>{parent.thesis || parent.audience || parent.body || parent.title}</p>
                          {parent.refs?.map((r) => (
                            <details key={r.id}>
                              <summary>{r.title}</summary>
                              <p>{r.body}</p>
                            </details>
                          ))}
                          <small>
                            选题素材 ·{' '}
                            {
                              notes.filter(
                                (t) =>
                                  t.type === '素材' &&
                                  (t.topic_id === parent.id || parent.refs?.some((r) => r.id === t.id)),
                              ).length
                            }{' '}
                            份
                          </small>
                        </div>
                      )}
                      {topic && (
                        <label>
                          素材缺口
                          <input
                            value={n.gaps ?? ''}
                            placeholder="还差哪些例子或证据"
                            onChange={(e) => patch({ gaps: e.target.value })}
                          />
                        </label>
                      )}
                      {n.type === '素材' && (
                        <>
                          <label>
                            作者
                            <input
                              value={n.author ?? ''}
                              onChange={(e) => patch({ author: e.target.value })}
                            />
                          </label>
                          <label>
                            使用说明与授权备注
                            <textarea
                              rows={2}
                              value={n.rights ?? ''}
                              onChange={(e) => patch({ rights: e.target.value })}
                            />
                          </label>
                          <label className="studio-checkbox">
                            <input
                              type="checkbox"
                              checked={!!n.verified}
                              onChange={(e) => patch({ verified: e.target.checked })}
                            />
                            来源已核实
                          </label>
                        </>
                      )}
                      {!finalized && (wide || n.type === '观点') && (
                        <ReferenceShelf space={space} n={n} item={item} change={(refs) => change({ refs })} />
                      )}
                      {finalized &&
                        item.refs?.map((r) => (
                          <details key={r.id}>
                            <summary>{r.title}</summary>
                            <p>{r.body}</p>
                          </details>
                        ))}
                      <details open={!wide}>
                        <summary>记录设置</summary>
                        <div className="stack">
                          <label>
                            来源或素材位置
                            <input
                              placeholder="原文链接、书名或文件位置"
                              value={n.source ?? ''}
                              maxLength={500}
                              onChange={(e) => patch({ source: e.target.value })}
                            />
                          </label>
                          <label>
                            标签
                            <input
                              value={tags}
                              placeholder="空格或逗号分隔"
                              onChange={(e) => {
                                setTags(e.target.value)
                                dirtyRecord()
                              }}
                            />
                          </label>
                          <div className="row wrap">
                            <label className="studio-checkbox">
                              <input
                                type="checkbox"
                                checked={!!n.shelved}
                                onChange={(e) => patch({ shelved: e.target.checked })}
                              />
                              归档
                            </label>
                            <label className="studio-checkbox">
                              <input
                                type="checkbox"
                                checked={!!n.favorite}
                                onChange={(e) => patch({ favorite: e.target.checked })}
                              />
                              收藏
                            </label>
                          </div>
                        </div>
                      </details>
                      {association}
                    </aside>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <div className="studio-foot">
          {error}
          {conflict && (
            <div className="warning">
              记录已在其他位置修改，当前文字保留在这里，复制后再重新打开。
              <details>
                <summary>查看当前资料库中的记录</summary>
                <p>
                  {old?.title}　{old?.body}
                </p>
              </details>
            </div>
          )}
          {!discard && (
            <div className="between wrap">
              {old ? (
                <button className="link danger" disabled={blocked} onClick={() => remove(!removing)}>
                  <Trash2 size={15} />
                  {removing ? '取消移除' : '移除记录'}
                </button>
              ) : (
                <span />
              )}
              <small role="status">{pending ? '正在保存草稿…' : status}</small>
              {failed && (
                <button disabled={blocked} className="link" onClick={() => void backup()}>
                  重试自动保存
                </button>
              )}
              <button
                className={'btn ' + (removing ? 'destructive' : 'primary')}
                disabled={blocked || !!conflict}
                onClick={() => void run(submit)}
              >
                {removing ? '确认移除' : '保存记录'}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
