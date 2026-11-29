import "../global.css"
import "@/lib/i18n"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import Constants, { ExecutionEnvironment } from "expo-constants"
import { Stack, ThemeProvider } from "expo-router"
import { ShareIntentProvider } from "expo-share-intent"
import { StatusBar } from "expo-status-bar"
import { useMemo } from "react"
import { Platform } from "react-native"

import { AppStateProvider, useAppState } from "@/lib/app-state"
import { authClient } from "@/lib/auth-client"
import { useAppFonts } from "@/lib/fonts"
import {
  AppThemeProvider,
  navTheme,
  useAppearance,
  useTheme,
} from "@/lib/theme"

/**
 * Sharing a reel into the app needs native code, which the web build and Expo Go do not have.
 * Our own app builds do. `ShareIntentProvider` keeps what was shared until a signed-in person
 * can be taken to the add screen (see `(app)/_layout.tsx`).
 */
const shareIntentOptions = {
  disabled:
    Platform.OS === "web" ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient,
}

export default function RootLayout() {
  return (
    <ShareIntentProvider options={shareIntentOptions}>
      <AppStateProvider>
        <Root />
      </AppStateProvider>
    </ShareIntentProvider>
  )
}

function Root() {
  const { data: session, isPending } = authClient.useSession()
  const { demo, appearance, themeId } = useAppState()
  const fontsReady = useAppFonts()
  const scheme = useAppearance(appearance)
  const userId = session?.user.id

  // A fresh cache per account (and for the demo), so nobody ever sees data
  // loaded for the previous account.
  const queryClient = useMemo(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1 } } }),
    [userId, demo]
  )

  // Wait for the stored session before choosing a screen, so a signed-in
  // person does not see the login screen flash by.
  if (isPending || !fontsReady) return null

  // The demo shows the app with sample data, without an account or a running API.
  const signedIn = !!session || demo

  return (
    <QueryClientProvider client={queryClient}>
      <AppThemeProvider themeId={themeId} scheme={scheme}>
        <Navigation scheme={scheme} signedIn={signedIn} />
      </AppThemeProvider>
    </QueryClientProvider>
  )
}

function Navigation({
  scheme,
  signedIn,
}: {
  scheme: "light" | "dark"
  signedIn: boolean
}) {
  const theme = useTheme()
  return (
    <>
      <ThemeProvider value={navTheme(theme)}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={signedIn}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
          <Stack.Protected guard={!signedIn}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
          {/* Invite links open here whether or not someone is signed in. */}
          <Stack.Screen name="invite/[id]" />
        </Stack>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      </ThemeProvider>
    </>
  )
}
