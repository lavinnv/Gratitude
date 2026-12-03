const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

export function dayKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseDayKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1)
}

export function addDays(key: string, amount: number): string {
  const date = parseDayKey(key)
  date.setDate(date.getDate() + amount)
  return dayKey(date)
}

export function formatDay(key: string, today: string): { title: string; weekday: string } {
  const date = parseDayKey(key)
  const weekday = WEEKDAYS[date.getDay()] ?? ''
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日`
  const title =
    key.slice(0, 4) === today.slice(0, 4) ? monthDay : `${date.getFullYear()}年${monthDay}`
  return { title, weekday }
}

export function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
}
