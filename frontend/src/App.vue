<script setup lang="ts">
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useColorMode } from '@vueuse/core'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { CloudUpload, Files, FolderOpen, FolderPlus, Folders, History, Images, ListChecks, Settings, Star, UserPlus, X } from '@lucide/vue'
import DebugLogButton from './components/DebugLogButton.vue'
import { ConfigManager } from '../bindings/app/backend'
import { Dialogs, Events } from '@wailsio/runtime'
import Button from "./components/ui/button/Button.vue"
import GoogleAccountSelect from './components/GoogleAccountSelect.vue'
import GoogleAuthSetup from "./components/GoogleAuthSetup.vue"
import './index.css'
import SettingsPanel from "./SettingsPanel.vue"
import Upload from './Upload.vue'
import UploadComplete from './UploadComplete.vue'
import AlbumHistory from './AlbumHistory.vue'
import SavedAlbums from './SavedAlbums.vue'
import AlbumTabs, { type AlbumTab } from './components/AlbumTabs.vue'
import UploadRecords from './UploadRecords.vue'
import { uploadManager } from './utils/UploadManager'
import { writeUploadLogs } from './utils/uploadLogWriter'
import { uploadModes, useUploadSelection } from './utils/uploadSelection'
import { findAlbumByName, findAlbumDisplayName, isAlbumIdentifier, type KnownAlbum } from './utils/albumDisplayName'
import { errorCategory, safeName } from './utils/debugLog'
import { folderCounts } from './utils/uploadPresentation'
import versionInfo from '../../build/windows/info.json'
import Toaster from './components/ui/sonner/Sonner.vue'

import { toast } from "vue-sonner"

useColorMode().value = "dark"

const { state: uploadState } = uploadManager

interface RecentAlbum {
  albumId: string
  albumName: string
  lastUsedAt: number
}

interface SavedAlbum {
  albumId: string
  albumName: string
}

type RecentAlbumEntryMode = 'normal' | 'drag-drop'

interface ShortcutAlbum {
  kind: 'recent' | 'saved'
  albumId: string
  albumName: string
}

const modeIcons = { regular: Images, album: FolderPlus, 'auto-album': Folders } as const

// Drag state for the drop overlay
const isDraggingFiles = ref(false)
// Display name for uploads started from a home album shortcut or an album drop target.
const shortcutAlbumName = ref('')

const selectedOption = ref('')
const options = ref<string[]>([])
const accountAvatars = ref<Record<string, string>>({})
const isManagingAvatar = ref(false)
const accountNeedsTokenBinding = ref<Record<string, boolean>>({})
const tokenBindingEmail = ref('')
const isExtractingTokenBinding = ref(false)
const isAccountSetupOpen = ref(false)
const removingAccount = ref('')
const isRecentAlbumScreen = ref(false)
const isLoadingRecentAlbums = ref(false)
const recentAlbums = ref<RecentAlbum[]>([])
const selectedRecentAlbum = ref<RecentAlbum | null>(null)
const recentAlbumEntryMode = ref<RecentAlbumEntryMode>('normal')
const pendingRecentSources = ref<string[]>([])
const isSavedAlbumScreen = ref(false)
const savedAlbums = ref<SavedAlbum[]>([])
const selectedSavedAlbum = ref<SavedAlbum | null>(null)
const savedAlbumEntryMode = ref<RecentAlbumEntryMode>('normal')
const pendingSavedSources = ref<string[]>([])
const isSavingAlbum = ref(false)
const isAlbumHistoryOpen = ref(false)
const isUploadRecordsOpen = ref(false)
const recordReviewOpen = ref(false)
const recordReviewLoading = ref(false)
const recordReviewError = ref('')
const recordReview = ref({ total: 0, matched: 0, usesAlbums: false })
let recordReviewResolve: ((value: boolean | null) => void) | null = null
let recordReviewGeneration = 0
let recordReviewId = ''
const isSettingsOpen = ref(false)
const isExportingLog = ref(false)
const appBackgroundMode = ref('default')
const appBackgroundColor = ref('#101214')
const appBackgroundImage = ref('')
const appBackgroundStyle = computed(() => {
  if (appBackgroundMode.value === 'image' && appBackgroundImage.value) {
    return {
      backgroundColor: '#101214',
      backgroundImage: `linear-gradient(rgba(8, 10, 12, 0.56), rgba(8, 10, 12, 0.56)), url("${appBackgroundImage.value}")`,
      backgroundPosition: 'center',
      backgroundSize: 'cover',
    }
  }
  if (appBackgroundMode.value === 'color') {
    return {
      backgroundColor: appBackgroundColor.value,
      backgroundImage: 'linear-gradient(rgba(8, 10, 12, 0.48), rgba(8, 10, 12, 0.48))',
    }
  }
  return {}
})
const currentScreen = computed(() => isAccountSetupOpen.value ? 'account-setup' : isSettingsOpen.value ? 'settings' : uploadState.isUploading ? 'uploading' : uploadState.completionVisible ? 'upload-results' : recordReviewOpen.value ? 'record-review' : isUploadRecordsOpen.value ? 'upload-records' : isAlbumHistoryOpen.value ? 'album-history' : isSavedAlbumScreen.value ? 'saved-albums' : isRecentAlbumScreen.value ? 'recent-albums' : showAlbumInput.value ? 'selection-review' : 'home')

async function refreshAppBackground() {
  try {
    const config = await ConfigManager.GetSettings()
    appBackgroundMode.value = config.backgroundMode || 'default'
    appBackgroundColor.value = config.backgroundColor || '#101214'
    appBackgroundImage.value = appBackgroundMode.value === 'image'
      ? await ConfigManager.GetAppBackgroundImageDataURL()
      : ''
  } catch (error) {
    console.warn('Could not load saved app background:', error)
  }
}

const selection = useUploadSelection({
  reviewAuto: true,
  previewAuto: paths => ConfigManager.PreviewAutoAlbums(paths),
  countCandidates: paths => ConfigManager.CountUploadCandidates(paths),
  getAccount: () => selectedOption.value,
  isUploading: () => uploadState.isUploading,
  openFile: options => Dialogs.OpenFile(options),
  chooseAutoFolders: () => ConfigManager.ChooseAutoFolders(),
  setSelected: account => ConfigManager.SetSelected(account),
  setAlbumName: name => ConfigManager.SetAlbumName(name),
  setAlbumAutoMode: auto => ConfigManager.SetAlbumAutoMode(auto),
  reviewRecords: files => reviewLocalRecords(files),
  startUpload: (files, bypassLocalRecords, displayName) => {
    uploadManager.setNextAlbumDisplayName(isRecentAlbumScreen.value ? selectedRecentAlbum.value?.albumName || '' : isSavedAlbumScreen.value ? selectedSavedAlbum.value?.albumName || '' : displayName || shortcutAlbumName.value || '')
    return Events.Emit('startUpload', { files, bypassLocalRecords: !!bypassLocalRecords })
  },
  onError: error => toast.error('Could not prepare upload', {
    description: error instanceof Error ? error.message : String(error),
  }),
})
const { mode: uploadMode, busy: selectionBusy, pendingFiles, albumName: albumNameOrKey, albumDisplayName } = selection
const albumIdentifier = computed(() => isAlbumIdentifier(albumNameOrKey.value.trim()))
const albumDisplayNameEdited = ref(false)
let albumNameLookupTimer: ReturnType<typeof setTimeout> | undefined
let albumNameLookupGeneration = 0
const showAlbumInput = computed(() => pendingFiles.value.length > 0)
const controlsBusy = computed(() => selectionBusy.value || selection.starting.value || !!removingAccount.value || isExtractingTokenBinding.value || isLoadingRecentAlbums.value || isManagingAvatar.value)
const sourceNames = computed(() => selection.previewFolders.value.map(path => ({ path, name: path.split(/[\\/]/).filter(Boolean).pop() || path })))
// Register after all screen dependencies exist: watch evaluates its source now.
const albumScreens = ['recent-albums', 'saved-albums', 'album-history']
watch(currentScreen, async (screen, previous) => {
  await nextTick()
  if (isSettingsOpen.value || isAccountSetupOpen.value) return
  if (albumScreens.includes(screen) && albumScreens.includes(previous)) return
  const albumInput = document.getElementById('album-input')
  if (albumInput) {
    albumInput.focus({ preventScroll: true })
    return
  }
  const heading = document.querySelector<HTMLElement>('main h1')
  if (heading) {
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  }
})
watch([albumNameOrKey, selectedOption, uploadMode], ([rawIdentifier]) => {
  if (albumNameLookupTimer) clearTimeout(albumNameLookupTimer)
  const generation = ++albumNameLookupGeneration
  albumDisplayNameEdited.value = false
  albumDisplayName.value = ''
  const albumID = rawIdentifier.trim()
  const account = selectedOption.value
  if (uploadMode.value !== 'album' || !account || !isAlbumIdentifier(albumID)) return

  albumNameLookupTimer = setTimeout(async () => {
    try {
      await ConfigManager.SetSelected(account)
      if (generation !== albumNameLookupGeneration || selectedOption.value !== account) return
      const [recent, history, saved] = await Promise.all([ConfigManager.GetRecentAlbums(), ConfigManager.GetAlbumHistory(), ConfigManager.GetSavedAlbums()])
      if (generation !== albumNameLookupGeneration || albumNameOrKey.value.trim() !== albumID || albumDisplayNameEdited.value) return
      albumDisplayName.value = findAlbumDisplayName(albumID, recent, history, saved)
    } catch (error) {
      console.warn('Could not look up the saved local album name:', error)
    }
  }, 250)
})
watch(() => uploadState.completionVisible, visible => {
  if (visible) {
    isRecentAlbumScreen.value = false
    selectedRecentAlbum.value = null
    pendingRecentSources.value = []
    isSavedAlbumScreen.value = false
    selectedSavedAlbum.value = null
    pendingSavedSources.value = []
  }
})

