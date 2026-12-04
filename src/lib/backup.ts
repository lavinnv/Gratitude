import { isGratitudeEntry, type GratitudeEntry } from './storage.ts'

export const BACKUP_APP = 'jinri-ganen'
export const BACKUP_VERSION = 1
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024
const MAX_ENTRIES = 100_000

export type BackupFailure = 'unreadable' | 'not-backup' | 'too-new' | 'invalid-entries' | 'too-large'

export type BackupParse =
  | { ok: true; entries: GratitudeEntry[] }
  | { ok: false; reason: BackupFailure }

export type RestoreChoice = 'keep-local' | 'prefer-backup'

export type MergePlan = {
  backupCount: number
  localCount: number
  addedCount: number
  conflictCount: number
  localOnlyCount: number
  keepLocalChanges: boolean
  preferBackupChanges: boolean
  keepingLocal: GratitudeEntry[]
  preferringBackup: GratitudeEntry[]
}

export type RestoreCopy = {
  lines: string[]
  keepLocalLabel: string | null
  preferBackupLabel: string | null
}

export function backupFilename(now: Date): string {
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const day = now.getDate()
  return `今日感恩备份-${year}年${month}月${day}日.json`
}

export function entriesForBackup(entries: GratitudeEntry[]): GratitudeEntry[] {
  const seen = new Set<string>()
  const clean: GratitudeEntry[] = []
  for (const entry of entries) {
    if (!isGratitudeEntry(entry) || seen.has(entry.id)) continue
    seen.add(entry.id)
    clean.push(normalizeEntry(entry))
  }
  return clean
}

export function serializeBackup(entries: GratitudeEntry[], exportedAt: number): string {
  const payload = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt,
    entries: entriesForBackup(entries),
  }
  return `${JSON.stringify(payload)}\n`
}

export function backupErrorMessage(reason: BackupFailure): string {
  switch (reason) {
    case 'unreadable':
      return '这个文件读不出来。请选之前保存的备份文件。'
    case 'not-backup':
      return '这不是今日感恩的备份文件。'
    case 'too-new':
      return '这份备份是较新的格式，这里还读不懂。'
    case 'invalid-entries':
      return '这份备份里的记录不完整，没能恢复。'
    case 'too-large':
      return '这个文件太大了，没能恢复。'
  }
}

export function parseBackup(raw: string): BackupParse {
  if (raw.length > MAX_BACKUP_BYTES) return { ok: false, reason: 'too-large' }
  const text = raw.replace(/^\uFEFF/, '').trim()
  if (!text) return { ok: false, reason: 'unreadable' }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'unreadable' }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'not-backup' }
  }

  const record = parsed as Record<string, unknown>
  if (record.app !== BACKUP_APP) return { ok: false, reason: 'not-backup' }
  if (typeof record.version !== 'number' || !Number.isInteger(record.version)) {
    return { ok: false, reason: 'not-backup' }
  }
  if (record.version > BACKUP_VERSION) return { ok: false, reason: 'too-new' }
  if (record.version !== BACKUP_VERSION) return { ok: false, reason: 'not-backup' }
  if (typeof record.exportedAt !== 'number' || !Number.isFinite(record.exportedAt)) {
    return { ok: false, reason: 'not-backup' }
  }
  if (!Array.isArray(record.entries)) return { ok: false, reason: 'invalid-entries' }
  if (record.entries.length > MAX_ENTRIES) return { ok: false, reason: 'too-large' }

  const entries: GratitudeEntry[] = []
  const seen = new Set<string>()
  for (const item of record.entries) {
    if (!isGratitudeEntry(item) || seen.has(item.id)) {
      return { ok: false, reason: 'invalid-entries' }
    }
    seen.add(item.id)
    entries.push(normalizeEntry(item))
  }
  return { ok: true, entries }
}

