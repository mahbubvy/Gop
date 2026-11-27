<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Dialogs } from '@wailsio/runtime'
import { ConfigManager } from '../bindings/app/backend'
import Button from './components/ui/button/Button.vue'
import { Input } from './components/ui/input'
import { Label } from './components/ui/label'
import { Switch } from './components/ui/switch'
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, Download, Folder, Search, Trash2 } from '@lucide/vue'

const props = defineProps<{ account: string }>()
const emit = defineEmits<{ back: [] }>()
const rows = ref<{ path: string; folder: string; size: number; recordedAt: string; origin: string }[]>([])
const search = ref('')
const appliedSearch = ref('')
const offset = ref(0)
const hasMore = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const selected = ref<string[]>([])
const confirming = ref(false)
const recordUploads = ref(true)
const skipRecordedUploads = ref(false)
const ready = ref(false)
const bypassedBySafety = ref(false)
const groups = computed(() => {
  const groups = new Map<string, typeof rows.value>()
  for (const row of rows.value) groups.set(row.folder, [...(groups.get(row.folder) || []), row])
  return [...groups].map(([folder, files]) => ({ folder, files }))
})

async function load() {
  busy.value = true; error.value = ''; selected.value = []; confirming.value = false
  try {
    const page = await ConfigManager.GetUploadRecords(props.account, appliedSearch.value, offset.value)
    rows.value = page.rows; hasMore.value = page.hasMore
  } catch { error.value = 'Could not read local records. Nothing was removed. Try again.'; rows.value = [] }
  finally { busy.value = false }
}
async function initialize() {
  busy.value = true; error.value = ''
  try {
    const settings = await ConfigManager.GetSettings()
    recordUploads.value = settings.recordUploads
    skipRecordedUploads.value = settings.skipRecordedUploads
    bypassedBySafety.value = settings.forceUpload || settings.deleteFromHost
    ready.value = true
    await load()
  } catch { error.value = 'Could not load record settings. Try again.' }
  finally { busy.value = false }
}
async function toggle(kind: 'record' | 'skip') {
  busy.value = true; error.value = ''
  try {
    if (kind === 'record') { await ConfigManager.SetRecordUploads(!recordUploads.value); recordUploads.value = !recordUploads.value }
    else { await ConfigManager.SetSkipRecordedUploads(!skipRecordedUploads.value); skipRecordedUploads.value = !skipRecordedUploads.value }
  } catch { error.value = 'Could not save the setting. Please retry.' }
  finally { busy.value = false }
}
async function find() { offset.value = 0; appliedSearch.value = search.value; await load() }
async function page(direction: number) { offset.value = Math.max(0, offset.value + direction * 50); await load() }
async function forget() {
  busy.value = true; error.value = ''; notice.value = ''
  try {
    await ConfigManager.ForgetUploadRecords(props.account, [...selected.value])
    notice.value = 'Selected local records forgotten. Your files and Google Photos were not changed.'
    offset.value = 0; await load()
  } catch { error.value = 'Could not forget the selected records. Try again.' }
  finally { busy.value = false; confirming.value = false }
}
async function exportRecords() {
  busy.value = true; error.value = ''; notice.value = ''
  try {
    const path = await Dialogs.SaveFile({ Title: 'Export all upload records for this account', Filename: 'gotohp-upload-records.csv', Filters: [{ DisplayName: 'CSV', Pattern: '*.csv' }] })
    if (path) { await ConfigManager.ExportUploadRecords(props.account, path); notice.value = 'All records for this account exported, including full file paths.' }
  } catch { error.value = 'Export failed. Try a new filename or another location.' }
  finally { busy.value = false }
}
onMounted(initialize)
</script>

