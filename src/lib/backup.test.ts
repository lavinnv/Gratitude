import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  BACKUP_APP,
  backupErrorMessage,
  backupFilename,
  describeRestore,
  mergePlan,
  parseBackup,
  serializeBackup,
} from './backup.ts'
import { handoffBackup } from './save-backup.ts'
import type { GratitudeEntry } from './storage.ts'

function entry(id: string, text: string, createdAt: number, day = '2026-12-04'): GratitudeEntry {
  return { id, text, createdAt, day }
}

describe('backup file', () => {
  it('round-trips entries without adding any', () => {
    const entries = [
      entry('b', 'line-1\nline-2', 20, '2026-01-02'),
      entry('a', '甲', 10, '2026-01-01'),
    ]
    const raw = serializeBackup(entries, 99)
    const parsed = parseBackup(raw)
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return
    assert.deepEqual(parsed.entries, [
      { id: 'b', text: 'line-1\nline-2', createdAt: 20, day: '2026-01-02' },
      { id: 'a', text: '甲', createdAt: 10, day: '2026-01-01' },
    ])
  })

  it('names the file with the local date', () => {
    assert.equal(backupFilename(new Date(2026, 11, 4)), '今日感恩备份-2026年12月4日.json')
  })

  it('rejects files that are not this journal backup', () => {
    assert.equal(parseBackup('hello').ok, false)
    assert.equal(parseBackup('[]').ok, false)
    assert.equal(parseBackup('{"app":"other","version":1,"exportedAt":1,"entries":[]}').ok, false)
    const future = parseBackup(
      JSON.stringify({ app: BACKUP_APP, version: 2, exportedAt: 1, entries: [] }),
    )
    assert.deepEqual(future, { ok: false, reason: 'too-new' })
    assert.match(backupErrorMessage('not-backup'), /不是今日感恩/)
    assert.match(backupErrorMessage('too-new'), /读不懂/)
    assert.match(backupErrorMessage('unreadable'), /读不出来/)
  })

  it('rejects incomplete or repeated entries', () => {
    const missing = {
      app: BACKUP_APP,
      version: 1,
      exportedAt: 1,
      entries: [{ id: 'a', text: 'x', createdAt: 1, day: '2026-1-01' }],
    }
    assert.deepEqual(parseBackup(JSON.stringify(missing)), { ok: false, reason: 'invalid-entries' })

    const duplicated = {
      app: BACKUP_APP,
      version: 1,
      exportedAt: 1,
      entries: [entry('a', 'x', 1), entry('a', 'y', 2)],
    }
    assert.deepEqual(parseBackup(JSON.stringify(duplicated)), {
      ok: false,
      reason: 'invalid-entries',
    })
  })
})

