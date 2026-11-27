import { reactive, ref } from 'vue'
import { ConfigManager } from '../../bindings/app/backend'
import { buildUploadLogEntries, logFilePath, mergeLogHistory, renderLogFile, type UploadLogSnapshot } from './uploadLog'

// The app cannot read a log back from disk, so each folder's past entries are
// kept here (on this PC) and the whole gph-u.log is rewritten on every upload.
const historyKey = (folder: string) => `gph-u-log:${folder.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()}`
const enabledKey = 'gph-u-log:enabled'

function readHistory(folder: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(historyKey(folder)) || '[]')
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
}

function saveHistory(folder: string, history: string[]) {
  try {
    localStorage.setItem(historyKey(folder), JSON.stringify(history))
  } catch {
    // History is a convenience; the log file itself was still written.
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(enabledKey) !== 'false'
  } catch {
    return true
  }
}

export const uploadLogEnabled = ref(readEnabled())

export function setUploadLogEnabled(enabled: boolean) {
  uploadLogEnabled.value = enabled
  try {
    localStorage.setItem(enabledKey, String(enabled))
  } catch {
    // Falls back to the default (on) next launch.
  }
}

// What the results screen shows about the last upload's logs.
export const lastUploadLog = reactive({
  finishedAt: 0,
  written: [] as string[],
  failed: [] as string[],
  skippedReason: '',
})

export async function writeUploadLogs(snapshot: UploadLogSnapshot) {
  lastUploadLog.finishedAt = snapshot.finishedAt
  lastUploadLog.written = []
  lastUploadLog.failed = []
  lastUploadLog.skippedReason = ''
  if (!uploadLogEnabled.value) return

  try {
    // With the type filter off, a .log file in the folder would be uploaded next time.
    const settings = await ConfigManager.GetSettings()
    if (settings.disableUnsupportedFilesFilter) {
      lastUploadLog.skippedReason = 'No upload log was saved because “Upload unsupported file types” is on, and the log would be uploaded next time.'
      return
    }
  } catch {
    // If settings cannot be read, still try to write the log.
  }

  for (const [folder, entry] of buildUploadLogEntries(snapshot)) {
    const path = logFilePath(folder)
    const history = mergeLogHistory(readHistory(folder), entry)
    try {
      await ConfigManager.ExportDebugLog(path, renderLogFile(history))
      saveHistory(folder, history)
      lastUploadLog.written.push(path)
    } catch {
      lastUploadLog.failed.push(path)
    }
  }
}
