<script setup lang="ts">
import { computed, nextTick, ref, onMounted, watch } from 'vue'
import { Dialogs } from '@wailsio/runtime'
import { ConfigManager } from '../bindings/app/backend'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import Button from './components/ui/button/Button.vue'
import { ChevronRight } from '@lucide/vue'
import { setUploadLogEnabled, uploadLogEnabled } from './utils/uploadLogWriter'

import {
    NumberField,
    NumberFieldContent,
    NumberFieldDecrement,
    NumberFieldIncrement,
    NumberFieldInput,
} from '@/components/ui/number-field'

interface Settings {
    proxy: string
    useQuota: boolean
    saver: boolean
    recursive: boolean
    forceUpload: boolean
    pairLivePhotos: boolean
    skipIncompleteLivePhotos: boolean
    updateExistingPhotosToLive: boolean
    deleteFromHost: boolean
    disableUnsupportedFilesFilter: boolean
    setDateFromFilename: boolean
    uploadThreads: number
}

type BooleanSetting = Exclude<keyof Settings, 'proxy' | 'uploadThreads'>

const settings = ref<Settings>({
    proxy: '',
    useQuota: false,
    saver: false,
    recursive: false,
    forceUpload: false,
    pairLivePhotos: false,
    skipIncompleteLivePhotos: true,
    updateExistingPhotosToLive: false,
    deleteFromHost: false,
    disableUnsupportedFilesFilter: false,
    setDateFromFilename: false,
    uploadThreads: 0
})
const isHydrating = ref(true)
const backgroundMode = ref('default')
const backgroundColor = ref('#101214')
const backgroundBusy = ref(false)
const backgroundError = ref('')
const backgroundAccount = ref('')
const emit = defineEmits<{ backgroundChanged: [] }>()

interface SwitchRow {
    key: BooleanSetting
    id: string
    label: string
    hint: string
    child?: boolean
    destructive?: boolean
}

// Plain-language labels; each row still writes the same stored setting.
const uploadingRows: SwitchRow[] = [
    { key: 'recursive', id: 'recursive', label: 'Include subfolders', hint: 'When you choose a folder, also upload what is inside its subfolders.' },
    { key: 'setDateFromFilename', id: 'set-date-from-filename', label: 'Use date from filename', hint: 'Set the upload date from names like IMG_20240131_120000.jpg.' },
]
const qualityRows: SwitchRow[] = [
    { key: 'saver', id: 'saver-mode', label: 'Storage saver quality', hint: 'Upload in Storage saver quality instead of original quality.' },
    { key: 'useQuota', id: 'use-quota', label: 'Count against storage', hint: 'Uploads use your Google account storage (Use Quota).' },
]
const liveRows: SwitchRow[] = [
    { key: 'pairLivePhotos', id: 'pair-live-photos', label: 'Pair Apple Live Photos', hint: 'Find photo and MOV pairs from embedded metadata and upload each pair as one item.' },
    { key: 'skipIncompleteLivePhotos', id: 'skip-incomplete-live-photos', label: 'Skip incomplete pairs', hint: 'If the photo or the video is missing, do not upload the other one on its own.', child: true },
    { key: 'updateExistingPhotosToLive', id: 'update-existing-photos-to-live', label: 'Upgrade already-uploaded photos', hint: 'Re-upload a static photo with its MOV so it becomes a Live Photo. Needs both local files.', child: true },
]
const advancedRows: SwitchRow[] = [
    { key: 'forceUpload', id: 'force-upload', label: 'Force upload', hint: 'Upload single files even if they are already in Google Photos. Live Photo pairs are still checked.' },
    { key: 'disableUnsupportedFilesFilter', id: 'filter-unsupported', label: 'Upload unsupported file types', hint: 'Turn off the file type filter (Disable Unsupported Files Filter).' },
    { key: 'deleteFromHost', id: 'delete-host', label: 'Delete files from this PC after upload', hint: 'Removes each local file once its upload succeeds. This cannot be undone.', destructive: true },
]
const rowDisabled = (row: SwitchRow) => !!row.child && !settings.value.pairLivePhotos

// Advanced opens by default when one of its options is already on, so it is never hidden.
const advancedOpen = ref(false)
const advancedActive = computed(() => [
    settings.value.forceUpload && 'Force upload',
    settings.value.deleteFromHost && 'Delete after upload',
    settings.value.disableUnsupportedFilesFilter && 'All file types',
    settings.value.proxy && 'Proxy',
].filter(Boolean).join(' · '))
watch(isHydrating, hydrating => {
    if (!hydrating && advancedActive.value) advancedOpen.value = true
})
function onAdvancedToggle(event: Event) {
    advancedOpen.value = (event.target as HTMLDetailsElement).open
}