watch(selectedOption, async (newValue) => {
  isUploadRecordsOpen.value = false
  if (newValue) {
    closeRecentAlbums()
    closeSavedAlbums()
    try {
      await ConfigManager.SetSelected(newValue)
      await updateTokenBindingPrompt(newValue)
      await refreshAppBackground()
      console.log('Successfully updated selected value:', newValue)
    } catch (error) {
      console.error('Failed to update selected value:', error)
      toast.error('Failed to update selected account.')
    }
  } else {
    tokenBindingEmail.value = ''
  }
  void loadHomeAlbums()
})

// Recent and saved albums shown on the home screen and as drop targets.
const homeRecentAlbums = ref<RecentAlbum[]>([])
const homeSavedAlbums = ref<SavedAlbum[]>([])
const homeHistoryAlbums = ref<KnownAlbum[]>([])
const openShortcutKey = ref('')
const dragItemCount = ref(0)
let homeAlbumsGeneration = 0

async function loadHomeAlbums() {
  const account = selectedOption.value
  const generation = ++homeAlbumsGeneration
  if (!account) {
    homeRecentAlbums.value = []
    homeSavedAlbums.value = []
    homeHistoryAlbums.value = []
    return
  }
  try {
    await ConfigManager.SetSelected(account)
    const [recent, saved, history] = await Promise.all([ConfigManager.GetRecentAlbums(), ConfigManager.GetSavedAlbums(), ConfigManager.GetAlbumHistory()])
    if (generation !== homeAlbumsGeneration || selectedOption.value !== account) return
    homeRecentAlbums.value = [...recent].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
    homeSavedAlbums.value = saved
    homeHistoryAlbums.value = history
  } catch (error) {
    console.warn('Could not load albums for the home screen:', error)
  }
}

watch(currentScreen, screen => {
  if (screen === 'home') void loadHomeAlbums()
  else openShortcutKey.value = ''
})

// Each finished or cancelled upload leaves a gph-u.log in the uploaded folder(s).
watch(() => uploadState.finishedAt, finishedAt => {
  if (!finishedAt) return
  const { results } = uploadState
  void writeUploadLogs({
    account: selectedOption.value,
    finishedAt,
    cancelled: uploadState.cancelRequested,
    workPaths: [...uploadState.workPaths],
    totalFiles: uploadState.totalFiles,
    success: results.success.map(file => ({ path: file.path })),
    fail: [...results.fail],
    cancelledPaths: [...results.cancelled],
    skipped: results.skipped.map(skip => ({ paths: [...skip.paths], code: skip.code, reason: skip.reason })),
    albumName: uploadState.albumName,
    albumDisplayName: uploadState.albumDisplayName,
    albumAutoMode: uploadState.albumAutoMode,
    autoAlbumFolders: [...uploadState.autoAlbumFolders],
    albumErrors: uploadState.albumErrors.map(error => ({ ...error })),
  })
})

function shortcutName(albumId: string, fallback: string) {
  return homeSavedAlbums.value.find(album => album.albumId === albumId)?.albumName || fallback || 'Album'
}

const homeShortcutAlbums = computed<ShortcutAlbum[]>(() => {
  const items: ShortcutAlbum[] = []
  const latest = homeRecentAlbums.value[0]
  if (latest) items.push({ kind: 'recent', albumId: latest.albumId, albumName: shortcutName(latest.albumId, latest.albumName) })
  for (const album of homeSavedAlbums.value) {
    if (items.length >= 3) break
    if (items.some(item => item.albumId === album.albumId)) continue
    items.push({ kind: 'saved', albumId: album.albumId, albumName: album.albumName || 'Saved album' })
  }
  return items
})

const dropRecentAlbums = computed<ShortcutAlbum[]>(() => homeRecentAlbums.value.slice(0, 3)
  .map(album => ({ kind: 'recent', albumId: album.albumId, albumName: shortcutName(album.albumId, album.albumName) })))
const dropSavedAlbums = computed<ShortcutAlbum[]>(() => homeSavedAlbums.value
  .filter(album => !dropRecentAlbums.value.some(recent => recent.albumId === album.albumId))
  .slice(0, 3)
  .map(album => ({ kind: 'saved', albumId: album.albumId, albumName: album.albumName || 'Saved album' })))
const hasMoreRecentAlbums = computed(() => homeRecentAlbums.value.length > dropRecentAlbums.value.length)
const hasMoreSavedAlbums = computed(() => homeSavedAlbums.value.length > dropRecentAlbums.value.filter(album => homeSavedAlbums.value.some(saved => saved.albumId === album.albumId)).length + dropSavedAlbums.value.length)
const dropAlbumGroups = computed(() => [
  { key: 'recent', title: 'Drop onto a recent album', icon: History, albums: dropRecentAlbums.value, hasMore: hasMoreRecentAlbums.value, moreZone: 'recent-album', emptyText: 'Albums you upload to appear here.' },
  { key: 'saved', title: 'Drop onto a saved album', icon: Star, albums: dropSavedAlbums.value, hasMore: hasMoreSavedAlbums.value, moreZone: 'saved-album', emptyText: 'Save an album to drop onto it here.' },
])

function shortcutKey(album: ShortcutAlbum) {
  return `${album.kind}:${album.albumId}`
}

function toggleShortcut(album: ShortcutAlbum) {
  const key = shortcutKey(album)
  openShortcutKey.value = openShortcutKey.value === key ? '' : key
}

async function chooseForShortcut(kind: 'files' | 'folder', album: ShortcutAlbum) {
  shortcutAlbumName.value = album.albumName
  try {
    await selection.chooseRecentAlbum(kind, album.albumId)
  } finally {
    shortcutAlbumName.value = ''
  }
}

// New album screen: warn about a name the user already used, and offer existing albums.
const duplicateAlbum = computed(() => uploadMode.value === 'album' && showAlbumInput.value && !albumIdentifier.value
  ? findAlbumByName(albumNameOrKey.value, homeSavedAlbums.value, homeRecentAlbums.value, homeHistoryAlbums.value)
  : undefined)
const existingAlbumChoices = computed(() => [...dropRecentAlbums.value, ...dropSavedAlbums.value])

async function addToExistingAlbum(album: KnownAlbum) {
  const files = [...pendingFiles.value]
  if (!files.length || selectionBusy.value) return
  selection.cancelAlbum()
  await startDroppedAlbum(files, { kind: 'recent', albumId: album.albumId, albumName: album.albumName })
}

async function startDroppedAlbum(files: string[], album: ShortcutAlbum) {
  shortcutAlbumName.value = album.albumName
  try {
    await selection.startRecentAlbum(files, album.albumId)
  } finally {
    shortcutAlbumName.value = ''
  }
}

