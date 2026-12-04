import { useEffect, useMemo, useRef, useState } from 'react'
import { BackupScreen } from '@/components/backup-screen'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { addDays, dayKey, formatDay, formatTime } from '@/lib/day'
import {
  STORAGE_KEY,
  createId,
  entriesOnDay,
  loadEntries,
  persistEntries,
  recordedDays,
  type GratitudeEntry,
} from '@/lib/storage'

const MAX_LENGTH = 2000

function useVisibleViewport() {
  useEffect(() => {
    const root = document.documentElement
    const apply = () => {
      const viewport = window.visualViewport
      root.style.setProperty('--app-height', `${viewport?.height ?? window.innerHeight}px`)
      root.style.setProperty('--app-top', `${viewport?.offsetTop ?? 0}px`)
    }

    apply()
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', apply)
    viewport?.addEventListener('scroll', apply)
    window.addEventListener('resize', apply)
    return () => {
      viewport?.removeEventListener('resize', apply)
      viewport?.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
    }
  }, [])
}

function snippetOf(entry: GratitudeEntry | undefined): string {
  const line = entry?.text.split('\n')[0]?.trim() ?? ''
  const chars = [...line]
  if (chars.length <= 18) return line
  return `${chars.slice(0, 18).join('')}…`
}

export function Journal() {
  useVisibleViewport()
  const [entries, setEntries] = useState<GratitudeEntry[]>(() => loadEntries().entries)
  const [unreadable, setUnreadable] = useState(() => loadEntries().unreadable)
  const [today, setToday] = useState(() => dayKey(new Date()))
  const [cursor, setCursor] = useState(() => dayKey(new Date()))
  const [draft, setDraft] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [backupOpen, setBackupOpen] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const saving = useRef(false)
  const touchSaved = useRef(false)
  const todayRef = useRef(today)
  const cursorRef = useRef(cursor)

  useEffect(() => {
    todayRef.current = today
  }, [today])

  useEffect(() => {
    cursorRef.current = cursor
  }, [cursor])

  useEffect(() => {
    const refresh = () => {
      const nextToday = dayKey(new Date())
      if (todayRef.current === nextToday) return
      if (cursorRef.current === todayRef.current) setCursor(nextToday)
      setToday(nextToday)
    }
    document.addEventListener('visibilitychange', refresh)
    const timer = window.setInterval(refresh, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      const loaded = loadEntries()
      setEntries(loaded.entries)
      setUnreadable(loaded.unreadable)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0 })
    if (cursor === today) areaRef.current?.focus({ preventScroll: true })
  }, [cursor, today])

  useEffect(() => {
    if (hint !== '记下了') return
    const timer = window.setTimeout(() => setHint(null), 1600)
    return () => window.clearTimeout(timer)
  }, [hint])

  useEffect(() => {
    if (!pendingDelete) return
    const timer = window.setTimeout(() => setPendingDelete(null), 4000)
    return () => window.clearTimeout(timer)
  }, [pendingDelete])

  const dayEntries = useMemo(() => entriesOnDay(entries, cursor), [entries, cursor])
  const archive = useMemo(
    () => recordedDays(entries).filter((day) => day !== cursor),
    [entries, cursor],
  )
  const current = formatDay(cursor, today)
  const viewingToday = cursor === today

  function showDay(day: string) {
    setPendingDelete(null)
    setHint(null)
    setCursor(day)
  }

  function step(amount: number) {
    const next = addDays(cursor, amount)
    if (next > today) return
    showDay(next)
  }

  function save() {
    if (unreadable || saving.current) return
    const text = draft.trim()
    if (!text) {
      setHint('先写下一句，再按下面的按钮。')
      areaRef.current?.focus()
      return
    }
    if ([...text].length > MAX_LENGTH) {
      setHint('这一笔有点长，分成几笔来记吧。')
      areaRef.current?.focus()
      return
    }

    const writtenOn = dayKey(new Date())
    const entry: GratitudeEntry = {
      id: createId(),
      text,
      createdAt: Date.now(),
      day: writtenOn,
    }
    const next = [entry, ...entries]
    saving.current = true
    const saved = persistEntries(next)
    saving.current = false
    if (!saved) {
      setHint('没能存在这台设备上。')
      return
    }

    setEntries(next)
    setDraft('')
    setHint('记下了')
    setToday(writtenOn)
    setCursor(writtenOn)
    scrollerRef.current?.scrollTo({ top: 0 })
    areaRef.current?.focus()
  }

  function openBackup() {
    setPendingDelete(null)
    setHint(null)
    setBackupOpen(true)
  }

  function restoreEntries(next: GratitudeEntry[]) {
    if (unreadable) return false
    if (!persistEntries(next)) return false
    setEntries(next)
    setUnreadable(false)
    return true
  }

  function remove(id: string) {
    if (unreadable) return
    if (pendingDelete !== id) {
      setPendingDelete(id)
      return
    }
    const next = entries.filter((entry) => entry.id !== id)
    if (!persistEntries(next)) {
      setHint('没能删掉，这一笔还在。')
      return
    }
    setEntries(next)
    setPendingDelete(null)
  }

  if (backupOpen) {
    return (
      <BackupScreen
        entries={entries}
        unreadable={unreadable}
        onClose={() => setBackupOpen(false)}
        onRestore={restoreEntries}
      />
    )
  }

  return (
    <div
      className="fixed right-0 left-0 mx-auto flex w-full max-w-lg flex-col bg-background text-foreground"
      style={{ top: 'var(--app-top, 0px)', height: 'var(--app-height, 100dvh)' }}
    >
      <header className="shrink-0 px-5 pt-[calc(env(safe-area-inset-top)+0.9rem)] pb-2">
        <div className="flex min-h-11 items-start justify-between gap-3">
          <div>
            <h1 className="text-[1.7rem] leading-none font-medium">今日感恩</h1>
            {viewingToday ? (
              <p className="mt-2 text-sm text-muted-foreground">想到就写</p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-col items-end">
            {viewingToday ? null : (
              <Button
                type="button"
                variant="ghost"
                className="h-11 shrink-0 rounded-full px-3 text-base"
                onClick={() => showDay(today)}
              >
                回到今天
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="h-11 shrink-0 rounded-full px-3 text-base text-muted-foreground"
              onClick={openBackup}
            >
              备份与恢复
            </Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-[auto_1fr_auto] items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full px-3 text-base shadow-none"
            onClick={() => step(-1)}
          >
            前一天
          </Button>
          <div className="min-w-0 text-center">
            <p className="truncate text-base leading-tight">{current.title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {viewingToday ? `今天 · ${current.weekday}` : current.weekday}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full px-3 text-base shadow-none"
            disabled={cursor >= today}
            onClick={() => step(1)}
          >
            后一天
          </Button>
        </div>
      </header>

      <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-8">
        {viewingToday ? (
          <Textarea
            ref={areaRef}
            value={draft}
            autoFocus
            rows={3}
            enterKeyHint="enter"
            autoCapitalize="sentences"
            autoCorrect="on"
            spellCheck
            aria-label="今天想感谢的事"
            placeholder="一件小事就好…"
            className="field-sizing-fixed max-h-40 min-h-28 w-full resize-none rounded-none border-0 border-b border-border bg-transparent px-0 py-1 text-base leading-7 shadow-none focus-visible:border-foreground/30 focus-visible:ring-0 md:text-base"
            onChange={(event) => {
              setDraft(event.target.value)
              if (hint) setHint(null)
            }}
          />
        ) : null}

        {unreadable ? (
          <p role="alert" className="mt-6 text-base leading-7 text-primary">
            原来的记录暂时读不出来。为避免盖掉它们，先不能写入。
          </p>
        ) : null}

        <h2 className="sr-only">{viewingToday ? '今天记下的' : `${current.title}记下的`}</h2>
        {dayEntries.length === 0 && !unreadable ? (
          <p className="mt-6 text-base leading-7 text-muted-foreground">
            {viewingToday ? '这里还空着。' : '这一天没有记下什么。'}
          </p>
        ) : null}
        {dayEntries.length > 0 ? (
          <ul className={viewingToday ? 'mt-6' : 'mt-1'}>
            {dayEntries.map((entry) => (
              <li key={entry.id} className="border-t border-border py-4 first:border-t-0 first:pt-0">
                <p className="text-base leading-7 wrap-break-word whitespace-pre-wrap">{entry.text}</p>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <time
                    className="text-sm text-muted-foreground"
                    dateTime={new Date(entry.createdAt).toISOString()}
                  >
                    {formatTime(entry.createdAt)}
                  </time>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-10 px-2 text-sm text-muted-foreground"
                    onClick={() => remove(entry.id)}
                  >
                    {pendingDelete === entry.id ? '确定删掉' : '删掉'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {archive.length > 0 ? (
          <section className="mt-10">
            <h2 className="text-sm text-muted-foreground">其他日子</h2>
            <ul className="mt-1">
              {archive.map((day) => {
                const formatted = formatDay(day, today)
                const heading = day === today ? '今天' : formatted.title
                const detail =
                  day === today ? `${formatted.title} · ${formatted.weekday}` : formatted.weekday
                const preview = snippetOf(entriesOnDay(entries, day)[0])
                return (
                  <li key={day} className="border-b border-border">
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto w-full justify-start rounded-none px-0 py-3 text-left font-normal hover:bg-transparent"
                      onClick={() => showDay(day)}
                    >
                      <span className="min-w-0">
                        <span className="block text-base text-foreground">{heading}</span>
                        <span className="block truncate text-sm text-muted-foreground">
                          {detail}
                          {preview ? ` · ${preview}` : ''}
                        </span>
                      </span>
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}
      </div>

      {viewingToday ? (
        <div className="shrink-0 px-5 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.85rem)]">
          {hint ? (
            <p aria-live="polite" className="pb-2 text-center text-sm text-muted-foreground">
              {hint}
            </p>
          ) : (
            <p aria-live="polite" className="sr-only">
              {hint}
            </p>
          )}
          <Button
            type="button"
            disabled={unreadable}
            className="h-14 w-full rounded-full text-base touch-manipulation"
            onMouseDown={(event) => event.preventDefault()}
            onTouchEnd={(event) => {
              event.preventDefault()
              touchSaved.current = true
              save()
            }}
            onClick={() => {
              if (touchSaved.current) {
                touchSaved.current = false
                return
              }
              save()
            }}
          >
            记下这一笔
          </Button>
        </div>
      ) : hint ? (
        <p
          aria-live="polite"
          className="shrink-0 px-5 pb-[calc(env(safe-area-inset-bottom)+0.85rem)] text-center text-sm text-muted-foreground"
        >
          {hint}
        </p>
      ) : null}
    </div>
  )
}
