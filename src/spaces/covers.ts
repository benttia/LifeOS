import { command, desktop } from '../library'

// Only the desktop vault persists originals. Browser preview lives in memory.
const preview = new Map<string, string>()
export async function saveCover(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('请选择 JPG、PNG 或 WebP 封面。')
  if (!file.size || file.size > 16 * 1024 * 1024) throw Error('请选择不超过 16 MB 的非空图片。')
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('读取图片失败，请重新选择文件。'))
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = data
  try {
    await image.decode()
  } catch {
    throw Error('图片无法解码，请重新选择文件。')
  }
  if (desktop) return command<string>('save_cover', { data })
  const ref = 'temporary-' + crypto.randomUUID()
  preview.set(ref, data)
  return ref
}
export async function readCover(reference: string, thumbnail = true): Promise<string> {
  if (desktop) return command<string>('read_cover', { reference, thumbnail })
  const data = preview.get(reference)
  if (!data) throw Error('找不到临时封面，请重新选择。')
  return data
}