async function reviewLocalRecords(files: string[]): Promise<boolean | null> {
  const settings = await ConfigManager.GetSettings()
  if (!settings.skipRecordedUploads || settings.forceUpload || settings.deleteFromHost) return false
  recordReviewOpen.value = true
  recordReviewLoading.value = true
  recordReviewError.value = ''
  const generation = ++recordReviewGeneration
  recordReviewId = `${Date.now()}-${generation}`
  const decision = new Promise<boolean | null>(resolve => { recordReviewResolve = resolve })
  void ConfigManager.PreviewUploadRecords(files, recordReviewId).then(result => {
    if (generation !== recordReviewGeneration) return
    recordReview.value = result
    recordReviewLoading.value = false
    if (!result.matched) finishRecordReview(false)
  }).catch(() => {
    if (generation !== recordReviewGeneration) return
    recordReviewLoading.value = false
    recordReviewError.value = 'Could not check local records. Cancel, or continue using the normal uploader without local skipping.'
  })
  return decision
}

function finishRecordReview(bypass: boolean | null) {
  if (recordReviewLoading.value) void ConfigManager.CancelUploadRecordPreview(recordReviewId).catch(() => {})
  recordReviewGeneration++
  recordReviewOpen.value = false
  recordReviewLoading.value = false
  const resolve = recordReviewResolve
  recordReviewResolve = null
  resolve?.(bypass)
}

async function updateTokenBindingPrompt(email: string) {
  tokenBindingEmail.value = accountNeedsTokenBinding.value[email] ? email : ''
}

async function refreshCredentials() {
  try {
    const state = await ConfigManager.GetAccounts()
    const nextNeedsTokenBinding: Record<string, boolean> = {}
    const nextAccountAvatars: Record<string, string> = {}
    const nextOptions = state.accounts.map(account => {
      nextNeedsTokenBinding[account.email] = account.needsTokenBinding
      if (account.avatarDataURL) nextAccountAvatars[account.email] = account.avatarDataURL
      return account.email
    })

    accountNeedsTokenBinding.value = nextNeedsTokenBinding
    accountAvatars.value = nextAccountAvatars
    options.value = nextOptions
    selectedOption.value = state.selected || ''
    if (state.selected) await ConfigManager.SetSelected(state.selected)
    if (state.selected) {
      await updateTokenBindingPrompt(state.selected)
    } else {
      tokenBindingEmail.value = ''
    }
    await refreshAppBackground()
  } catch (error) {
    console.error('Failed to refresh Google accounts:', error)
    toast.error('Could not refresh Google accounts', {
      description: error instanceof Error ? error.message : String(error),
    })
  }
}

async function setAccountAvatar() {
  const email = selectedOption.value
  if (!email || isManagingAvatar.value) return

  isManagingAvatar.value = true
  try {
    const path = await Dialogs.OpenFile({
      Title: `Choose avatar for ${email}`,
      CanChooseFiles: true,
      CanChooseDirectories: false,
      AllowsMultipleSelection: false,
      Filters: [{ DisplayName: 'Image files (PNG, JPEG, GIF)', Pattern: '*.png;*.jpg;*.jpeg;*.gif' }],
    })
    if (!path || Array.isArray(path)) return

    await ConfigManager.SetAccountAvatar(email, path)
    await refreshCredentials()
    toast.success('Account avatar saved on this PC.')
  } catch (error) {
    toast.error('Could not save account avatar', {
      description: error instanceof Error ? error.message : String(error),
    })
  } finally {
    isManagingAvatar.value = false
  }
}

async function clearAccountAvatar() {
  const email = selectedOption.value
  if (!email || isManagingAvatar.value) return

  isManagingAvatar.value = true
  try {
    await ConfigManager.ClearAccountAvatar(email)
    await refreshCredentials()
    toast.success('Account avatar removed.')
  } catch (error) {
    toast.error('Could not remove account avatar', {
      description: error instanceof Error ? error.message : String(error),
    })
  } finally {
    isManagingAvatar.value = false
  }
}

async function addTokenBindingAliasFromADB() {
  if (!tokenBindingEmail.value) return

  isExtractingTokenBinding.value = true
  try {
    await ConfigManager.AddTokenBindingAliasFromADB(tokenBindingEmail.value)
    await refreshCredentials()
    tokenBindingEmail.value = ''
    toast.success('Token binding key added.')
  } catch (error) {
    console.error('Failed to add token binding key:', error)
    toast.error('Failed to add token binding key', {
      description: error instanceof Error ? error.message : String(error),
    })
  } finally {
    isExtractingTokenBinding.value = false
  }
}

async function removeCredentials(email: string) {
  removingAccount.value = email
  try {
    await ConfigManager.RemoveCredentials(email)

    const removedSelectedAccount = selectedOption.value === email
    await refreshCredentials()
    if (removedSelectedAccount && options.value.length > 0 && !selectedOption.value) {
      selectedOption.value = options.value[0]
    }
    toast.success('Credentials removed.')
    return true
  } catch (error) {
    console.error('Failed to remove credentials:', error)
    await refreshCredentials()
    const avatarCleanupFailed = error instanceof Error && error.message.startsWith('account was removed, but its local avatar could not be deleted:')
    toast.error(avatarCleanupFailed ? 'Account removed, but its local avatar could not be deleted.' : 'Failed to remove credentials.', {
      description: error instanceof Error ? error.message : String(error),
    })
    return false
  } finally {
    removingAccount.value = ''
  }
}

function openAccountSetup() {
  isAccountSetupOpen.value = true
}

async function openRecentAlbums(entryMode: RecentAlbumEntryMode, sources: string[] = []) {
  if (controlsBusy.value || !selectedOption.value || !sources.length && entryMode === 'drag-drop') return

  isLoadingRecentAlbums.value = true
  selectedRecentAlbum.value = null
  recentAlbumEntryMode.value = entryMode
  pendingRecentSources.value = [...sources]
  try {
    const [recent, saved] = await Promise.all([ConfigManager.GetRecentAlbums(), ConfigManager.GetSavedAlbums()])
    recentAlbums.value = recent
    savedAlbums.value = saved
    isRecentAlbumScreen.value = true
  } catch (error) {
    console.error('Failed to load recent albums:', error)
    toast.error('Could not load recent albums')
    pendingRecentSources.value = []
  } finally {
    isLoadingRecentAlbums.value = false
  }
}

async function openSavedAlbums(entryMode: RecentAlbumEntryMode = 'normal', sources: string[] = []) {
  if (controlsBusy.value || !selectedOption.value || entryMode === 'drag-drop' && !sources.length) return
  closeRecentAlbums()
  selectedSavedAlbum.value = null
  savedAlbumEntryMode.value = entryMode
  pendingSavedSources.value = [...sources]
  isSavedAlbumScreen.value = true
}

// Albums screen: one header with tabs over the existing recent, saved and history screens.
const albumQuery = ref('')
const albumDragDrop = computed(() => (isRecentAlbumScreen.value && recentAlbumEntryMode.value === 'drag-drop') || (isSavedAlbumScreen.value && savedAlbumEntryMode.value === 'drag-drop'))
const visibleRecentAlbums = computed(() => {
  const needle = albumQuery.value.trim().toLowerCase()
  if (!needle) return recentAlbums.value
  return recentAlbums.value.filter(album => recentAlbumLabel(album).toLowerCase().includes(needle))
})

function recentAlbumLabel(album: RecentAlbum) {
  return savedAlbums.value.find(item => item.albumId === album.albumId)?.albumName || album.albumName || 'Saved album'
}

async function switchAlbumTab(tab: AlbumTab) {
  if (selectionBusy.value) return
  // Files waiting from a drop travel with the user between Recent and Saved.
  const entryMode: RecentAlbumEntryMode = albumDragDrop.value ? 'drag-drop' : 'normal'
  const sources = isRecentAlbumScreen.value ? [...pendingRecentSources.value] : isSavedAlbumScreen.value ? [...pendingSavedSources.value] : []
  if (tab === 'history') {
    closeRecentAlbums()
    closeSavedAlbums()
    isAlbumHistoryOpen.value = true
    return
  }
  isAlbumHistoryOpen.value = false
  if (tab === 'saved') {
    await openSavedAlbums(entryMode, sources)
  } else {
    closeSavedAlbums()
    await openRecentAlbums(entryMode, sources)
  }
}

