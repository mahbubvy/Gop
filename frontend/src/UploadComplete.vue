<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, CheckCircle2, ClipboardCheck, Copy, FileText, FolderPlus, Home, AlertTriangle } from '@lucide/vue'
import { Clipboard } from '@wailsio/runtime'
import Button from './components/ui/button/Button.vue'
import { uploadManager } from './utils/UploadManager'
import { lastUploadLog } from './utils/uploadLogWriter'
import { resultHeading, mediaLabel, uploadedFileName } from './utils/uploadPresentation'

defineProps<{ account: string }>()

const { state } = uploadManager
const copyButtonText = ref('Copy results as JSON')
const copiedLogPath = ref('')
const showLogInfo = computed(() => lastUploadLog.finishedAt === state.finishedAt && (lastUploadLog.written.length || lastUploadLog.failed.length || lastUploadLog.skippedReason))

async function copyLogPath(path: string) {
  try {
    await Clipboard.SetText(path)
    copiedLogPath.value = path
    window.setTimeout(() => { if (copiedLogPath.value === path) copiedLogPath.value = '' }, 1600)
  } catch {
    copiedLogPath.value = ''
  }
}

const hasIssues = computed(() => state.results.fail.length > 0 || state.albumErrors.length > 0)
const heading = computed(() => resultHeading(state.cancelRequested, state.results.success.length, state.results.fail.length, state.albumErrors.length, state.results.skipped.length))
const usesAlbums = computed(() => state.albumAutoMode || !!state.albumName)
const unfinishedCount = computed(() => Math.max(0, state.totalFiles - state.uploadedFiles))
const locallySkipped = computed(() => state.results.skipped.filter(item => item.code === 'local-record').length)
const successfulFiles = computed(() => state.results.success.map(file => ({ ...file, name: uploadedFileName(file.path) })))
// Amber banner for anything that needs a look, including files without a final result.
const needsAttention = computed(() => hasIssues.value || state.cancelRequested || unfinishedCount.value > 0)
const otherSkipped = computed(() => state.results.skipped.length - locallySkipped.value)
const showCancelled = computed(() => state.cancelRequested || state.results.cancelled.length > 0)

// Only non-zero counts are shown; "Uploaded" always stays as the anchor tile.
const tiles = computed(() => [
  { label: 'Uploaded', value: state.results.success.length, always: true },
  { label: 'Failed', value: state.results.fail.length },
  { label: 'Cancelled', value: showCancelled.value ? state.results.cancelled.length : 0 },
  { label: 'No final result', value: unfinishedCount.value },
  { label: 'Already uploaded from this PC', value: locallySkipped.value },
  { label: 'Other skipped', value: otherSkipped.value },
  { label: 'Warnings', value: state.results.warnings.length },
].filter(tile => tile.always || tile.value > 0))

const durationDisplay = computed(() => {
  if (!state.startTime || !state.finishedAt || state.finishedAt < state.startTime) return ''
  const total = Math.round((state.finishedAt - state.startTime) / 1000)
  const hours = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours ? `${hours}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`
})
const finishedLabel = computed(() => state.finishedAt ? new Date(state.finishedAt).toLocaleString() : '')

async function copyResults() {
  const copied = await uploadManager.copyResultsAsJson()
  copyButtonText.value = copied ? 'Copied' : 'Copy failed'
  window.setTimeout(() => { copyButtonText.value = 'Copy results as JSON' }, 1600)
}
</script>

