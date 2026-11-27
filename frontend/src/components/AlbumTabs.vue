<script setup lang="ts">
import { ArrowLeft, Search } from '@lucide/vue'
import Button from './ui/button/Button.vue'
import { Input } from './ui/input'

export type AlbumTab = 'recent' | 'saved' | 'history'

const props = withDefaults(defineProps<{
  active: AlbumTab
  account: string
  disabled?: boolean
  // History has nothing to drop onto, so it is hidden while files are waiting.
  showHistory?: boolean
}>(), { disabled: false, showHistory: true })

const emit = defineEmits<{
  back: []
  switch: [tab: AlbumTab]
}>()

const query = defineModel<string>('query', { default: '' })

const tabs: { value: AlbumTab; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'saved', label: 'Saved' },
  { value: 'history', label: 'History' },
]

function select(tab: AlbumTab) {
  if (tab !== props.active) emit('switch', tab)
}

// Arrow keys move between tabs, as in a standard tablist.
function onKeydown(event: KeyboardEvent) {
  const visible = tabs.filter(tab => props.showHistory || tab.value !== 'history')
  const index = visible.findIndex(tab => tab.value === props.active)
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!step || index < 0) return
  event.preventDefault()
  const next = visible[(index + step + visible.length) % visible.length]
  select(next.value)
  requestAnimationFrame(() => document.getElementById(`album-tab-${next.value}`)?.focus())
}
</script>

<template>
  <div class="w-full space-y-3 pt-6" style="--wails-draggable: none">
    <div class="flex items-center justify-between gap-3">
      <Button variant="ghost" size="sm" class="-ml-2" :disabled="disabled" @click="emit('back')">
        <ArrowLeft class="size-4" />Home
      </Button>
      <p class="min-w-0 truncate text-xs text-muted-foreground">{{ account }}</p>
    </div>
    <h1 class="text-xl font-semibold">Albums</h1>
    <div class="flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label="Album lists" class="inline-flex rounded-lg border p-0.5" @keydown="onKeydown">
        <template v-for="tab in tabs" :key="tab.value">
          <button
            v-if="showHistory || tab.value !== 'history'"
            :id="`album-tab-${tab.value}`"
            type="button"
            role="tab"
            :aria-selected="active === tab.value"
            :tabindex="active === tab.value ? 0 : -1"
            :disabled="disabled"
            class="rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            :class="active === tab.value ? 'bg-primary/15 font-medium text-primary' : 'text-muted-foreground hover:text-foreground'"
            @click="select(tab.value)"
          >
            {{ tab.label }}
          </button>
        </template>
      </div>
      <div class="relative min-w-40 flex-1">
        <Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input v-model="query" type="search" placeholder="Search albums" aria-label="Search albums" class="h-9 pl-8" />
      </div>
    </div>
  </div>
</template>