function closeAlbumScreens() {
  if (selectionBusy.value) return
  isAlbumHistoryOpen.value = false
  closeSavedAlbums()
  closeRecentAlbums()
}

watch(currentScreen, screen => {
  if (!albumScreens.includes(screen)) albumQuery.value = ''
})

function closeRecentAlbums() {
  if (selectionBusy.value) return
  isRecentAlbumScreen.value = false
  selectedRecentAlbum.value = null
  pendingRecentSources.value = []
}

function closeSavedAlbums() {
  if (selectionBusy.value) return
  isSavedAlbumScreen.value = false
  selectedSavedAlbum.value = null
  pendingSavedSources.value = []
}

async function selectRecentAlbum(album: RecentAlbum) {
  selectedRecentAlbum.value = album
  if (recentAlbumEntryMode.value !== 'drag-drop') return

  uploadManager.setNextAlbumDisplayName(album.albumName)
  await selection.startRecentAlbum(pendingRecentSources.value, album.albumId)
  if (uploadState.isUploading) closeRecentAlbums()
}

async function chooseForRecentAlbum(kind: 'files' | 'folder') {
  if (!selectedRecentAlbum.value) return
  uploadManager.setNextAlbumDisplayName(selectedRecentAlbum.value.albumName)
  await selection.chooseRecentAlbum(kind, selectedRecentAlbum.value.albumId)
  if (uploadState.isUploading) closeRecentAlbums()
}

async function saveAlbumShortcut(albumId: string, albumName: string) {
  await ConfigManager.SetSelected(selectedOption.value)
  await ConfigManager.SaveSavedAlbum(albumId, albumName)
  savedAlbums.value = await ConfigManager.GetSavedAlbums()
  toast.success('Album saved on this PC.')
}

async function saveAlbumIdentifier() {
  if (isSavingAlbum.value || !albumIdentifier.value || !albumNameOrKey.value.trim() || !albumDisplayName.value.trim()) return
  isSavingAlbum.value = true
  try {
    await saveAlbumShortcut(albumNameOrKey.value.trim(), albumDisplayName.value.trim())
  } catch (error) {
    toast.error('Could not save this album locally.', { description: error instanceof Error ? error.message : String(error) })
  } finally {
    isSavingAlbum.value = false
  }
}

async function saveRecentAlbum(album: RecentAlbum) {
  if (isSavingAlbum.value || savedAlbums.value.some(item => item.albumId === album.albumId)) return
  isSavingAlbum.value = true
  try {
    await saveAlbumShortcut(album.albumId, album.albumName || 'Saved album')
  } catch (error) {
    toast.error('Could not save this album locally.', { description: error instanceof Error ? error.message : String(error) })
  } finally {
    isSavingAlbum.value = false
  }
}

async function selectSavedAlbum(album: SavedAlbum) {
  selectedSavedAlbum.value = album
  if (savedAlbumEntryMode.value !== 'drag-drop' || !pendingSavedSources.value.length) return
  uploadManager.setNextAlbumDisplayName(album.albumName)
  await selection.startRecentAlbum(pendingSavedSources.value, album.albumId)
  if (uploadState.isUploading) closeSavedAlbums()
}

async function chooseForSavedAlbum(kind: 'files' | 'folder', album: SavedAlbum) {
  selectedSavedAlbum.value = album
  uploadManager.setNextAlbumDisplayName(album.albumName)
  await selection.chooseRecentAlbum(kind, album.albumId)
  if (uploadState.isUploading) closeSavedAlbums()
}

onMounted(async () => {
  await refreshCredentials()

})

// Global drag event handlers to detect file dragging
let dragLeaveTimeout: ReturnType<typeof setTimeout> | null = null

let dragCounter = 0

function cancelDragLeaveTimeout() {
  if (dragLeaveTimeout) {
    clearTimeout(dragLeaveTimeout)
    dragLeaveTimeout = null
  }
}

function clearDragState() {
  dragCounter = 0
  cancelDragLeaveTimeout()
  isDraggingFiles.value = false
}

function scheduleClearDragState(delayMs: number, checkCounter = false) {
  cancelDragLeaveTimeout()
  dragLeaveTimeout = setTimeout(() => {
    dragLeaveTimeout = null
    if (!checkCounter || dragCounter === 0) clearDragState()
  }, delayMs)
}

// WebKitGTK (Linux) reports dragged files as text/uri-list, not 'Files'.
function isFileTransfer(dt: DataTransfer | null): boolean {
  if (!dt?.types) return false
  return dt.types.includes('Files') || dt.types.includes('text/uri-list') || dt.types.includes('x-special/gnome-copied-files')
}

// Linux can deliver file:// URIs (e.g. from portable drives); turn them into plain paths.
function normalizeDroppedPath(p: string): string {
  let res = p.trim()
  if (res.startsWith('file://')) {
    res = res.slice(7)
    if (res.startsWith('localhost/')) res = res.slice(9)
  }
  try {
    res = decodeURIComponent(res)
  } catch {
    // keep the raw string if it is not valid URI encoding
  }
  return res
}

const onDragEnter = (e: DragEvent) => {
  if (!isFileTransfer(e.dataTransfer)) return
  dragCounter++
  cancelDragLeaveTimeout()
  const count = e.dataTransfer?.items?.length || 0
  if (count) dragItemCount.value = count
  isDraggingFiles.value = true
}

const onDragOver = (e: DragEvent) => {
  if (!isFileTransfer(e.dataTransfer)) return
  e.preventDefault()
  cancelDragLeaveTimeout()
  if (!isDraggingFiles.value) isDraggingFiles.value = true
}

const onDragLeave = (e: DragEvent) => {
  if (!isDraggingFiles.value) return
  dragCounter = Math.max(0, dragCounter - 1)
  // WebKitGTK may clear dataTransfer on leave/cancel, so don't gate on its types here.
  const isLeavingWindow = !e.relatedTarget ||
    e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight
  if (isLeavingWindow) dragCounter = 0
  scheduleClearDragState(120, true)
}

const onDrop = () => {
  dragCounter = 0
  // Keep the drop zones mounted briefly so Wails can resolve the drop target.
  scheduleClearDragState(150)
}

// During a real drag, pointer events don't fire; if they do, the drag was cancelled.
const onPointerMove = (e: PointerEvent) => {
  if (isDraggingFiles.value && e.buttons === 0 && !dragLeaveTimeout) scheduleClearDragState(120)
}
const onPointerDown = () => {
  if (isDraggingFiles.value) clearDragState()
}
const onDragKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && isDraggingFiles.value) clearDragState()
}
const onWindowBlur = () => {
  if (isDraggingFiles.value) clearDragState()
}

interface WailsInternalBridge {
  handleDragEnter?: () => void
  handleDragOver?: (x: number, y: number) => void
  handleDragLeave?: () => void
  handlePlatformFileDrop?: (filenames: string[], x: number, y: number) => void
}

// Handle album error event
const albumErrorHandler = (e: Event) => {
  const event = e as CustomEvent<{ AlbumName: string; Error: string }>
  const { AlbumName, Error } = event.detail
  // Check if it's a 404 error (album key not found)
  if (Error.includes('404')) {
    toast.error('Album not found', {
      description: `The album key "${AlbumName}" does not exist or is invalid.`,
    })
  } else {
    toast.error('Failed to create album', {
      description: `Album "${AlbumName}": ${Error}`,
    })
  }
}

const uploadErrorHandler = (e: Event) => {
  const event = e as CustomEvent<{ FileName: string; Message: string }>
  const { FileName, Message } = event.detail
  const errorMessage = Message.replace(/^Error:\s*/, '')
  toast.error(FileName ? `Upload failed: ${FileName}` : 'Upload failed', {
    description: errorMessage,
    duration: 10000,
    important: true,
  })
}