<template>
  <div class="flex h-full w-full flex-col items-center overflow-y-auto px-4 pt-6 pb-16 md:px-8" style="--wails-draggable: none">
    <div class="w-full max-w-2xl space-y-4">
      <div class="flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" class="-ml-2" @click="uploadManager.dismissCompletion()"><ArrowLeft class="size-4" />Home</Button>
        <p class="min-w-0 truncate text-xs text-muted-foreground">{{ account }}</p>
      </div>

      <section
        class="rounded-xl border p-5 shadow-sm"
        :class="needsAttention ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-500/40 bg-emerald-500/10'"
      >
        <div class="flex items-start gap-3">
          <AlertTriangle v-if="needsAttention" class="mt-0.5 size-7 shrink-0 text-amber-500" aria-hidden="true" />
          <CheckCircle2 v-else class="mt-0.5 size-7 shrink-0 text-emerald-500" aria-hidden="true" />
          <div class="min-w-0">
            <h1 class="text-xl font-semibold">{{ heading }}</h1>
            <p class="mt-1 text-sm">
              {{ state.results.success.length }} {{ mediaLabel(state.workPaths) }} uploaded to your Google Photos library{{ usesAlbums ? '' : ' · no album' }}.
            </p>
            <p v-if="state.cancelRequested" class="mt-1 text-sm text-muted-foreground">Already uploaded files remain in your library. {{ usesAlbums ? 'Album assignment may be incomplete.' : '' }}</p>
            <p v-if="!state.totalFiles && !state.results.fail.length && !state.cancelRequested" class="mt-1 text-sm text-muted-foreground">No eligible files found. Check supported formats, excluded files and recursive folder settings.</p>
            <p class="mt-2 text-xs text-muted-foreground tabular-nums">
              <template v-if="durationDisplay">Finished in {{ durationDisplay }} · </template>{{ finishedLabel }}
            </p>
          </div>
        </div>
        <div class="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div v-for="tile in tiles" :key="tile.label" class="rounded-md bg-background/60 px-3 py-2">
            <strong class="block text-base tabular-nums">{{ tile.value }}</strong><span class="text-muted-foreground">{{ tile.label }}</span>
          </div>
        </div>
      </section>

      <section v-if="showLogInfo" class="space-y-2 rounded-xl border p-4" aria-labelledby="upload-log-heading">
        <h2 id="upload-log-heading" class="flex items-center gap-2 font-semibold"><FileText class="size-4 text-primary" aria-hidden="true" />Upload log</h2>
        <div v-for="path in lastUploadLog.written" :key="path" class="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2">
          <span class="min-w-0 flex-1 truncate text-sm" :title="path">{{ path }}</span>
          <Button variant="ghost" size="sm" class="shrink-0" @click="copyLogPath(path)"><Copy class="size-4" />{{ copiedLogPath === path ? 'Copied' : 'Copy path' }}</Button>
        </div>
        <p v-for="path in lastUploadLog.failed" :key="`failed-${path}`" class="break-all text-sm text-amber-600 dark:text-amber-300">Could not save {{ path }}. The folder may be read-only.</p>
        <p v-if="lastUploadLog.skippedReason" class="text-sm text-muted-foreground">{{ lastUploadLog.skippedReason }}</p>
      </section>

      <section v-if="successfulFiles.length" class="rounded-xl border p-4">
        <h2 class="font-semibold">Uploaded files ({{ successfulFiles.length }})</h2>
        <ul class="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1" aria-label="Uploaded file names">
          <li v-for="(file, index) in successfulFiles" :key="`${file.path}-${index}`" class="break-all text-sm text-muted-foreground">
            {{ file.name }}
          </li>
        </ul>
      </section>

      <section v-if="usesAlbums" class="rounded-xl border p-4">
        <div class="mb-3 flex items-center gap-2">
          <FolderPlus class="size-4 text-primary" />
          <h2 class="font-semibold">Albums updated</h2>
        </div>
        <p v-if="!state.albumsUpdated.length" class="text-sm text-muted-foreground">No album updates were confirmed.</p>
        <ul v-else class="space-y-2">
          <li v-for="(album, index) in state.albumsUpdated" :key="`${album.AlbumName}-${index}`" class="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2">
            <span class="min-w-0 break-all text-sm font-medium">{{ album.AlbumName }}</span>
            <span class="shrink-0 text-xs text-muted-foreground">{{ album.ItemsAdded }} {{ album.ItemsAdded === 1 ? 'file' : 'files' }} added</span>
          </li>
        </ul>
      </section>

      <section v-if="state.albumErrors.length" class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
        <div class="mb-2 flex items-center gap-2 text-amber-700 dark:text-amber-300"><AlertTriangle class="size-4" /><h2 class="font-semibold">Album updates needing attention</h2></div>
        <p class="mb-2 text-sm">Successfully uploaded files are already in your library, but some could not be added to an album.</p>
        <p v-for="(error, index) in state.albumErrors" :key="`${error.AlbumName}-${index}`" class="text-sm text-muted-foreground"><span class="font-medium text-foreground">{{ error.AlbumName || 'Album' }}:</span> {{ error.Error }}</p>
      </section>

      <details v-if="state.results.fail.length || state.results.skipped.length || state.results.cancelled.length" class="rounded-xl border p-4 text-sm">
        <summary class="cursor-pointer">Review failed, cancelled and skipped files</summary>
        <p v-for="(path, index) in state.results.cancelled" :key="`cancel-${index}`" class="mt-2 break-all">{{ path.split(/[\\/]/).pop() }}: Cancelled</p>
        <p v-for="(failure, index) in state.results.fail" :key="`failure-${index}`" class="mt-2 break-all">{{ failure }}</p>
        <p v-for="(skip, index) in state.results.skipped" :key="`skip-${index}`" class="mt-2 break-all">{{ skip.paths.map(path => path.split(/[\\/]/).pop()).join(', ') }}: {{ skip.reason }}</p>
      </details>

      <div class="flex flex-col gap-2 pb-2 sm:flex-row sm:justify-end">
        <Button variant="outline" @click="copyResults"><ClipboardCheck class="size-4" />{{ copyButtonText }}</Button>
        <Button @click="uploadManager.dismissCompletion()"><Home class="size-4" />Back to home</Button>
      </div>
    </div>
  </div>
</template>
