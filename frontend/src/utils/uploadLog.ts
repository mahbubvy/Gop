// Builds the per-folder upload log (gph-u.log). Pure functions only, so they
// can be tested without the app; writing happens in uploadLogWriter.ts.

export const UPLOAD_LOG_NAME = 'gph-u.log'
export const UPLOAD_LOG_HISTORY_LIMIT = 50

export interface UploadLogSnapshot {
  account: string
  finishedAt: number
  cancelled: boolean
  workPaths: string[]
  totalFiles: number
  success: { path: string }[]
  fail: string[]
  cancelledPaths: string[]
  skipped: { paths: string[]; code: string; reason: string }[]
  albumName: string
  albumDisplayName: string
  albumAutoMode: boolean
  autoAlbumFolders: string[]
  albumErrors: { AlbumName: string; Error: string }[]
}

interface LogLine { path: string; note: string }

const separator = (path: string) => (path.includes('\\') ? '\\' : '/')
const normalize = (path: string) => path.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path

export function parentFolder(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const index = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
  return index > 0 ? trimmed.slice(0, index) : trimmed
}

function isInside(path: string, folder: string) {
  return normalize(path).startsWith(`${normalize(folder)}/`)
}

// A chosen folder gets one log covering its subfolders; a chosen file is logged in its own folder.
export function logFolderFor(path: string, workPaths: string[]): string {
  const chosen = workPaths
    .filter(work => isInside(path, work))
    .sort((a, b) => a.length - b.length)[0]
  return chosen ? chosen.replace(/[\\/]+$/, '') : parentFolder(path)
}

function relativePath(path: string, folder: string) {
  return isInside(path, folder) ? path.slice(folder.replace(/[\\/]+$/, '').length + 1) : baseName(path)
}

function albumFor(path: string, snapshot: UploadLogSnapshot): string {
  let album = ''
  if (snapshot.albumAutoMode) {
    const folder = snapshot.autoAlbumFolders
      .filter(candidate => normalize(parentFolder(path)) === normalize(candidate) || isInside(path, candidate))
      .sort((a, b) => b.length - a.length)[0]
    album = folder ? baseName(folder) : ''
  } else if (snapshot.albumName) {
    album = snapshot.albumDisplayName || snapshot.albumName
  }
  if (!album) return 'Library (no album)'
  const failed = snapshot.albumErrors.some(error => !error.AlbumName || error.AlbumName === album)
  return failed ? `Library (album "${album}" failed)` : album
}

function shortReason(code: string, reason: string) {
  if (code === 'local-record') return 'already uploaded from this PC'
  const text = reason.trim().replace(/\s+/g, ' ')
  return text.length > 90 ? `${text.slice(0, 87)}…` : text || 'skipped'
}

function failureLine(entry: string): { path: string; note: string } {
  // Failures arrive as "path: message"; the drive colon (C:\) is not the separator.
  const match = /^(.*?[^\s:]): (.+)$/.exec(entry.replace(/^([A-Za-z]:)/, '$1\u0000'))
  const restore = (value: string) => value.replace('\u0000', '')
  if (!match) return { path: entry, note: 'failed' }
  const message = restore(match[2]).trim().replace(/\s+/g, ' ')
  return { path: restore(match[1]), note: `failed: ${message.length > 80 ? `${message.slice(0, 77)}…` : message}` }
}

// The log sits in a shared folder, so the account is masked: first 3 + ******** + last 7.
export function maskAccount(account: string): string {
  const value = account.trim()
  if (value.length <= 10) return value ? `${value[0]}********` : ''
  return `${value.slice(0, 3)}********${value.slice(-7)}`
}

function formatTime(timestamp: number) {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function block(title: string, lines: LogLine[], folder: string, extra?: string) {
  if (!lines.length && !extra) return []
  const width = Math.min(48, Math.max(0, ...lines.map(line => relativePath(line.path, folder).length)))
  const rows = lines.map(line => `  ${relativePath(line.path, folder).padEnd(width)}  ${line.note}`)
  if (extra) rows.push(`  ${extra}`)
  return [`${title}:`, ...rows]
}

// One log entry per folder for this upload. Keys are the folder paths.
export function buildUploadLogEntries(snapshot: UploadLogSnapshot): Map<string, string> {
  const uploaded = new Map<string, LogLine[]>()
  const notUploaded = new Map<string, LogLine[]>()
  const add = (target: Map<string, LogLine[]>, line: LogLine) => {
    const folder = logFolderFor(line.path, snapshot.workPaths)
    target.set(folder, [...(target.get(folder) || []), line])
  }

  for (const file of snapshot.success) add(uploaded, { path: file.path, note: `→ ${albumFor(file.path, snapshot)}` })
  for (const skip of snapshot.skipped) {
    for (const path of skip.paths) add(notUploaded, { path, note: shortReason(skip.code, skip.reason) })
  }
  for (const entry of snapshot.fail) add(notUploaded, failureLine(entry))
  for (const path of snapshot.cancelledPaths) add(notUploaded, { path, note: 'cancelled' })

  const processed = snapshot.success.length + snapshot.fail.length + snapshot.cancelledPaths.length + snapshot.skipped.length
  const notStarted = Math.max(0, snapshot.totalFiles - processed)
  const folders = new Set([...uploaded.keys(), ...notUploaded.keys()])
  // Files that never started are not reported by name; note them in every log of this upload.
  if (notStarted && !folders.size) {
    for (const work of snapshot.workPaths) folders.add(logFolderFor(`${work}${separator(work)}x`, snapshot.workPaths))
  }

  const entries = new Map<string, string>()
  for (const folder of folders) {
    const done = uploaded.get(folder) || []
    const missed = notUploaded.get(folder) || []
    const status = snapshot.cancelled ? 'INTERRUPTED (cancelled)' : missed.length || notStarted ? 'Finished with issues' : 'Finished'
    const extra = notStarted ? `${notStarted} more ${notStarted === 1 ? 'file' : 'files'} not started${snapshot.cancelled ? ' (cancelled)' : ''}${folders.size > 1 ? ' in this upload' : ''}` : undefined
    const lines = [
      `=== ${formatTime(snapshot.finishedAt)} · ${maskAccount(snapshot.account)} ===`,
      `${status} · ${done.length} uploaded, ${missed.length + notStarted} not uploaded`,
      ...block(`Uploaded (${done.length})`, done, folder),
      ...block(`Not uploaded (${missed.length + notStarted})`, missed, folder, extra),
    ]
    entries.set(folder, lines.join('\r\n'))
  }
  return entries
}

// Newest first; older entries are kept up to the history limit.
export function mergeLogHistory(history: string[], entry: string, limit = UPLOAD_LOG_HISTORY_LIMIT): string[] {
  return [entry, ...history].slice(0, limit)
}

export function renderLogFile(history: string[]): string {
  return `${history.join('\r\n\r\n')}\r\n`
}

export function logFilePath(folder: string): string {
  return `${folder.replace(/[\\/]+$/, '')}${separator(folder)}${UPLOAD_LOG_NAME}`
}