async function exportDebugLog() {
  if (isExportingLog.value) return
  isExportingLog.value = true
  const screen = currentScreen.value
  const report = {
    schemaVersion: 3, generatedAt: new Date().toISOString(), screen, app: 'gotohp', version: versionInfo.fixed.file_version,
    window: { width: window.innerWidth, height: window.innerHeight },
    selection: { mode: isRecentAlbumScreen.value ? 'recent-album' : uploadMode.value, pendingSources: pendingFiles.value.length, accountSelected: !!selectedOption.value },
    upload: { active: uploadState.isUploading, cancelRequested: uploadState.cancelRequested, total: uploadState.totalFiles, processed: uploadState.uploadedFiles, totalBytes: uploadState.totalBytes, transferredBytes: uploadState.uploadedBytes, speedBytesPerSecond: uploadState.uploadSpeed, startedAt: uploadState.startTime, finishedAt: uploadState.finishedAt, albumAssignmentActive: uploadState.isCreatingAlbum, autoAlbums: uploadState.albumAutoMode, destination: uploadState.albumAutoMode ? 'auto-albums' : uploadState.albumName ? 'album' : 'library', threads: Array.from(uploadState.threads.values()).map(thread => ({ worker: thread.WorkerID, status: thread.Status, fileName: safeName(thread.FileName), attempt: thread.Attempt })) },
    results: { uploaded: uploadState.results.success.length, failed: uploadState.results.fail.length, cancelled: uploadState.results.cancelled.length, noFinalResult: Math.max(0, uploadState.totalFiles - uploadState.uploadedFiles), cancelledFiles: uploadState.results.cancelled.map(safeName), skipped: uploadState.results.skipped.length, warnings: uploadState.results.warnings.length, failureDetails: uploadState.failures.map(failure => ({ ...failure })), skippedDetails: uploadState.results.skipped.map(item => ({ code: item.code, files: item.paths.map(safeName) })) },
    folders: uploadState.autoAlbumFolders.map(folder => ({ name: safeName(folder), ...folderCounts(folder, uploadState.workPaths, uploadState.processedPaths) })),
    albums: uploadState.albumsUpdated.map(album => ({ name: safeName(album.AlbumName), itemsAdded: album.ItemsAdded, complete: album.IsComplete })),
    albumErrors: uploadState.albumErrors.map(error => ({ name: safeName(error.AlbumName), category: errorCategory(error.Error) })),
    privacy: 'Account addresses, credentials, full paths and raw server errors are omitted. File and album names are included. Error categories are inferred from error text.',
  }
  try {
    const path = await Dialogs.SaveFile({
      Title: 'Export gotohp debug log',
      Filename: `gotohp-debug-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
      CanCreateDirectories: true,
      Filters: [{ DisplayName: 'JSON log', Pattern: '*.json' }],
    })
    if (!path) return
    await ConfigManager.ExportDebugLog(path, JSON.stringify(report, null, 2))
    toast.success('Debug log exported')
  } catch (error) {
    toast.error('Could not export debug log', { description: error instanceof Error ? error.message : String(error) })
  } finally {
    isExportingLog.value = false
  }
}

let unsubscribeFilesDropped: (() => void) | undefined
let restoreWailsDragBridge: (() => void) | undefined

onMounted(() => {
  document.addEventListener('dragenter', onDragEnter)
  document.addEventListener('dragleave', onDragLeave)
  document.addEventListener('dragover', onDragOver)
  document.addEventListener('drop', onDrop)
  document.addEventListener('dragend', clearDragState)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onDragKeyDown)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('albumError', albumErrorHandler)
  window.addEventListener('uploadError', uploadErrorHandler)

  // On Linux the native drag goes through Wails' own handlers and the DOM drag
  // events may never fire, so hook them to show the drop overlay.
  const wailsBridge = (window as unknown as { _wails?: WailsInternalBridge })._wails
  if (wailsBridge) {
    const origEnter = wailsBridge.handleDragEnter
    const origOver = wailsBridge.handleDragOver
    const origLeave = wailsBridge.handleDragLeave
    const origDrop = wailsBridge.handlePlatformFileDrop
    wailsBridge.handleDragEnter = () => {
      cancelDragLeaveTimeout()
      isDraggingFiles.value = true
      origEnter?.()
    }
    wailsBridge.handleDragOver = (x: number, y: number) => {
      cancelDragLeaveTimeout()
      const wasDragging = isDraggingFiles.value
      isDraggingFiles.value = true
      origOver?.(x, y)
      // The overlay mounts on the next tick; re-run so Wails can find the zone under the pointer.
      if (!wasDragging) void nextTick(() => origOver?.(x, y))
    }
    wailsBridge.handleDragLeave = () => {
      origLeave?.()
      scheduleClearDragState(150)
    }
    wailsBridge.handlePlatformFileDrop = (filenames: string[], x: number, y: number) => {
      cancelDragLeaveTimeout()
      try {
        origDrop?.(filenames, x, y)
      } finally {
        clearDragState()
      }
    }
    restoreWailsDragBridge = () => {
      wailsBridge.handleDragEnter = origEnter
      wailsBridge.handleDragOver = origOver
      wailsBridge.handleDragLeave = origLeave
      wailsBridge.handlePlatformFileDrop = origDrop
    }
  }

  // Listen for files-dropped event from backend
  unsubscribeFilesDropped = Events.On('files-dropped', async (event: { data: { files: string[]; dropZone: string } }) => {
    const files = (event.data?.files || []).map(normalizeDroppedPath).filter(Boolean)
    const dropZone = event.data?.dropZone
    if (controlsBusy.value || isAccountSetupOpen.value || uploadState.isUploading || uploadState.completionVisible || isAlbumHistoryOpen.value || isUploadRecordsOpen.value || recordReviewOpen.value) return
    if (isRecentAlbumScreen.value) {
      if (selectedRecentAlbum.value) {
        uploadManager.setNextAlbumDisplayName(selectedRecentAlbum.value.albumName)
        void selection.startRecentAlbum(files, selectedRecentAlbum.value.albumId)
      } else {
        pendingRecentSources.value = files
        recentAlbumEntryMode.value = 'drag-drop'
      }
      return
    }
    if (isSavedAlbumScreen.value) {
      // Dropped straight onto a card in the Saved list.
      if (dropZone?.startsWith('saved-album:')) {
        const targetId = dropZone.slice('saved-album:'.length)
        if (!savedAlbums.value.some(item => item.albumId === targetId)) {
          savedAlbums.value = await ConfigManager.GetSavedAlbums()
        }
        const target = savedAlbums.value.find(item => item.albumId === targetId)
        if (target) {
          selectedSavedAlbum.value = target
          uploadManager.setNextAlbumDisplayName(target.albumName)
          await selection.startRecentAlbum(files, target.albumId)
          if (uploadState.isUploading) closeSavedAlbums()
          return
        }
      }
      if (selectedSavedAlbum.value) {
        uploadManager.setNextAlbumDisplayName(selectedSavedAlbum.value.albumName)
        void selection.startRecentAlbum(files, selectedSavedAlbum.value.albumId)
      } else {
        pendingSavedSources.value = files
        savedAlbumEntryMode.value = 'drag-drop'
      }
      return
    }
    if (dropZone?.startsWith('album:')) {
      const albumId = dropZone.slice('album:'.length)
      const album = [...dropRecentAlbums.value, ...dropSavedAlbums.value].find(item => item.albumId === albumId)
      if (album) void startDroppedAlbum(files, album)
      return
    }
    if (dropZone === 'recent-album') {
      void openRecentAlbums('drag-drop', files)
      return
    }
    if (dropZone === 'saved-album') {
      void openSavedAlbums('drag-drop', files)
      return
    }
    void selection.drop(files, dropZone)
  })
})

onUnmounted(() => {
  if (albumNameLookupTimer) clearTimeout(albumNameLookupTimer)
  albumNameLookupGeneration++
  unsubscribeFilesDropped?.()
  document.removeEventListener('dragenter', onDragEnter)
  document.removeEventListener('dragleave', onDragLeave)
  document.removeEventListener('dragover', onDragOver)
  document.removeEventListener('drop', onDrop)
  document.removeEventListener('dragend', clearDragState)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerdown', onPointerDown)
  window.removeEventListener('keydown', onDragKeyDown)
  window.removeEventListener('blur', onWindowBlur)
  restoreWailsDragBridge?.()
  window.removeEventListener('albumError', albumErrorHandler)
  window.removeEventListener('uploadError', uploadErrorHandler)
  if (dragLeaveTimeout) {
    clearTimeout(dragLeaveTimeout)
  }
})
</script>

<template>
  <main
    class="w-screen h-screen flex flex-col items-center"
    :style="[{ '--wails-draggable': 'drag' }, appBackgroundStyle]"
  >
    <!-- Drop zones shown when dragging files -->
    <div
      v-if="!uploadState.isUploading && !uploadState.completionVisible && isDraggingFiles && options.length > 0 && !showAlbumInput && !controlsBusy && !isAccountSetupOpen && !isAlbumHistoryOpen && !isUploadRecordsOpen && !isRecentAlbumScreen && !isSavedAlbumScreen"
      class="flex h-screen w-screen flex-col justify-center gap-6 overflow-y-auto p-6 select-none"
      style="--wails-draggable: none"
    >
      <section class="flex flex-col gap-2">
        <h3 class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Upload as</h3>
        <div class="grid h-40 grid-cols-3 gap-3">
          <div
            v-for="option in uploadModes"
            :key="option.value"
            data-file-drop-target
            :data-drop-zone="option.value"
            class="drop-zone flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-3 text-center transition-all duration-200"
            :class="uploadMode === option.value ? 'border-primary bg-primary/10' : 'border-muted-foreground/50'"
          >
            <component :is="modeIcons[option.value]" class="mb-1 size-6 text-muted-foreground" aria-hidden="true" />
            <h2 class="text-lg font-semibold">{{ option.title }}</h2>
            <p class="text-sm text-muted-foreground">{{ option.description }}</p>
          </div>
        </div>
      </section>

      <div class="grid grid-cols-2 gap-4">
        <section
          v-for="group in dropAlbumGroups"
          :key="group.key"
          class="flex flex-col gap-2"
        >
          <h3 class="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <component :is="group.icon" class="size-3.5" aria-hidden="true" />
            {{ group.title }}
          </h3>
          <div
            v-if="group.albums.length"
            class="grid auto-rows-[7rem] grid-cols-2 gap-3"
          >
            <div
              v-for="album in group.albums"
              :key="album.albumId"
              data-file-drop-target
              :data-drop-zone="`album:${album.albumId}`"
              class="drop-zone flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-muted-foreground/50 p-3 text-center transition-all duration-200"
            >
              <component :is="group.icon" class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <p class="line-clamp-2 max-w-full text-base font-semibold break-words">{{ album.albumName }}</p>
            </div>
            <div
              v-if="group.hasMore"
              data-file-drop-target
              :data-drop-zone="group.moreZone"
              class="drop-zone flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-muted-foreground/30 p-3 text-center transition-all duration-200"
            >
              <p class="text-sm font-medium">More {{ group.key }} albums</p>
              <p class="text-xs text-muted-foreground">Drop, then pick one</p>
            </div>
          </div>
          <div
            v-else
            class="flex h-[15.5rem] items-center justify-center rounded-xl border border-dashed border-muted-foreground/30 p-4 text-center text-sm text-muted-foreground"
          >
            {{ group.emptyText }}
          </div>
        </section>
      </div>

      <p class="text-center text-sm text-muted-foreground">
        {{ dragItemCount ? `${dragItemCount} ${dragItemCount === 1 ? 'item' : 'items'}` : 'Files' }} · release over a destination to start
      </p>
    </div>

    <!-- Normal UI (not dragging) -->
    <div
      v-else-if="!uploadState.isUploading && !uploadState.completionVisible"
      class="w-screen h-screen flex flex-col items-center gap-3 overflow-y-auto px-6 pb-20 md:max-w-3xl md:px-10"
      :class="options.length === 0 ? 'pt-30' : 'pt-6'"
      data-file-drop-target
    >
      <template v-if="options.length === 0">
        <div class="flex max-w-xs flex-col items-center gap-4 text-center">
          <div class="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <UserPlus class="size-5" />
          </div>
          <div class="flex flex-col gap-1">
            <h1 class="text-xl font-semibold select-none">
              Connect Google Photos
            </h1>
            <p class="text-sm text-muted-foreground select-none">
              Add an account before uploading photos and videos.
            </p>
          </div>
          <Button
            class="cursor-pointer select-none"
            @click="openAccountSetup"
          >
            Add Google account
          </Button>
        </div>
      </template>

      <template v-else>
        <!-- Show album input screen when files dropped on album zone -->
        <template v-if="recordReviewOpen">
          <section class="flex w-full max-w-md flex-col gap-4 pt-12" style="--wails-draggable: none">
            <h1 class="text-xl font-semibold">
              {{ recordReviewLoading ? 'Checking your upload history…' : recordReviewError ? 'Could not check upload history' : `${recordReview.matched} of ${recordReview.total} already uploaded from this PC` }}
            </h1>
            <p v-if="recordReviewLoading" role="status" class="text-sm text-muted-foreground">Looking for files this PC uploaded before.</p>
            <p v-else-if="recordReviewError" role="alert" class="text-sm">{{ recordReviewError }}</p>
            <template v-else>
              <div
                class="flex h-2 overflow-hidden rounded-full bg-primary"
                role="img"
                :aria-label="`${recordReview.matched} already uploaded, ${recordReview.total - recordReview.matched} to upload`"
              >
                <span class="h-full bg-muted-foreground/60" :style="{ width: `${recordReview.total ? recordReview.matched / recordReview.total * 100 : 0}%` }" />
              </div>
              <p class="text-sm">
                <span class="text-muted-foreground">{{ recordReview.matched }} {{ recordReview.usesAlbums ? 'reused for the album' : 'skipped' }}</span>
                · {{ recordReview.total - recordReview.matched }} to upload
              </p>
              <p class="text-xs text-muted-foreground">
                {{ recordReview.usesAlbums ? 'Already uploaded files are added to the album without uploading them again.' : 'Skipped files are not uploaded again and no album changes.' }}
              </p>
            </template>
            <div class="mt-2 flex flex-wrap items-center justify-end gap-2">
              <button
                v-if="!recordReviewLoading"
                type="button"
                class="mr-auto text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                title="Google Photos still skips files it already has."
                @click="finishRecordReview(true)"
              >
                {{ recordReviewError ? 'Upload without checking' : `Upload all ${recordReview.total} anyway` }}
              </button>
              <Button variant="outline" @click="finishRecordReview(null)">Cancel</Button>
              <Button v-if="!recordReviewLoading && !recordReviewError" @click="finishRecordReview(false)">
                {{ recordReview.usesAlbums ? 'Continue' : recordReview.total === recordReview.matched ? 'Finish without uploading' : `Upload ${recordReview.total - recordReview.matched}` }}
              </Button>
            </div>
          </section>
        </template>
        <template v-else-if="isUploadRecordsOpen">
          <UploadRecords :account="selectedOption" @back="isUploadRecordsOpen = false" />
        </template>
        <template v-else-if="showAlbumInput">
          <div
            class="flex w-full max-w-md flex-col gap-4 pt-12"
            style="--wails-draggable: none"
          >
            <div class="text-center">
              <h1 class="text-xl font-semibold select-none">
                {{ uploadMode === 'auto-album' ? (sourceNames.length === 1 ? '1 album will be created' : `${sourceNames.length} albums will be created`) : albumIdentifier ? 'Upload to album by ID' : 'Name your new album' }}
              </h1>
              <p class="mt-1 text-sm text-muted-foreground select-none">
                {{ pendingFiles.length }} {{ pendingFiles.length === 1 ? 'item' : 'items' }} ready
              </p>
            </div>

            <div v-if="uploadMode === 'auto-album'" class="flex flex-col gap-2">
              <ul
                v-if="sourceNames.length"
                class="max-h-64 divide-y overflow-y-auto rounded-lg border px-3"
                aria-label="Albums to create"
              >
                <li
                  v-for="folder in sourceNames"
                  :key="folder.path"
                  class="flex items-center gap-2 py-2 text-sm"
                  :title="folder.path"
                >
                  <FolderOpen class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate">{{ folder.name }}</span>
                  <span class="shrink-0 text-xs text-muted-foreground">new album</span>
                </li>
              </ul>
              <p class="text-xs text-muted-foreground">
                {{ sourceNames.length ? 'Folders without photos or videos are skipped.' : 'No folders with photos or videos found with the current settings.' }}
              </p>
            </div>
            <div v-else class="flex flex-col gap-2">
              <Label
                for="album-input"
                class="text-muted-foreground text-sm"
              >{{ albumIdentifier ? 'Album ID' : 'Album name' }}</Label>
              <Input
                id="album-input"
                v-model="albumNameOrKey"
                :placeholder="albumIdentifier ? 'AF1Qip…' : 'Summer trip 2026'"
                :disabled="selectionBusy"
                autocomplete="off"
                autofocus
                @keydown.enter.prevent="selection.confirmAlbum"
              />
              <div
                v-if="duplicateAlbum"
                role="status"
                class="flex flex-col items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300"
              >
                <p>You already have an album named “{{ duplicateAlbum.albumName }}”. This would create a second one.</p>
                <Button
                  size="sm"
                  variant="outline"
                  :disabled="selectionBusy"
                  @click="addToExistingAlbum(duplicateAlbum)"
                >
                  Add to the existing album
                </Button>
              </div>
              <template v-if="albumIdentifier">
                <Label for="album-display-name" class="text-muted-foreground text-sm">Display name</Label>
                <Input
                  id="album-display-name"
                  v-model="albumDisplayName"
                  placeholder="e.g. Family photos"
                  :disabled="selectionBusy"
                  autocomplete="off"
                  @update:model-value="albumDisplayNameEdited = true"
                  @keydown.enter.prevent="selection.confirmAlbum"
                />
                <p class="text-xs text-muted-foreground">Only labels the album in this app. Google Photos keeps its own title.</p>
                <Button
                  variant="outline"
                  class="self-start"
                  :disabled="selectionBusy || isSavingAlbum || !albumDisplayName.trim()"
                  @click="saveAlbumIdentifier"
                >
                  {{ isSavingAlbum ? 'Saving…' : 'Save to Saved Albums' }}
                </Button>
              </template>
              <div
                v-if="!albumIdentifier && existingAlbumChoices.length"
                class="mt-2 flex flex-col gap-2"
              >
                <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Or add to an existing album</p>
                <div class="flex flex-wrap gap-2">
                  <Button
                    v-for="album in existingAlbumChoices"
                    :key="`${album.kind}:${album.albumId}`"
                    size="sm"
                    variant="outline"
                    class="max-w-full"
                    :disabled="selectionBusy"
                    @click="addToExistingAlbum(album)"
                  >
                    <History v-if="album.kind === 'recent'" class="size-3.5" aria-hidden="true" />
                    <Star v-else class="size-3.5" aria-hidden="true" />
                    <span class="truncate">{{ album.albumName }}</span>
                  </Button>
                </div>
              </div>
            </div>

            <div class="mt-2 flex justify-end gap-2">
              <Button
                variant="outline"
                class="cursor-pointer select-none"
                :disabled="selectionBusy"
                @click="selection.cancelAlbum"
              >
                Cancel
              </Button>
              <Button
                class="cursor-pointer select-none"
                :disabled="(uploadMode === 'album' && (!albumNameOrKey.trim() || (albumIdentifier && !albumDisplayName.trim()))) || (uploadMode === 'auto-album' && !sourceNames.length) || selectionBusy"
                @click="selection.confirmAlbum"
              >
                {{ selectionBusy ? 'Starting…' : uploadMode === 'auto-album' ? (sourceNames.length === 1 ? 'Upload to 1 album' : `Upload to ${sourceNames.length} albums`) : albumIdentifier ? 'Upload' : 'Create and upload' }}
              </Button>
            </div>
          </div>
        </template>

        <template v-else-if="isAlbumHistoryOpen">
          <div class="flex w-full max-w-2xl flex-col">
            <AlbumTabs v-model:query="albumQuery" active="history" :account="selectedOption" @back="closeAlbumScreens" @switch="switchAlbumTab" />
            <AlbumHistory :account="selectedOption" :query="albumQuery" />
          </div>
        </template>

        <template v-else-if="isSavedAlbumScreen">
          <div class="flex w-full max-w-2xl flex-col">
          <AlbumTabs
            v-model:query="albumQuery"
            active="saved"
            :account="selectedOption"
            :disabled="selectionBusy"
            :show-history="!albumDragDrop"
            @back="closeAlbumScreens"
            @switch="switchAlbumTab"
          />
          <p v-if="albumDragDrop" class="mt-3 rounded-md bg-primary/10 px-3 py-2 text-sm">{{ pendingSavedSources.length }} file(s) or folder(s) ready. Choose an album to start.</p>
          <SavedAlbums
            :query="albumQuery"
            :account="selectedOption"
            :selected-album-id="selectedSavedAlbum?.albumId || ''"
            :drag-drop="savedAlbumEntryMode === 'drag-drop'"
            :busy="controlsBusy"
            @back="closeSavedAlbums"
            @select="selectSavedAlbum"
            @choose="chooseForSavedAlbum"
          />
          </div>
        </template>

        <template v-else-if="isRecentAlbumScreen">
          <div class="flex w-full max-w-2xl flex-col gap-4 pb-16" style="--wails-draggable: none">
            <AlbumTabs
              v-model:query="albumQuery"
              active="recent"
              :account="selectedOption"
              :disabled="selectionBusy"
              :show-history="!albumDragDrop"
              @back="closeAlbumScreens"
              @switch="switchAlbumTab"
            />
            <p
              class="text-sm"
              :class="recentAlbumEntryMode === 'drag-drop' ? 'rounded-md bg-primary/10 px-3 py-2' : 'text-muted-foreground'"
            >
              {{ recentAlbumEntryMode === 'drag-drop' ? `${pendingRecentSources.length} file(s) or folder(s) ready. Choose an album to start.` : 'Choose an album, then choose files or a folder.' }}
            </p>

            <div v-if="!recentAlbums.length" class="w-full rounded-lg border p-5 text-center">
              <p class="font-medium">No recent albums yet</p>
              <p class="mt-1 text-sm text-muted-foreground">Albums you successfully upload to will appear here for quick access.</p>
            </div>
            <p v-else-if="!visibleRecentAlbums.length" class="rounded-lg border p-4 text-sm text-muted-foreground">No recent albums match “{{ albumQuery }}”.</p>
            <div v-else class="w-full space-y-2">
              <div v-for="album in visibleRecentAlbums" :key="album.albumId" class="flex items-center gap-2 rounded-lg border p-2">
                <button
                  type="button"
                  class="flex min-w-0 flex-1 items-center justify-between gap-3 rounded px-1 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  :class="selectedRecentAlbum?.albumId === album.albumId ? 'text-primary' : ''"
                  :disabled="selectionBusy"
                  @click="selectRecentAlbum(album)"
                >
                  <span class="min-w-0 break-all text-sm font-medium">{{ recentAlbumLabel(album) }}</span>
                  <span class="shrink-0 text-xs text-muted-foreground">Use</span>
                </button>
                <Button
                  v-if="!savedAlbums.some(item => item.albumId === album.albumId)"
                  variant="outline"
                  size="sm"
                  :disabled="selectionBusy || isSavingAlbum"
                  @click="saveRecentAlbum(album)"
                >Save</Button>
                <span v-else class="px-2 text-xs text-muted-foreground">Saved</span>
              </div>
            </div>

            <div v-if="selectedRecentAlbum && recentAlbumEntryMode === 'normal'" class="grid w-full grid-cols-2 gap-2">
              <Button :disabled="selectionBusy" @click="chooseForRecentAlbum('files')"><Files class="size-4" />Choose files</Button>
              <Button variant="outline" :disabled="selectionBusy" @click="chooseForRecentAlbum('folder')"><FolderOpen class="size-4" />Choose folder</Button>
            </div>
          </div>
        </template>

        <!-- Normal UI when not dragging -->
        <template v-else>
          <header class="flex w-full max-w-3xl items-center justify-between gap-3 border-b pb-3">
            <div class="min-w-0" style="--wails-draggable: none">
              <GoogleAccountSelect
                v-model="selectedOption"
                compact
                :options="options"
                :avatars="accountAvatars"
                :removing-account="removingAccount"
                :disabled="controlsBusy"
                @item-removed="removeCredentials"
                @set-avatar="setAccountAvatar"
                @remove-avatar="clearAccountAvatar"
                @add="openAccountSetup"
              />
            </div>
            <nav
              aria-label="App sections"
              class="flex shrink-0 items-center gap-0.5"
              style="--wails-draggable: none"
            >
              <Button
                variant="ghost"
                size="icon"
                aria-label="Album history"
                title="Album history"
                :disabled="controlsBusy"
                @click="isAlbumHistoryOpen = true"
              >
                <History class="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Saved albums"
                title="Saved albums"
                :disabled="controlsBusy || !selectedOption"
                @click="openSavedAlbums()"
              >
                <Star class="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Upload records"
                title="Upload records"
                :disabled="controlsBusy || !selectedOption"
                @click="isUploadRecordsOpen = true"
              >
                <ListChecks class="size-4" />
              </Button>
              <Sheet v-model:open="isSettingsOpen">
                <SheetTrigger as-child>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Settings"
                    title="Settings"
                    :disabled="controlsBusy"
                  >
                    <Settings class="size-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="bottom" class="max-h-screen gap-0 overflow-y-auto pb-16">
                  <div class="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur">
                    <div class="min-w-0">
                      <SheetTitle class="text-base font-semibold">Settings</SheetTitle>
                      <SheetDescription class="text-xs text-muted-foreground">Changes save automatically.</SheetDescription>
                    </div>
                    <SheetClose as-child>
                      <Button variant="ghost" size="icon" aria-label="Close settings" title="Close (Esc)">
                        <X class="size-5" />
                      </Button>
                    </SheetClose>
                  </div>
                  <TooltipProvider disable-hoverable-content>
                    <SettingsPanel @background-changed="refreshAppBackground" />
                  </TooltipProvider>
                  <DebugLogButton :busy="isExportingLog" @export="exportDebugLog" />
                </SheetContent>
              </Sheet>
            </nav>
          </header>

          <h1 class="mt-3 text-xl font-semibold select-none">
            Upload photos and videos
          </h1>
          <div
            v-if="tokenBindingEmail"
            class="w-full max-w-xs border rounded-lg p-3 flex flex-col gap-3"
            style="--wails-draggable: none"
          >
            <p class="text-sm text-muted-foreground">
              This credential needs a token binding key from the rooted Android device it was captured from.
            </p>
            <Button
              class="cursor-pointer select-none"
              :disabled="controlsBusy"
              @click="addTokenBindingAliasFromADB"
            >
              {{ isExtractingTokenBinding ? 'Reading ADB...' : 'Read from ADB' }}
            </Button>
          </div>

          <fieldset
            class="w-full max-w-md"
            :disabled="controlsBusy"
            style="--wails-draggable: none"
          >
            <legend class="sr-only">Upload destination</legend>
            <div class="grid grid-cols-3 gap-1 rounded-lg border p-1">
              <label
                v-for="option in uploadModes"
                :key="option.value"
                class="flex cursor-pointer flex-col items-center rounded-md px-2 py-1.5 text-center transition-colors focus-within:ring-2 focus-within:ring-ring"
                :class="uploadMode === option.value ? 'bg-primary/15 text-foreground ring-1 ring-primary/60' : 'text-muted-foreground hover:bg-muted/50'"
              >
                <input
                  v-model="uploadMode"
                  type="radio"
                  name="upload-mode"
                  :value="option.value"
                  class="sr-only"
                >
                <span class="text-sm font-medium">{{ option.title }}</span>
                <span class="text-[11px] leading-tight">{{ option.description }}</span>
              </label>
            </div>
          </fieldset>

          <div
            class="flex w-full max-w-md flex-col items-center gap-3 rounded-xl border-2 border-dashed border-muted-foreground/40 px-4 py-7 text-center"
            style="--wails-draggable: none"
          >
            <CloudUpload class="size-7 text-muted-foreground" aria-hidden="true" />
            <p class="text-sm text-muted-foreground select-none">Drop photos or folders here, or</p>
            <div class="grid w-full max-w-xs grid-cols-2 gap-2">
              <Button
                :disabled="controlsBusy || !selectedOption"
                @click="selection.choose('files')"
              >
                <Files class="size-4" />
                Choose files
              </Button>
              <Button
                variant="outline"
                :disabled="controlsBusy || !selectedOption"
                @click="selection.choose('folder')"
              >
                <FolderOpen class="size-4" />
                {{ uploadMode === 'auto-album' ? 'Choose folders' : 'Choose folder' }}
              </Button>
            </div>
            <p
              class="text-xs text-muted-foreground"
              role="status"
            >
              {{ selection.starting.value ? 'Starting upload…' : selectionBusy ? 'Preparing selection…' : uploadMode === 'album' ? 'You name the album after choosing.' : uploadMode === 'auto-album' ? 'Each folder becomes an album. You review before upload.' : 'Uploads start right away, with no album.' }}
            </p>
          </div>
          <p class="text-xs text-muted-foreground select-none">
            Subfolders are included when Settings → Include subfolders is on.
          </p>

          <section
            v-if="selectedOption"
            class="w-full max-w-md"
            aria-labelledby="existing-albums-heading"
            style="--wails-draggable: none"
          >
            <div class="mb-2 flex items-center justify-between gap-2">
              <h2
                id="existing-albums-heading"
                class="text-xs font-medium uppercase tracking-wide text-muted-foreground"
              >
                Upload to an existing album
              </h2>
              <div class="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  class="text-primary hover:underline disabled:opacity-50"
                  :disabled="controlsBusy"
                  @click="openRecentAlbums('normal')"
                >
                  All recent
                </button>
                <button
                  type="button"
                  class="text-primary hover:underline disabled:opacity-50"
                  :disabled="controlsBusy"
                  @click="openSavedAlbums()"
                >
                  All saved
                </button>
              </div>
            </div>
            <ul
              v-if="homeShortcutAlbums.length"
              class="divide-y rounded-lg border"
            >
              <li
                v-for="album in homeShortcutAlbums"
                :key="shortcutKey(album)"
                class="flex flex-col gap-2 px-3 py-2"
              >
                <div class="flex items-center gap-2">
                  <History
                    v-if="album.kind === 'recent'"
                    class="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Star
                    v-else
                    class="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span class="shrink-0 text-xs text-muted-foreground">{{ album.kind === 'recent' ? 'Recent' : 'Saved' }}</span>
                  <span
                    class="min-w-0 flex-1 truncate text-sm"
                    :title="album.albumName"
                  >{{ album.albumName }}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    :aria-expanded="openShortcutKey === shortcutKey(album)"
                    :aria-label="`Upload to ${album.albumName}`"
                    :disabled="controlsBusy"
                    @click="toggleShortcut(album)"
                  >
                    {{ openShortcutKey === shortcutKey(album) ? 'Close' : 'Use' }}
                  </Button>
                </div>
                <div
                  v-if="openShortcutKey === shortcutKey(album)"
                  class="grid grid-cols-2 gap-2 pb-1"
                >
                  <Button
                    size="sm"
                    :disabled="controlsBusy"
                    @click="chooseForShortcut('files', album)"
                  >
                    <Files class="size-4" />
                    Choose files
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    :disabled="controlsBusy"
                    @click="chooseForShortcut('folder', album)"
                  >
                    <FolderOpen class="size-4" />
                    Choose folder
                  </Button>
                </div>
              </li>
            </ul>
            <p
              v-else
              class="rounded-lg border px-3 py-3 text-xs text-muted-foreground"
            >
              Albums you upload to, or save, show up here for one-click uploads.
            </p>
          </section>

        </template>
      </template>
    </div>
    <div
      v-if="uploadState.completionVisible"
      class="w-full h-full"
    >
      <UploadComplete :account="selectedOption" />
    </div>
    <div
      v-else-if="uploadState.isUploading"
      class="w-full h-full"
    >
      <Upload :account="selectedOption" />
    </div>
    <GoogleAuthSetup
      v-model:open="isAccountSetupOpen"
      @account-added="refreshCredentials"
    >
      <DebugLogButton :busy="isExportingLog" @export="exportDebugLog" />
    </GoogleAuthSetup>
    <DebugLogButton v-if="!isSettingsOpen && !isAccountSetupOpen" :busy="isExportingLog" @export="exportDebugLog" />
    <Toaster
      position="bottom-center"
      :offset="64"
      :mobile-offset="64"
      rich-colors
      expand
      :visible-toasts="4"
    />
  </main>
</template>