<template>
  <section class="w-full max-w-2xl space-y-4 pt-6 pb-16" style="--wails-draggable: none">
    <div class="flex items-center justify-between gap-3">
      <Button variant="ghost" size="sm" class="-ml-2" :disabled="busy" @click="emit('back')"><ArrowLeft class="size-4" />Home</Button>
      <p class="min-w-0 truncate text-xs text-muted-foreground">{{ account }} · This PC only</p>
    </div>
    <div>
      <h1 class="text-xl font-semibold">Upload records</h1>
      <p class="mt-1 text-sm text-muted-foreground">Files this PC has already uploaded. They show past success, not whether files are still in Google Photos. Renamed, moved or changed files count as new.</p>
    </div>

    <div class="space-y-3 rounded-xl border p-4">
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <Label for="record-uploads" class="cursor-pointer">Keep local upload records</Label>
          <p class="text-xs text-muted-foreground">Turning this off keeps existing records.</p>
        </div>
        <Switch id="record-uploads" :model-value="recordUploads" :disabled="busy || !ready" @update:model-value="toggle('record')" />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <Label for="skip-recorded" class="cursor-pointer">Skip files recorded as uploaded</Label>
          <p class="text-xs text-muted-foreground">Matches account, full path, size and modified time. Existing records still apply when recording is off.</p>
        </div>
        <Switch id="skip-recorded" :model-value="skipRecordedUploads" :disabled="busy || !ready" @update:model-value="toggle('skip')" />
      </div>
      <p v-if="bypassedBySafety" class="flex gap-2 rounded-md bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />Force upload or Delete files after upload is on in Settings → Advanced, so local skipping is currently bypassed.</p>
    </div>

    <form class="flex gap-2" role="search" @submit.prevent="find">
      <div class="relative min-w-0 flex-1">
        <Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input v-model="search" type="search" class="h-9 pl-8" placeholder="Search file or folder path" aria-label="Search file or folder path" :disabled="busy" />
      </div>
      <Button type="submit" variant="outline" :disabled="busy">Search</Button>
    </form>

    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-muted-foreground">{{ selected.length ? `${selected.length} selected` : 'Select records to forget them.' }}</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" :disabled="busy" @click="exportRecords"><Download class="size-4" />Export CSV</Button>
        <Button variant="outline" size="sm" class="text-destructive hover:text-destructive" :disabled="busy || !selected.length" @click="confirming = true"><Trash2 class="size-4" />Forget selected</Button>
      </div>
    </div>

    <div v-if="confirming" role="alert" class="space-y-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
      <p>Forget {{ selected.length }} local {{ selected.length === 1 ? 'record' : 'records' }}? No files or Google Photos media are deleted, but these files may upload again.</p>
      <div class="flex gap-2">
        <Button variant="destructive" size="sm" :disabled="busy" @click="forget">Forget {{ selected.length }}</Button>
        <Button variant="outline" size="sm" :disabled="busy" @click="confirming = false">Cancel</Button>
      </div>
    </div>
    <p v-if="notice" role="status" class="rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">{{ notice }}</p>
    <div v-if="error" role="alert" class="space-y-2 rounded-xl border p-4 text-sm"><p>{{ error }}</p><Button variant="outline" size="sm" :disabled="busy" @click="initialize">Try again</Button></div>
    <p v-if="busy" role="status" class="text-sm text-muted-foreground">Working…</p>
    <p v-else-if="!rows.length && !error" class="rounded-xl border p-5 text-center text-sm text-muted-foreground">{{ appliedSearch ? 'No matching records.' : 'No recorded uploads for this account yet. Earlier uploads are not imported automatically.' }}</p>

    <details v-for="group in groups" :key="JSON.stringify([appliedSearch, offset, group.folder])" class="group rounded-xl border">
      <summary class="flex cursor-pointer list-none items-center gap-2 p-3 [&::-webkit-details-marker]:hidden">
        <ChevronRight class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        <Folder class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-sm font-medium" :title="group.folder">{{ group.folder }}</span>
        <span class="shrink-0 text-xs text-muted-foreground">{{ group.files.length }}</span>
      </summary>
      <ul class="divide-y border-t">
        <li v-for="row in group.files" :key="row.path">
          <label class="flex cursor-pointer items-start gap-3 px-3 py-2 text-sm hover:bg-muted/40">
            <input v-model="selected" type="checkbox" class="mt-1 size-4 accent-primary" :value="row.path" :disabled="busy" :aria-label="`Select ${row.path}`">
            <span class="min-w-0 flex-1">
              <span class="block truncate" :title="row.path">{{ row.path.split(/[\\/]/).pop() }}</span>
              <span class="block text-xs text-muted-foreground">{{ new Date(row.recordedAt).toLocaleString() }} · {{ (row.size / 1048576).toFixed(2) }} MB</span>
            </span>
            <span class="shrink-0 rounded-full px-2 py-0.5 text-[11px]" :class="row.origin === 'remote-match' ? 'bg-muted text-muted-foreground' : 'bg-primary/15 text-primary'">{{ row.origin === 'remote-match' ? 'Already in library' : 'Uploaded' }}</span>
          </label>
        </li>
      </ul>
    </details>

    <div v-if="rows.length || offset > 0" class="flex items-center justify-between gap-2">
      <Button variant="outline" size="sm" :disabled="busy || offset === 0" @click="page(-1)"><ChevronLeft class="size-4" />Previous</Button>
      <span class="text-xs text-muted-foreground">Page {{ offset / 50 + 1 }} · up to 50 records</span>
      <Button variant="outline" size="sm" :disabled="busy || !hasMore || !!error" @click="page(1)">Next<ChevronRight class="size-4" /></Button>
    </div>
  </section>
</template>
