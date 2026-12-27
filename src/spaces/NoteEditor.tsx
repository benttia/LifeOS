import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useLife } from '../life'
import { active } from '../model'
import { Modal, useAction } from '../ui'
import { tagList } from '../daily/rules'
import { associatedEntries, validateNote, variants, writeSpaceNote } from './data'
import type { Space, SpaceNote } from './types'

// The selected source file is never modified. A small local copy keeps camera metadata out of Markdown.
async function preview(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw Error('请选择 JPG、PNG 或 WebP 图片。')
  if (file.size > 12 * 1024 * 1024) throw Error('图片大于 12 MB，请先选择较小的图片。')
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('图片读取失败，请重新选择。'))
    reader.readAsDataURL(file)
  })
  const img = new Image()
  img.src = src
  await img.decode()
  const scale = Math.min(1, 640 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法读取图片。')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const result = canvas.toDataURL('image/jpeg', 0.75)
  if (result.length > 420000) throw Error('请选用更小的照片。')
  return result
}

export { publicationEdits } from './publishing/rules'
export function NoteEditor({
  space,
  initial,
  close,
}: {
  space: Space
  initial: SpaceNote
  close: () => void
}) {
  const { records, save, notify } = useLife()
  const { run, error, busy } = useAction()
  const [n, setN] = useState(initial)
  const [tags, setTags] = useState((initial.tags ?? []).join(' '))
  const [removing, setRemoving] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [query, setQuery] = useState('')
  const linked = useMemo(
    () => (space.variant === 'archive' ? [] : associatedEntries(records, space)),
    [records, space],
  )
  const available = linked.filter(
    (entry) =>
      n.linked_entries?.includes(entry.id) ||
      (entry.date + entry.type + entry.name).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const v = space.variant ?? 'custom'
  const old = space.entries?.find((e) => e.id === initial.id)
  const sourceItems = [
    ...(space.modules.includes('journal') ? active(records, 'journal') : []),
    ...(space.modules.includes('projects') ? active(records, 'project') : []),
  ]
  const patch = (fields: Partial<SpaceNote>) => setN((prev) => ({ ...prev, ...fields }))
  function numberField(
    key: 'total' | 'correct' | 'score' | 'weight' | 'waist' | 'hip' | 'minutes',
    label: string,
    min = 0,
    step = 1,
    max = 100000,
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          min={min}
          step={step}
          max={max}
          value={n[key] ?? ''}
          onChange={(e) => patch({ [key]: e.target.value === '' ? undefined : e.target.valueAsNumber })}
        />
      </label>
    )
  }
  async function submit() {
    if (old && initial.updated_at !== old.updated_at) throw Error('记录已经变化，请重新打开。')
    const item = {
      ...n,
      title: n.title.trim(),
      tags: tagList(tags),
      deleted_at: removing ? new Date().toISOString() : null,
    }
    if (!removing) validateNote(space, item)
    if (v === 'exam' && !['练习', '模拟考试'].includes(n.type)) {
      item.total = undefined
      item.correct = undefined
      item.score = undefined
      item.minutes = undefined
    }
    if (v === 'wellness' && n.type !== '身体记录') {
      item.weight = undefined
      item.hip = undefined
      item.waist = undefined
    }
    if (v === 'wellness' && !['运动', '训练计划'].includes(n.type)) item.minutes = undefined
    await save(writeSpaceNote(space, item))
    notify(removing ? '记录已移除' : '记录已保存')
    close()
  }
  function dismiss() {
    if (busy) return
    if (n !== initial || tags !== (initial.tags ?? []).join(' ')) setDiscard(true)
    else close()
  }
  return (
    <Modal title={old ? '编辑专属记录' : '新增专属记录'} onClose={dismiss}>
      {discard ? (
        <div className="stack">
          <p>有尚未保存的修改，确定要离开吗？</p>
          <div className="between">
            <button className="btn" onClick={() => setDiscard(false)}>
              继续编辑
            </button>
            <button className="btn destructive" onClick={close}>
              放弃修改
            </button>
          </div>
        </div>
      ) : (
        <form
          className="fields sp-form"
          onSubmit={(e) => {
            e.preventDefault()
            void run(submit)
          }}
        >
          <div className="form-grid">
            <label>
              记录类型
              <select value={n.type} onChange={(e) => patch({ type: e.target.value })}>
                {variants[v].types.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              记录日期
              <input type="date" value={n.date} required onChange={(e) => patch({ date: e.target.value })} />
            </label>
          </div>
          <label>
            标题
            <input
              required
              data-focus
              value={n.title}
              maxLength={120}
              placeholder={
                {
                  creator: '选题或作品名',
                  exam: '考试或复习内容',
                  wellness: '训练或记录名称',
                  archive: '给这张卡片起个名字',
                  custom: '',
                }[v]
              }
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          {v === 'exam' && (
            <>
              <div className="form-grid">
                <label>
                  科目
                  <input
                    value={n.subject ?? ''}
                    maxLength={40}
                    onChange={(e) => patch({ subject: e.target.value })}
                    placeholder="行测"
                  />
                </label>
                <label>
                  模块
                  <input
                    value={n.unit ?? ''}
                    maxLength={60}
                    onChange={(e) => patch({ unit: e.target.value })}
                    placeholder="判断推理 · 图形推理"
                  />
                </label>
              </div>
              {['练习', '模拟考试'].includes(n.type) && (
                <div className="form-grid">
                  {numberField('total', '题量', 1)}
                  {numberField('correct', '答对题数')}
                  {numberField('score', '成绩', 0, 0.1)}
                  {numberField('minutes', '用时（分钟）', 1, 1, 1440)}
                </div>
              )}
            </>
          )}
          {(v === 'exam' || v === 'wellness') && (
            <label>
              阶段
              <input
                value={n.stage ?? ''}
                maxLength={60}
                onChange={(e) => patch({ stage: e.target.value })}
              />
            </label>
          )}
          {v === 'wellness' && (
            <>
              {n.type === '身体记录' && (
                <div className="form-grid">
                  {numberField('weight', '体重（kg）', 0.01, 0.01, 1000)}
                  {numberField('waist', '腰围（cm）', 0.1, 0.1, 500)}
                  {numberField('hip', '臀围（cm）', 0.1, 0.1, 500)}
                </div>
              )}
              {['运动', '训练计划'].includes(n.type) && numberField('minutes', '时长（分钟）', 1, 1, 1440)}
              <label>
                阶段照片
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void run(async () => patch({ photo: await preview(f) }))
                  }}
                />
              </label>
              <small className="muted">
                在本机生成最长边 640 像素的预览图，随资料库明文保存。原图留在原位置。
              </small>
              {n.photo && (
                <div className="between">
                  <img className="sp-thumb" src={n.photo} alt="阶段照片预览" />
                  <button type="button" className="link danger" onClick={() => patch({ photo: undefined })}>
                    移除照片
                  </button>
                </div>
              )}
            </>
          )}
          {v === 'archive' && !!sourceItems.length && (
            <label>
              关联出处
              <select
                value={n.source_id ?? ''}
                onChange={(e) =>
                  patch({
                    source_id: e.target.value,
                    source: sourceItems.find((r) => r.id === e.target.value)?.title || '',
                  })
                }
              >
                <option value="">手动注明</option>
                {sourceItems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {v === 'archive' && (
            <label>
              来源或素材位置
              <input
                value={n.source ?? ''}
                maxLength={500}
                onChange={(e) => patch({ source: e.target.value })}
                placeholder="书名、原文链接或本地文件位置"
              />
            </label>
          )}
          {v === 'archive' && !!space.entries?.some((t) => !t.deleted_at && t.id !== n.id) && (
            <fieldset>
              <legend>关联卡片</legend>
              {space.entries
                .filter((t) => !t.deleted_at && t.id !== n.id)
                .map((t) => (
                  <label key={t.id}>
                    <input
                      type="checkbox"
                      checked={n.related?.includes(t.id) ?? false}
                      onChange={(e) =>
                        patch({
                          related: e.target.checked
                            ? [...(n.related ?? []), t.id]
                            : n.related?.filter((id) => id !== t.id),
                        })
                      }
                    />
                    {t.title}
                  </label>
                ))}
            </fieldset>
          )}
          {v !== 'archive' && space.modules.includes('projects') && (
            <label>
              关联项目
              <input
                list="sp-projects"
                value={n.project_id ?? ''}
                onChange={(e) => patch({ project_id: e.target.value })}
                maxLength={60}
              />
              <datalist id="sp-projects">
                {active(records, 'project').map((p) => (
                  <option key={p.id}>{p.title}</option>
                ))}
              </datalist>
              <small>选择项目后可查看该项目对应的实际用时和费用。</small>
            </label>
          )}
          {linked.length > 0 && (
            <details className="sp-links">
              <summary>
                关联本区记录（已选 {linked.filter((e) => n.linked_entries?.includes(e.id)).length}）
              </summary>
              <input
                type="search"
                aria-label="查找可关联的记录"
                placeholder="输入名称、类型或日期"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <fieldset>
                {available.map((entry) => (
                  <label key={entry.id}>
                    <input
                      type="checkbox"
                      checked={n.linked_entries?.includes(entry.id) ?? false}
                      onChange={(e) =>
                        patch({
                          linked_entries: e.target.checked
                            ? [...(n.linked_entries ?? []), entry.id]
                            : n.linked_entries?.filter((id) => id !== entry.id),
                        })
                      }
                    />
                    {entry.date} · {entry.type} · {entry.name}
                  </label>
                ))}
                {!available.length && <small>没有匹配的记录。</small>}
              </fieldset>
              <small className="muted">使用现有记录汇总本条投入，保留原有项目及账本明细。</small>
            </details>
          )}
          <label>
            {v === 'exam' && n.type === '错题' ? '错题与解析' : '内容'}
            <textarea
              value={n.body}
              placeholder="记录细节、思考或下一步"
              rows={5}
              onChange={(e) => patch({ body: e.target.value })}
            />
          </label>
          <label>
            标签
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="空格或逗号分隔" />
          </label>
          {removing && <div className="warning">确认移除这条记录？</div>}
          {error}
          <div className="between">
            {old ? (
              <button type="button" className="link danger" onClick={() => setRemoving(!removing)}>
                <Trash2 />
                {removing ? '取消移除' : '移除记录'}
              </button>
            ) : (
              <span />
            )}
            <button type="submit" className={'btn ' + (removing ? 'destructive' : 'primary')} disabled={busy}>
              {removing ? '确认移除' : '保存记录'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