describe('merge', () => {
  it('adds backup entries and keeps newer local ones', () => {
    const local = [entry('new', 'local-only', 30), entry('same', 'same', 20)]
    const backup = [entry('same', 'same', 20), entry('old', 'from-backup', 10)]
    const plan = mergePlan(local, backup)
    assert.equal(plan.addedCount, 1)
    assert.equal(plan.conflictCount, 0)
    assert.equal(plan.localOnlyCount, 1)
    assert.equal(plan.keepLocalChanges, true)
    assert.deepEqual(
      plan.keepingLocal.map((item) => item.id),
      ['new', 'same', 'old'],
    )
    const copy = describeRestore(plan)
    assert.match(copy.lines.join('\n'), /会加进来/)
    assert.match(copy.lines.join('\n'), /不会删掉/)
    assert.equal(copy.keepLocalLabel, '就这样恢复')
    assert.equal(copy.preferBackupLabel, null)
  })

  it('does not change anything when the backup is already stored', () => {
    const local = [entry('new', 'local-only', 30), entry('same', 'same', 20)]
    const plan = mergePlan(local, [entry('same', 'same', 20)])
    assert.equal(plan.keepLocalChanges, false)
    assert.equal(plan.preferBackupChanges, false)
    const copy = describeRestore(plan)
    assert.match(copy.lines.join('\n'), /都已经有了/)
    assert.match(copy.lines.join('\n'), /也会留着/)
    assert.equal(copy.keepLocalLabel, null)
  })

  it('keeps the local note unless the backup version is chosen', () => {
    const local = [entry('a', 'local-text', 2), entry('keep', 'newer', 3)]
    const backup = [entry('a', 'backup-text', 1)]
    const plan = mergePlan(local, backup)
    assert.equal(plan.conflictCount, 1)
    assert.equal(plan.keepLocalChanges, false)
    assert.equal(plan.preferBackupChanges, true)
    assert.equal(plan.keepingLocal.find((item) => item.id === 'a')?.text, 'local-text')
    assert.equal(plan.preferringBackup.find((item) => item.id === 'a')?.text, 'backup-text')
    assert.equal(plan.preferringBackup.some((item) => item.id === 'keep'), true)
    const copy = describeRestore(plan)
    assert.match(copy.lines.join('\n'), /不盖掉/)
    assert.doesNotMatch(copy.lines.join('\n'), /就这样恢复/)
    assert.equal(copy.keepLocalLabel, null)
    assert.equal(copy.preferBackupLabel, '不一样的改用备份里的')
  })

  it('explains both choices when new notes and different notes arrive together', () => {
    const plan = mergePlan(
      [entry('a', 'local-text', 2), entry('keep', 'newer', 3)],
      [entry('a', 'backup-text', 1), entry('old', 'from-backup', 1)],
    )
    const copy = describeRestore(plan)
    assert.equal(copy.keepLocalLabel, '就这样恢复')
    assert.equal(copy.preferBackupLabel, '不一样的改用备份里的')
    assert.match(copy.lines.join('\n'), /会加进来/)
    assert.match(copy.lines.join('\n'), /不盖掉/)
    assert.equal(plan.keepingLocal.find((item) => item.id === 'a')?.text, 'local-text')
    assert.equal(plan.preferringBackup.find((item) => item.id === 'a')?.text, 'backup-text')
    assert.equal(plan.preferringBackup.some((item) => item.id === 'keep'), true)
    assert.equal(plan.keepingLocal.some((item) => item.id === 'old'), true)
  })

  it('replaces an empty journal with the backup', () => {
    const plan = mergePlan([], [entry('a', 'x', 1)])
    assert.equal(plan.keepLocalChanges, true)
    assert.deepEqual(plan.keepingLocal, [entry('a', 'x', 1)])
    assert.equal(describeRestore(plan).keepLocalLabel, '恢复')
  })
})

describe('handoff', () => {
  it('uses the share sheet when the phone can take the file', async () => {
    const shared: string[] = []
    const result = await handoffBackup('{}', '今日感恩备份-2026年12月4日.json', {
      canShare: (data) => data.files[0]?.name.endsWith('.json') === true,
      share: async (data) => {
        shared.push(data.files[0]?.name ?? '')
      },
      download: () => {
        throw new Error('download should not run')
      },
    })
    assert.equal(result, 'shared')
    assert.deepEqual(shared, ['今日感恩备份-2026年12月4日.json'])
  })

  it('tries a plain text name when json cannot be shared', async () => {
    const shared: string[] = []
    const result = await handoffBackup('{}\n', '今日感恩备份-2026年12月4日.json', {
      canShare: (data) => data.files[0]?.name.endsWith('.txt') === true,
      share: async (data) => {
        shared.push(data.files[0]?.name ?? '')
        assert.equal(data.files[0]?.type, 'text/plain')
      },
      download: () => false,
    })
    assert.equal(result, 'shared')
    assert.deepEqual(shared, ['今日感恩备份-2026年12月4日.txt'])
  })

  it('does not download when sharing is cancelled', async () => {
    const result = await handoffBackup('{}\n', '今日感恩备份-2026年12月4日.json', {
      canShare: () => true,
      share: async () => {
        throw new DOMException('The user aborted a request.', 'AbortError')
      },
      download: () => {
        throw new Error('download should not run')
      },
    })
    assert.equal(result, 'cancelled')
  })

  it('downloads the json file when sharing is unavailable', async () => {
    const names: string[] = []
    const result = await handoffBackup('{}\n', '今日感恩备份-2026年12月4日.json', {
      canShare: () => false,
      share: async () => {
        throw new Error('share should not run')
      },
      download: (file) => {
        names.push(file.name)
        return true
      },
    })
    assert.equal(result, 'downloaded')
    assert.deepEqual(names, ['今日感恩备份-2026年12月4日.json'])
  })
})