onMounted(async () => {
    try {
        const config = await ConfigManager.GetSettings()
        settings.value = {
            proxy: config.proxy || '',
            useQuota: config.useQuota || false,
            saver: config.saver || false,
            recursive: config.recursive || false,
            forceUpload: config.forceUpload || false,
            pairLivePhotos: config.pairLivePhotos || false,
            skipIncompleteLivePhotos: config.skipIncompleteLivePhotos ?? true,
            updateExistingPhotosToLive: config.updateExistingPhotosToLive || false,
            deleteFromHost: config.deleteFromHost || false,
            disableUnsupportedFilesFilter: config.disableUnsupportedFilesFilter || false,
            setDateFromFilename: config.setDateFromFilename || false,
            uploadThreads: config.uploadThreads || 1
        }
        backgroundMode.value = config.backgroundMode || 'default'
        backgroundColor.value = config.backgroundColor || '#101214'
        backgroundAccount.value = config.selected || ''
    } finally {
        await nextTick()
        isHydrating.value = false
    }
})

async function setBackgroundColor() {
    backgroundBusy.value = true
    backgroundError.value = ''
    try {
        await ConfigManager.SetAppBackgroundColor(backgroundColor.value)
        backgroundMode.value = 'color'
        emit('backgroundChanged')
    } catch {
        backgroundError.value = 'Could not save the background color.'
    } finally {
        backgroundBusy.value = false
    }
}

async function chooseBackgroundImage() {
    backgroundError.value = ''
    try {
        const path = await Dialogs.OpenFile({
            Title: 'Choose app background image',
            CanChooseFiles: true,
            CanChooseDirectories: false,
            AllowsMultipleSelection: false,
            Filters: [{ DisplayName: 'Image files (PNG, JPEG, GIF)', Pattern: '*.png;*.jpg;*.jpeg;*.gif' }],
        })
        if (!path || Array.isArray(path)) return
        backgroundBusy.value = true
        await ConfigManager.SetAppBackgroundImage(path)
        backgroundMode.value = 'image'
        emit('backgroundChanged')
    } catch {
        backgroundError.value = 'Could not save that image. Choose a valid PNG, JPEG, or GIF under 5 MiB.'
    } finally {
        backgroundBusy.value = false
    }
}

async function resetBackground() {
    backgroundBusy.value = true
    backgroundError.value = ''
    try {
        await ConfigManager.ResetAppBackground()
        backgroundMode.value = 'default'
        backgroundColor.value = '#101214'
        emit('backgroundChanged')
    } catch {
        backgroundError.value = 'Could not reset the background.'
    } finally {
        backgroundBusy.value = false
    }
}

// Watch for changes to proxy value and update backend
watch(() => settings.value.proxy, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetProxy(newValue)
})

// Create individual watchers for each boolean setting
watch(() => settings.value.useQuota, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetUseQuota(newValue)
})

watch(() => settings.value.saver, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetSaver(newValue)
})

watch(() => settings.value.recursive, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetRecursive(newValue)
})

watch(() => settings.value.forceUpload, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetForceUpload(newValue)
})

watch(() => settings.value.pairLivePhotos, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetPairLivePhotos(newValue)
    if (newValue && !settings.value.skipIncompleteLivePhotos) {
        settings.value.skipIncompleteLivePhotos = true
        await ConfigManager.SetSkipIncompleteLivePhotos(true)
    }
})

watch(() => settings.value.skipIncompleteLivePhotos, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetSkipIncompleteLivePhotos(newValue)
})

watch(() => settings.value.updateExistingPhotosToLive, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetUpdateExistingPhotosToLive(newValue)
})

watch(() => settings.value.deleteFromHost, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetDeleteFromHost(newValue)
})

watch(() => settings.value.disableUnsupportedFilesFilter, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetDisableUnsupportedFilesFilter(newValue)
})

watch(() => settings.value.setDateFromFilename, async (newValue) => {
    if (isHydrating.value) return
    await ConfigManager.SetSetDateFromFilename(newValue)
})

watch(() => settings.value.uploadThreads, async (newValue) => {
    if (isHydrating.value) return
    if (newValue < 1) {
        settings.value.uploadThreads = 1
    } else {
        await ConfigManager.SetUploadThreads(newValue)
    }
})
</script>

