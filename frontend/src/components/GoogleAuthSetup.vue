<script setup lang="ts">
import { ref, watch } from 'vue'
import { Browser } from '@wailsio/runtime'
import { toast } from 'vue-sonner'
import { ChevronRight, ExternalLink, X } from '@lucide/vue'
import { ConfigManager } from '../../bindings/app/backend'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet'

const embeddedSetupURL = 'https://accounts.google.com/EmbeddedSetup'

const emit = defineEmits<{
  (event: 'account-added'): void
}>()

const isOpen = defineModel<boolean>('open', { default: false })
const oauthToken = ref('')
const rawCredential = ref('')
const isConnecting = ref(false)
const isAddingRawCredential = ref(false)
const showAdvanced = ref(false)

watch(isOpen, (open) => {
  if (!open) {
    oauthToken.value = ''
    rawCredential.value = ''
    showAdvanced.value = false
  }
})

async function openEmbeddedSetup() {
  try {
    await Browser.OpenURL(embeddedSetupURL)
  } catch (error) {
    toast.error('Could not open the system browser', {
      description: error instanceof Error ? error.message : String(error),
    })
  }
}

async function connectAccount() {
  const normalizedToken = oauthToken.value.trim()
  if (!normalizedToken) return

  isConnecting.value = true
  try {
    const connectedEmail = await ConfigManager.AddGoogleAccount(normalizedToken)
    oauthToken.value = ''
    isOpen.value = false
    emit('account-added')
    toast.success('Google account connected.', {
      description: connectedEmail,
    })
  } catch (error) {
    toast.error('Could not connect Google account', {
      description: error instanceof Error ? error.message : String(error),
    })
  } finally {
    oauthToken.value = ''
    isConnecting.value = false
  }
}

async function addRawCredential() {
  const credential = rawCredential.value.trim()
  if (!credential) return

  isAddingRawCredential.value = true
  try {
    await ConfigManager.AddCredentials(credential)
    rawCredential.value = ''
    isOpen.value = false
    emit('account-added')
    toast.success('Credentials added.')
  } catch (error) {
    toast.error('Could not add credentials', {
      description: error instanceof Error ? error.message : String(error),
    })
  } finally {
    isAddingRawCredential.value = false
  }
}
</script>

<template>
  <Sheet v-model:open="isOpen">
    <SheetContent
      side="bottom"
      class="max-h-[92vh] gap-0 overflow-y-auto"
      style="--wails-draggable: none"
    >
      <div class="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <div class="min-w-0">
          <SheetTitle class="text-base font-semibold">Connect Google Photos</SheetTitle>
          <SheetDescription class="text-xs text-muted-foreground">Two steps: sign in, then paste a token.</SheetDescription>
        </div>
        <SheetClose as-child>
          <Button variant="ghost" size="icon" aria-label="Close" title="Close (Esc)">
            <X class="size-5" />
          </Button>
        </SheetClose>
      </div>

      <div class="mx-auto flex w-full max-w-md flex-col gap-3 px-5 pt-4 pb-6">
        <!-- Step 1: open sign-in -->
        <section class="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="auth-step-1">
          <h3 id="auth-step-1" class="flex items-center gap-2 text-sm font-semibold select-none">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs text-primary">1</span>
            Sign in to Google
          </h3>
          <Button
            type="button"
            variant="outline"
            class="cursor-pointer select-none"
            :disabled="isConnecting"
            @click="openEmbeddedSetup"
          >
            <ExternalLink class="size-4" />
            Open sign-in page
          </Button>
          <ol class="list-decimal space-y-1.5 pl-5 text-xs leading-snug text-muted-foreground">
            <li>
              Sign in, then click <span class="text-foreground">I agree</span>. The page may hang on a spinner. That's fine.
            </li>
            <li>Open DevTools (F12), then Application or Storage → Cookies → accounts.google.com.</li>
            <li>Copy the value of the <code class="rounded bg-muted px-1 text-foreground">oauth_token</code> cookie.</li>
          </ol>
        </section>

        <!-- Step 2: paste token -->
        <section class="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="auth-step-2">
          <h3 id="auth-step-2" class="flex items-center gap-2 text-sm font-semibold select-none">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs text-primary">2</span>
            Paste the token
          </h3>
          <Label for="google-oauth-token" class="sr-only">oauth_token value</Label>
          <Input
            id="google-oauth-token"
            v-model="oauthToken"
            type="password"
            autocomplete="off"
            spellcheck="false"
            placeholder="Paste the oauth_token value"
            :disabled="isConnecting"
            @keydown.enter="connectAccount"
          />
          <Button
            type="button"
            class="cursor-pointer select-none"
            :disabled="!oauthToken.trim() || isConnecting"
            @click="connectAccount"
          >
            {{ isConnecting ? 'Connecting…' : 'Connect account' }}
          </Button>
        </section>

        <details class="group rounded-xl border p-4" :open="showAdvanced" @toggle="showAdvanced = ($event.target as HTMLDetailsElement).open">
          <summary class="flex cursor-pointer list-none items-center gap-2 text-xs text-muted-foreground select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight class="size-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />
            Paste a captured credential instead
          </summary>
          <div class="mt-3 flex flex-col gap-2">
            <Label for="google-raw-credential" class="sr-only">Captured credential</Label>
            <Input
              id="google-raw-credential"
              v-model="rawCredential"
              type="password"
              autocomplete="off"
              spellcheck="false"
              placeholder="androidId=...&Email=..."
              :disabled="isAddingRawCredential"
              @keydown.enter="addRawCredential"
            />
            <Button
              type="button"
              variant="outline"
              class="cursor-pointer select-none"
              :disabled="!rawCredential.trim() || isAddingRawCredential"
              @click="addRawCredential"
            >
              {{ isAddingRawCredential ? 'Adding…' : 'Add credential' }}
            </Button>
          </div>
        </details>
      </div>
      <div class="h-14 shrink-0" aria-hidden="true" />
      <slot />
    </SheetContent>
  </Sheet>
</template>
