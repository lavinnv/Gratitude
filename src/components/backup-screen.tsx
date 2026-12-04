import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  MAX_BACKUP_BYTES,
  backupErrorMessage,
  backupFilename,
  describeRestore,
  entriesForBackup,
  mergePlan,
  parseBackup,
  serializeBackup,
  type RestoreChoice,
} from '@/lib/backup'
import { handoffBackup } from '@/lib/save-backup'
import type { GratitudeEntry } from '@/lib/storage'

type Notice = { tone: 'ok' | 'err'; text: string }

type BackupScreenProps = {
  entries: GratitudeEntry[]
  unreadable: boolean
  onClose: () => void
  onRestore: (entries: GratitudeEntry[]) => boolean
}

export function BackupScreen({ entries, unreadable, onClose, onRestore }: BackupScreenProps) {
  const [notice, setNotice] = useState<Notice | null>(null)
  const [incoming, setIncoming] = useState<GratitudeEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    alive.current = true
    headingRef.current?.focus()
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (!notice && !incoming) return
    resultRef.current?.scrollIntoView({ block: 'nearest' })
  }, [notice, incoming])

  const plan = incoming ? mergePlan(entries, incoming) : null
  const copy = plan ? describeRestore(plan) : null
  const choosing = Boolean(copy?.keepLocalLabel || copy?.preferBackupLabel)

  async function save() {
    if (unreadable || busy) return
    setBusy(true)
    setNotice(null)
    const current = entries
    const json = serializeBackup(current, Date.now())
    const savedCount = entriesForBackup(current).length
    let result: Awaited<ReturnType<typeof handoffBackup>>
    try {
      result = await handoffBackup(json, backupFilename(new Date()))
    } catch {
      result = 'failed'
    }
    if (!alive.current) return
    setBusy(false)
    if (result === 'cancelled') return
    if (result === 'failed') {
      setNotice({ tone: 'err', text: '没能把备份交出去。请再试一次。' })
      return
    }
    const where =
      result === 'shared'
        ? '如果刚才存进了 Dateien，这份就留好了。'
        : '请到下载的文件里把这一份收好。'
    const amount =
      savedCount === 0 ? '现在还没有记下的内容，所以这份备份是空的。' : `一共 ${savedCount} 笔。`
    setNotice({ tone: 'ok', text: `备份好了，${amount}${where}` })
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || unreadable) return
    setNotice(null)
    setIncoming(null)
    if (file.size > MAX_BACKUP_BYTES) {
      setNotice({ tone: 'err', text: backupErrorMessage('too-large') })
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      if (!alive.current) return
      setNotice({ tone: 'err', text: backupErrorMessage('unreadable') })
      return
    }
    if (!alive.current) return
    const parsed = parseBackup(text)
    if (!parsed.ok) {
      setNotice({ tone: 'err', text: backupErrorMessage(parsed.reason) })
      return
    }
    setIncoming(parsed.entries)
  }

  function apply(choice: RestoreChoice) {
    if (!incoming || unreadable || busy) return
    const latest = mergePlan(entries, incoming)
    const next = choice === 'keep-local' ? latest.keepingLocal : latest.preferringBackup
    const changed = choice === 'keep-local' ? latest.keepLocalChanges : latest.preferBackupChanges
    if (!changed) {
      setIncoming(null)
      setNotice({ tone: 'ok', text: describeRestore(latest).lines.join('') })
      return
    }
    if (!onRestore(next)) {
      setNotice({ tone: 'err', text: '没能存在这台设备上。记录没有改动。' })
      return
    }
    setIncoming(null)
    setNotice({ tone: 'ok', text: '恢复好了。' })
  }

  return (
    <div
      className="fixed right-0 left-0 mx-auto flex w-full max-w-lg flex-col bg-background text-foreground"
      style={{ top: 'var(--app-top, 0px)', height: 'var(--app-height, 100dvh)' }}
    >
      <header className="shrink-0 px-5 pt-[calc(env(safe-area-inset-top)+0.9rem)] pb-2">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-[1.7rem] leading-none font-medium outline-none"
          >
            备份与恢复
          </h1>
          <Button
            type="button"
            variant="ghost"
            className="h-11 shrink-0 rounded-full px-3 text-base"
            onClick={onClose}
          >
            返回
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <p className="text-base leading-7 text-muted-foreground">
          这份文件是备份。清除 Safari 的网站数据，或者换了一部手机，这里的记录会消失。只有再从这份文件恢复，才能找回来。
        </p>

        {unreadable ? (
          <p role="alert" className="mt-6 text-base leading-7 text-primary">
            原来的记录暂时读不出来。为避免盖掉它们，现在还不能备份，也不能恢复。
          </p>
        ) : (
          <div className="mt-8 flex flex-col gap-3">
            <Button
              type="button"
              disabled={busy}
              className="h-14 w-full rounded-full text-base"
              onClick={() => void save()}
            >
              保存一份备份
            </Button>
            <p className="text-sm leading-6 text-muted-foreground">{saveHint()}</p>
            <Button
              asChild
              variant="outline"
              className="h-14 w-full cursor-pointer rounded-full text-base shadow-none"
              disabled={busy}
            >
              <label>
                从文件恢复
                <input
                  type="file"
                  accept=".json,.txt,text/plain,application/json"
                  className="sr-only"
                  disabled={busy}
                  onChange={(event) => void onFile(event)}
                />
              </label>
            </Button>
          </div>
        )}

        <div ref={resultRef} aria-live="polite" className="mt-6">
          {notice ? (
            <p
              role={notice.tone === 'err' ? 'alert' : 'status'}
              className={
                notice.tone === 'err'
                  ? 'text-base leading-7 text-primary'
                  : 'text-base leading-7'
              }
            >
              {notice.text}
            </p>
          ) : null}

          {copy ? (
            <div className={notice ? 'mt-4' : undefined}>
              {copy.lines.map((line) => (
                <p key={line} className="text-base leading-7">
                  {line}
                </p>
              ))}
              {choosing ? (
                <div className="mt-5 flex flex-col gap-3">
                  {copy.keepLocalLabel ? (
                    <Button
                      type="button"
                      className="h-14 w-full rounded-full text-base"
                      onClick={() => apply('keep-local')}
                    >
                      {copy.keepLocalLabel}
                    </Button>
                  ) : null}
                  {copy.preferBackupLabel ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-14 w-full rounded-full text-base shadow-none"
                      onClick={() => apply('prefer-backup')}
                    >
                      {copy.preferBackupLabel}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 w-full rounded-full text-base text-muted-foreground"
                    onClick={() => setIncoming(null)}
                  >
                    先不恢复
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function saveHint(): string {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    return '会弹出一个菜单。请点 Dateien，把文件存进 iCloud 云盘，换手机也能找到。文件名以「今日感恩备份」开头。'
  }
  return '文件会下载下来，名字以「今日感恩备份」开头。请把它收好。'
}
