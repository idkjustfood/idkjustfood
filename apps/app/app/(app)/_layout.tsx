import { router, Stack } from "expo-router"
import { useShareIntentContext } from "expo-share-intent"
import { useEffect } from "react"

import { CalendarProvider } from "@/lib/calendar"
import { ChoreProvider } from "@/lib/chores"
import { ContactProvider } from "@/lib/contacts"
import { isCloud } from "@/lib/edition"
import { MotivationProvider } from "@/lib/gamification"
import { InventoryProvider } from "@/lib/inventory"
import { MoneyProvider } from "@/lib/money"
import { NoteProvider } from "@/lib/notes"
import { PantryStockProvider } from "@/lib/pantry-stock"
import { takePendingInvite } from "@/lib/pending-invite"
import { linkFromShare, methodForLink, textFromShare } from "@/lib/shared-link"
import { ShoppingProvider } from "@/lib/shopping"
import { TodoProvider } from "@/lib/todos"
import { WishPersonProvider, WishProvider } from "@/lib/wishlists"

/**
 * A reel (or any link) shared into the app opens the add screen with the link filled in, and shared words
 * open "paste text". Anything else opens the list of ways to add a recipe. This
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
    const text = textFromShare(shareIntent)
    if (link) {
      router.push({
        pathname: "/add/[method]",
        params: { method: methodForLink(link), link },
      })
    } else if (text) {
      // Words without a link may be a recipe: open "paste text" with them filled in.
      router.push({ pathname: "/add/[method]", params: { method: "text", text } })
    } else {
      // A photo or something empty was shared: start where a person adds a recipe.
      router.push("/add")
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
    <MotivationProvider>
    <ShoppingProvider>
      <ChoreProvider>
      <CalendarProvider>
      <TodoProvider>
      <InventoryProvider>
      <PantryStockProvider>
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
      </PantryStockProvider>
      </InventoryProvider>
      </TodoProvider>
      </CalendarProvider>
      </ChoreProvider>
    </ShoppingProvider>
    </MotivationProvider>
  )
}