<template>
  <div class="m-4 flex flex-col gap-4">
    <section class="space-y-3 rounded-xl border p-4" aria-labelledby="settings-uploading">
      <h2 id="settings-uploading" class="text-sm font-semibold">Uploading</h2>
      <NumberField
        id="upload-threads"
        v-model="settings.uploadThreads"
        class="flex items-center justify-between gap-4"
      >
        <div class="min-w-0">
          <Label for="upload-threads">Files at the same time</Label>
          <p class="text-xs text-muted-foreground">Upload threads. More is faster on a good connection.</p>
        </div>
        <NumberFieldContent class="w-28 shrink-0">
          <NumberFieldDecrement class="cursor-pointer" :disabled="settings.uploadThreads <= 1" />
          <NumberFieldInput />
          <NumberFieldIncrement class="cursor-pointer" />
        </NumberFieldContent>
      </NumberField>
      <div v-for="row in uploadingRows" :key="row.id" class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <Label :for="row.id" class="cursor-pointer">{{ row.label }}</Label>
          <p class="text-xs text-muted-foreground">{{ row.hint }}</p>
        </div>
        <Switch :id="row.id" v-model="settings[row.key]" />
      </div>
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <Label for="upload-log" class="cursor-pointer">Save an upload log in the folder</Label>
          <p class="text-xs text-muted-foreground">Writes gph-u.log listing uploaded and not-uploaded files, with their album. Newest upload on top.</p>
        </div>
        <Switch id="upload-log" :model-value="uploadLogEnabled" @update:model-value="setUploadLogEnabled" />
      </div>
    </section>

    <section class="space-y-3 rounded-xl border p-4" aria-labelledby="settings-quality">
      <h2 id="settings-quality" class="text-sm font-semibold">Quality and storage</h2>
      <div v-for="row in qualityRows" :key="row.id" class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <Label :for="row.id" class="cursor-pointer">{{ row.label }}</Label>
          <p class="text-xs text-muted-foreground">{{ row.hint }}</p>
        </div>
        <Switch :id="row.id" v-model="settings[row.key]" />
      </div>
    </section>

    <section class="space-y-3 rounded-xl border p-4" aria-labelledby="settings-live">
      <h2 id="settings-live" class="text-sm font-semibold">Live Photos</h2>
      <div
        v-for="row in liveRows"
        :key="row.id"
        class="flex items-center justify-between gap-4 transition-opacity"
        :class="[row.child ? 'border-l-2 pl-3' : '', rowDisabled(row) ? 'opacity-45' : '']"
      >
        <div class="min-w-0">
          <Label :for="row.id" :class="rowDisabled(row) ? 'cursor-not-allowed' : 'cursor-pointer'">{{ row.label }}</Label>
          <p class="text-xs text-muted-foreground">{{ row.hint }}</p>
        </div>
        <Switch :id="row.id" v-model="settings[row.key]" :disabled="rowDisabled(row)" />
      </div>
    </section>

    <section class="space-y-3 rounded-xl border p-4" aria-labelledby="settings-appearance">
      <div>
        <h2 id="settings-appearance" class="text-sm font-semibold">Appearance</h2>
        <p class="text-xs text-muted-foreground">{{ backgroundAccount ? `Background for ${backgroundAccount}` : 'No account selected · background fallback' }} · Saved on this PC. Images: PNG, JPEG, or GIF under 5 MiB.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <input
          v-model="backgroundColor"
          type="color"
          aria-label="Choose app background color"
          class="size-9 cursor-pointer rounded border-0 bg-transparent p-0"
        >
        <Button variant="outline" size="sm" :disabled="backgroundBusy" @click="setBackgroundColor">Use color</Button>
        <Button variant="outline" size="sm" :disabled="backgroundBusy" @click="chooseBackgroundImage">Choose image</Button>
        <Button variant="ghost" size="sm" :disabled="backgroundBusy || backgroundMode === 'default'" @click="resetBackground">Reset</Button>
        <span v-if="backgroundMode !== 'default'" class="text-xs text-muted-foreground">{{ backgroundMode === 'image' ? 'Image active' : 'Color active' }}</span>
      </div>
      <p v-if="backgroundError" role="alert" class="text-xs text-destructive">{{ backgroundError }}</p>
    </section>

    <details
      class="group rounded-xl border p-4"
      :open="advancedOpen"
      @toggle="onAdvancedToggle"
    >
      <summary class="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronRight class="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
        Advanced
        <span v-if="advancedActive" class="ml-auto truncate text-xs font-normal text-amber-500">On: {{ advancedActive }}</span>
      </summary>
      <div class="mt-3 space-y-3">
        <div v-for="row in advancedRows" :key="row.id" class="flex items-center justify-between gap-4">
          <div class="min-w-0">
            <Label :for="row.id" class="cursor-pointer" :class="row.destructive ? 'text-destructive' : ''">{{ row.label }}</Label>
            <p class="text-xs text-muted-foreground">{{ row.hint }}</p>
          </div>
          <Switch :id="row.id" v-model="settings[row.key]" :variant="row.destructive ? 'destructive' : undefined" />
        </div>
        <div class="space-y-1">
          <Label for="proxy-url">Proxy</Label>
          <Input id="proxy-url" v-model="settings.proxy" type="text" placeholder="Proxy URL (optional)" />
        </div>
      </div>
    </details>
  </div>
</template>
