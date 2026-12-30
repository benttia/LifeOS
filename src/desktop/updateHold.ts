// Ask every floating window to suspend input and acknowledge its draft state.
// Only a per-attempt ID and a Boolean cross the bridge, never draft contents.
export function updateHold() {
  let probe = ''
  let receive: ((label: string, dirty: boolean) => void) | undefined
  return {
    get id() {
      return probe
    },
    acknowledge(label: string, id: string, dirty: boolean) {
      if (id === probe) receive?.(label, dirty)
    },
    async acquire(labels: string[], publish: () => Promise<unknown>, release: () => void) {
      if (probe) throw Error('已有更新正在进行。')
      probe = crypto.randomUUID()
      const pending = new Set(labels)
      const unlock = () => {
        probe = ''
        release()
      }
      let timer = 0
      try {
        if (pending.size)
          await new Promise<void>((resolve, reject) => {
            timer = window.setTimeout(() => reject(Error('未能确认桌面浮窗状态，请检查浮窗后重试。')), 5000)
            receive = (label, dirty) => {
              if (!pending.delete(label)) return
              if (dirty) reject(Error('桌面浮窗还有未提交的内容，请先保存或清空输入。'))
              else if (!pending.size) resolve()
            }
            void publish().catch(reject)
          })
        return unlock
      } catch (e) {
        unlock()
        throw e
      } finally {
        clearTimeout(timer)
        receive = undefined
      }
    },
  }
}
