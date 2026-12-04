export const STORAGE_KEY = 'jinri-ganen.v1'

export type GratitudeEntry = {
  id: string
  text: string
  createdAt: number
  day: string
}

export type JournalLoad = {
  entries: GratitudeEntry[]
  unreadable: boolean
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isGratitudeEntry(value: unknown): value is GratitudeEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry.id === 'string' &&
    entry.id.length > 0 &&
    typeof entry.text === 'string' &&
    typeof entry.createdAt === 'number' &&
    Number.isFinite(entry.createdAt) &&
    typeof entry.day === 'string' &&
    DAY_PATTERN.test(entry.day)
  )
}

export function loadEntries(): JournalLoad {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return { entries: [], unreadable: false }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed) || !parsed.every(isGratitudeEntry)) {
      return { entries: [], unreadable: true }
    }
    return { entries: parsed, unreadable: false }
  } catch {
    return { entries: [], unreadable: true }
  }
}

export function persistEntries(entries: GratitudeEntry[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
    return true
  } catch {
    return false
  }
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export function entriesOnDay(entries: GratitudeEntry[], day: string): GratitudeEntry[] {
  return entries
    .filter((entry) => entry.day === day)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function recordedDays(entries: GratitudeEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.day))].sort((a, b) => (a < b ? 1 : -1))
}