export function mergePlan(local: GratitudeEntry[], incoming: GratitudeEntry[]): MergePlan {
  const localUnique = uniqueEntries(local)
  const backupUnique = uniqueEntries(incoming)
  const localById = new Map(localUnique.map((entry) => [entry.id, entry]))
  const backupIds = new Set(backupUnique.map((entry) => entry.id))

  let addedCount = 0
  let conflictCount = 0
  const added: GratitudeEntry[] = []
  for (const entry of backupUnique) {
    const current = localById.get(entry.id)
    if (!current) {
      addedCount += 1
      added.push(entry)
      continue
    }
    if (!sameEntry(current, entry)) conflictCount += 1
  }

  const localOnly = localUnique.filter((entry) => !backupIds.has(entry.id))
  const keepingLocal = sortEntries([...localUnique, ...added])
  const preferringBackup = sortEntries([...localOnly, ...backupUnique])

  return {
    backupCount: backupUnique.length,
    localCount: localUnique.length,
    addedCount,
    conflictCount,
    localOnlyCount: localOnly.length,
    keepLocalChanges: !sameEntries(keepingLocal, localUnique),
    preferBackupChanges: !sameEntries(preferringBackup, localUnique),
    keepingLocal,
    preferringBackup,
  }
}

export function describeRestore(plan: MergePlan): RestoreCopy {
  const { backupCount, localCount, addedCount, conflictCount, localOnlyCount } = plan
  const keepLocalLabel = plan.keepLocalChanges ? (localCount === 0 ? '恢复' : '就这样恢复') : null
  const preferBackupLabel =
    plan.preferBackupChanges && conflictCount > 0 ? '不一样的改用备份里的' : null

  if (backupCount === 0 && localCount === 0) {
    return { lines: ['这份备份是空的。'], keepLocalLabel: null, preferBackupLabel: null }
  }

  if (backupCount === 0) {
    return {
      lines: ['这份备份是空的。这里已经记下的会留着，不会改动。'],
      keepLocalLabel: null,
      preferBackupLabel: null,
    }
  }

  if (localCount === 0) {
    return {
      lines: [`这份备份里有 ${backupCount} 笔，会记到这里。`],
      keepLocalLabel,
      preferBackupLabel: null,
    }
  }

  if (addedCount === 0 && conflictCount === 0) {
    const lines = ['这份备份里的记录，这里都已经有了。']
    if (localOnlyCount > 0) lines.push('备份里没有的，也会留着。')
    return { lines, keepLocalLabel: null, preferBackupLabel: null }
  }

  const lines: string[] = []
  if (addedCount > 0) {
    lines.push(`备份里有 ${addedCount} 笔这里还没有，会加进来。`)
  }
  if (conflictCount > 0) {
    const piece = conflictCount === 1 ? '这一笔' : '这几笔'
    lines.push(
      conflictCount === 1
        ? '有 1 笔和这里现在的不一样。'
        : `有 ${conflictCount} 笔和这里现在的不一样。`,
    )
    if (keepLocalLabel) {
      lines.push(`点「就这样恢复」，${piece}留着这里的，不盖掉。`)
      lines.push(`点「不一样的改用备份里的」，${piece}换成备份里的。`)
    } else {
      lines.push(`这里的会留着，不盖掉。只有点「不一样的改用备份里的」，${piece}才会换成备份里的。`)
    }
  }
  lines.push('已经记下的别的内容都不会删掉。')

  return { lines, keepLocalLabel, preferBackupLabel }
}

function normalizeEntry(entry: GratitudeEntry): GratitudeEntry {
  return {
    id: entry.id,
    text: entry.text,
    createdAt: entry.createdAt,
    day: entry.day,
  }
}

function uniqueEntries(entries: GratitudeEntry[]): GratitudeEntry[] {
  const seen = new Set<string>()
  const unique: GratitudeEntry[] = []
  for (const entry of entries) {
    if (!isGratitudeEntry(entry) || seen.has(entry.id)) continue
    seen.add(entry.id)
    unique.push(normalizeEntry(entry))
  }
  return unique
}

function sameEntry(a: GratitudeEntry, b: GratitudeEntry): boolean {
  return a.id === b.id && a.text === b.text && a.createdAt === b.createdAt && a.day === b.day
}

function sameEntries(a: GratitudeEntry[], b: GratitudeEntry[]): boolean {
  if (a.length !== b.length) return false
  const left = sortEntries(a)
  const right = sortEntries(b)
  return left.every((entry, index) => sameEntry(entry, right[index]!))
}

function sortEntries(entries: GratitudeEntry[]): GratitudeEntry[] {
  return [...entries].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt
    if (a.id < b.id) return -1
    if (a.id > b.id) return 1
    return 0
  })
}
