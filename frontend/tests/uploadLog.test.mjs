import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildUploadLogEntries, logFilePath, logFolderFor, maskAccount, mergeLogHistory, renderLogFile } from '../src/utils/uploadLog.ts'

test('the log header masks the account email', () => {
  assert.equal(maskAccount('milton.photos@gmail.com'), 'mil********ail.com')
  assert.equal(maskAccount('a@b.co'), 'a********')
  const text = buildUploadLogEntries({
    account: 'milton.photos@gmail.com', finishedAt: 0, cancelled: false, workPaths: ['C:\\P'], totalFiles: 1,
    success: [{ path: 'C:\\P\\a.jpg' }], fail: [], cancelledPaths: [], skipped: [],
    albumName: '', albumDisplayName: '', albumAutoMode: false, autoAlbumFolders: [], albumErrors: [],
  }).get('C:\\P')
  assert.match(text, /· mil\*{8}ail\.com ===/)
  assert.doesNotMatch(text, /milton\.photos@gmail\.com/)
})

const base = {
  account: 'you@gmail.com',
  finishedAt: Date.UTC(2026, 10, 27, 6, 5),
  cancelled: false,
  workPaths: ['C:\\Photos\\Beach'],
  totalFiles: 0,
  success: [],
  fail: [],
  cancelledPaths: [],
  skipped: [],
  albumName: '',
  albumDisplayName: '',
  albumAutoMode: false,
  autoAlbumFolders: [],
  albumErrors: [],
}

test('a chosen folder gets one log; a chosen file is logged in its own folder', () => {
  assert.equal(logFolderFor('C:\\Photos\\Beach\\Day1\\a.jpg', ['C:\\Photos\\Beach']), 'C:\\Photos\\Beach')
  assert.equal(logFolderFor('C:\\Photos\\Misc\\c.mp4', ['C:\\Photos\\Misc\\c.mp4']), 'C:\\Photos\\Misc')
  assert.equal(logFilePath('C:\\Photos\\Beach'), 'C:\\Photos\\Beach\\gph-u.log')
})

test('a folder upload writes one entry with albums and reasons', () => {
  const entries = buildUploadLogEntries({
    ...base,
    totalFiles: 4,
    albumName: 'Summer trip',
    albumDisplayName: 'Summer trip',
    success: [{ path: 'C:\\Photos\\Beach\\a.jpg' }, { path: 'C:\\Photos\\Beach\\Day1\\b.mp4' }],
    skipped: [{ paths: ['C:\\Photos\\Beach\\c.jpg'], code: 'local-record', reason: 'x' }],
    fail: ['C:\\Photos\\Beach\\d.mp4: network error'],
  })
  assert.deepEqual([...entries.keys()], ['C:\\Photos\\Beach'])
  const text = entries.get('C:\\Photos\\Beach')
  assert.match(text, /Finished with issues · 2 uploaded, 2 not uploaded/)
  assert.match(text, /a\.jpg\s+→ Summer trip/)
  assert.match(text, /Day1\\b\.mp4\s+→ Summer trip/)
  assert.match(text, /c\.jpg\s+already uploaded from this PC/)
  assert.match(text, /d\.mp4\s+failed: network error/)
})

test('cancel marks the entry interrupted and counts files that never started', () => {
  const text = buildUploadLogEntries({
    ...base,
    cancelled: true,
    totalFiles: 20,
    success: [{ path: 'C:\\Photos\\Beach\\a.jpg' }],
    cancelledPaths: ['C:\\Photos\\Beach\\b.mp4'],
  }).get('C:\\Photos\\Beach')
  assert.match(text, /INTERRUPTED \(cancelled\) · 1 uploaded, 19 not uploaded/)
  assert.match(text, /b\.mp4\s+cancelled/)
  assert.match(text, /18 more files not started \(cancelled\)/)
  assert.match(text, /a\.jpg\s+→ Library \(no album\)/)
})

test('auto albums name each file by its folder and flag failed albums', () => {
  const text = buildUploadLogEntries({
    ...base,
    workPaths: ['C:\\Photos'],
    totalFiles: 2,
    albumAutoMode: true,
    autoAlbumFolders: ['C:\\Photos\\Beach', 'C:\\Photos\\Wedding'],
    albumErrors: [{ AlbumName: 'Wedding', Error: '500' }],
    success: [{ path: 'C:\\Photos\\Beach\\a.jpg' }, { path: 'C:\\Photos\\Wedding\\b.jpg' }],
  }).get('C:\\Photos')
  assert.match(text, /Beach\\a\.jpg\s+→ Beach/)
  assert.match(text, /Wedding\\b\.jpg\s+→ Library \(album "Wedding" failed\)/)
})

test('history keeps older entries, newest first, up to the limit', () => {
  assert.deepEqual(mergeLogHistory(['old2', 'old1'], 'new', 2), ['new', 'old2'])
  assert.equal(renderLogFile(['b', 'a']), 'b\r\n\r\na\r\n')
})
