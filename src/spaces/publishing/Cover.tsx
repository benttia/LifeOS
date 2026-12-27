import { useEffect, useState, useRef } from 'react'
import { ImagePlus, Maximize2 } from 'lucide-react'
import { Modal, useAction } from '../../ui'
import { readCover, saveCover } from '../covers'
import type { Publication } from '../types'
import { replaceCover } from './rules'

function Original({ reference, title, close }: { reference: string; title: string; close: () => void }) {
  const [source, show] = useState<string>()
  useEffect(() => {
    let active = true
    void readCover(reference, false)
      .then((data) => {
        if (active) show(data)
      })
      .catch(() => {
        if (active) show('')
      })
    return () => {
      active = false
    }
  }, [reference])
  return (
    <Modal title={title} onClose={close}>
      {source ? (
        <img className="pub-original" src={source} alt={title + '的原图'} onError={() => show('')} />
      ) : (
        <p>{source === undefined ? '正在读取原图…' : '原图缺失或损坏，请重新选取原文件。'}</p>
      )}
    </Modal>
  )
}

function Reconnect({ reference, refresh }: { reference: string; refresh: () => void }) {
  const { busy, error, run } = useAction()
  return (
    <div className="pub-fields">
      <small>图片缺失</small>
      <label className="btn pub-upload">
        重新定位
        <input
          disabled={busy}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file)
              void run(async () => {
                if ((await saveCover(file)) !== reference) throw Error('请选取与原图一致的文件。')
                refresh()
              })
          }}
        />
      </label>
      {error}
    </div>
  )
}
export function Cover({ post, title }: { post: Publication; title: string }) {
  const [source, show] = useState<string>()
  const [zoom, open] = useState(false)
  const [revision, refresh] = useState(0)
  useEffect(() => {
    let active = true
    show(undefined)
    if (post.cover)
      void readCover(post.cover)
        .then((data) => {
          if (active) show(data)
        })
        .catch(() => {
          if (active) show('')
        })
    return () => {
      active = false
    }
  }, [post.cover, post.covered_at, revision])
  if (post.cover && source === '')
    return <Reconnect reference={post.cover} refresh={() => refresh((v) => v + 1)} />
  if (!post.cover || !source)
    return (
      <div className="pub-cover pub-empty">
        {!post.cover
          ? post.skip_cover
            ? '无需封面'
            : post.snapshot?.legacy || !post.status
              ? '历史无图'
              : '待补封面'
          : '读取中'}
      </div>
    )
  return (
    <>
      <button
        type="button"
        className="pub-cover"
        onClick={() => open(true)}
        aria-label={'放大封面 · ' + title}
      >
        <img src={source} alt={title + '的封面'} onError={() => show('')} />
        <Maximize2 size={13} />
      </button>
      {zoom && <Original title={title} reference={post.cover} close={() => open(false)} />}
    </>
  )
}

export function CoverChooser({
  post,
  title,
  change,
  onUploading,
}: {
  post: Publication
  title: string
  change: (p: Publication) => void
  onUploading?: (busy: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, show] = useState('')
  const latest = useRef({ post, change })
  latest.current = { post, change }
  const loading = useRef(false)
  useEffect(
    () => () => {
      loading.current = false
    },
    [],
  )
  async function pick(file?: File) {
    if (!file || loading.current) return
    loading.current = true
    onUploading?.(true)
    setBusy(true)
    show('')
    try {
      const cover = await saveCover(file)
      if (loading.current) latest.current.change(replaceCover(latest.current.post, cover, title))
    } catch (e) {
      show(e instanceof Error ? e.message : String(e))
    } finally {
      loading.current = false
      setBusy(false)
      onUploading?.(false)
    }
  }
  return (
    <div
      className="pub-picker"
      tabIndex={0}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        void pick(e.dataTransfer.files[0])
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault()
          void pick(e.clipboardData.files[0])
        }
      }}
    >
      <Cover key={post.cover} post={post} title={title} />
      <div className="pub-fields">
        <label className="btn pub-upload">
          <ImagePlus size={14} />
          {busy ? '正在保存' : post.cover ? '更换封面' : '选取封面'}
          <input
            disabled={busy}
            type="file"
            aria-label={'选取封面 · ' + (post.channel || '新平台')}
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              void pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <small>也可拖入或粘贴 JPG、PNG、WebP</small>
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() =>
            change(post.skip_cover ? { ...post, skip_cover: false } : replaceCover(post, undefined, title))
          }
        >
          {post.skip_cover ? '改为待补' : '无需封面'}
        </button>
        {error && (
          <span role="alert" className="danger">
            {error}
          </span>
        )}
      </div>
    </div>
  )
}
