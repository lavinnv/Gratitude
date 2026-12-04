export type BackupHandoff = 'shared' | 'downloaded' | 'cancelled' | 'failed'

type SharePayload = { files: File[]; title: string }

type ShareDeps = {
  canShare: (data: SharePayload) => boolean
  share: (data: SharePayload) => Promise<void>
  download: (file: File) => boolean
}

const SHARE_TITLE = '今日感恩备份'

export async function handoffBackup(
  json: string,
  filename: string,
  deps: ShareDeps = defaultDeps(),
): Promise<BackupHandoff> {
  const jsonFile = backupFile(json, filename)
  const candidates = [jsonFile]
  if (filename.endsWith('.json')) {
    candidates.push(backupFile(json, `${filename.slice(0, -'.json'.length)}.txt`))
  }

  for (const candidate of candidates) {
    let allowed = false
    try {
      allowed = deps.canShare({ files: [candidate], title: SHARE_TITLE })
    } catch {
      allowed = false
    }
    if (!allowed) continue
    try {
      await deps.share({ files: [candidate], title: SHARE_TITLE })
      return 'shared'
    } catch (error) {
      if (isAbort(error)) return 'cancelled'
    }
  }

  try {
    return deps.download(jsonFile) ? 'downloaded' : 'failed'
  } catch {
    return 'failed'
  }
}

function backupFile(json: string, filename: string): File {
  // iOS will only offer the share sheet for a few file types. application/json is refused,
  // so the bytes stay JSON while the type is text/plain.
  return new File([json], filename, { type: 'text/plain' })
}

function defaultDeps(): ShareDeps {
  return {
    canShare(data) {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
      if (typeof navigator.canShare !== 'function') return true
      return navigator.canShare({ files: data.files })
    },
    share(data) {
      return navigator.share({ files: data.files, title: data.title })
    },
    download(file) {
      if (typeof document === 'undefined') return false
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      link.rel = 'noopener'
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500)
      return true
    },
  }
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
