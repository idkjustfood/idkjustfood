import { router, Stack } from "expo-router"
import { useShareIntentContext } from "expo-share-intent"
import { useEffect } from "react"

import { CalendarProvider } from "@/lib/calendar"
import { ChoreProvider } from "@/lib/chores"
import { ContactProvider } from "@/lib/contacts"
import { isCloud } from "@/lib/edition"
import { InventoryProvider } from "@/lib/inventory"
import { MoneyProvider } from "@/lib/money"
import { NoteProvider } from "@/lib/notes"
import { takePendingInvite } from "@/lib/pending-invite"
import { linkFromShare, methodForLink } from "@/lib/shared-link"
import { ShoppingProvider } from "@/lib/shopping"
import { TodoProvider } from "@/lib/todos"
import { WishPersonProvider, WishProvider } from "@/lib/wishlists"

/**
 * A reel (or any link) shared into the app opens the add screen with the link filled in. This
 * layout only exists for signed-in people, so something shared while signed out waits here
 * until they have signed in.
 */
function useSharedLink() {
  const { hasShareIntent, shareIntent, resetShareIntent } =
    useShareIntentContext()
  useEffect(() => {
    if (!hasShareIntent) return
    const link = linkFromShare(shareIntent)
    resetShareIntent()
    if (link) {
      router.push({
        pathname: "/add/[method]",
        params: { method: methodForLink(link), link },
      })
    }
  }, [hasShareIntent, shareIntent, resetShareIntent])
}

export default function AppLayout() {
  // Someone opened an invite link, then logged in: take them back to it.
  useEffect(() => {
    const invite = takePendingInvite()
    if (invite) router.push(`/invite/${invite}`)
  }, [])
  useSharedLink()

  return (
    <ShoppingProvider>
      <ChoreProvider>
      <CalendarProvider>
      <TodoProvider>
      <InventoryProvider>
      <ContactProvider>
      <MoneyProvider>
      <NoteProvider>
      <WishPersonProvider>
      <WishProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        {/* Cooking mode covers the whole screen, without tab bar or side bar. */}
        <Stack.Screen
          name="cook/[id]"
          options={{ presentation: "fullScreenModal" }}
        />
        {/* Billing only exists in the cloud build. Self-hosted installs never show it. */}
        <Stack.Protected guard={isCloud}>
          <Stack.Screen name="billing" />
        </Stack.Protected>
      </Stack>
      </WishProvider>
      </WishPersonProvider>
      </NoteProvider>
      </MoneyProvider>
      </ContactProvider>
      </InventoryProvider>
      </TodoProvider>
      </CalendarProvider>
      </ChoreProvider>
    </ShoppingProvider>
  )
}
