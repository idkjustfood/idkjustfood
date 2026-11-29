# Sharing a reel into the app

On a phone you can share an Instagram Reel (or a TikTok, a YouTube Short or a recipe website) straight
into idkjustfood: open the share sheet in the other app and choose idkjustfood. The app opens the
add screen with the link filled in, and one tap starts reading it. It is the same flow as pasting
the link.

```mermaid
flowchart LR
  Other[Instagram, TikTok, browser] -->|share| Native[expo-share-intent]
  Native --> Layout["(app)/_layout.tsx"]
  Layout -->|"link filled in"| Add["/add/video or /add/website"]
  Add --> API["POST /api/extractions/link"]
```

- **Needs our own app build.** `expo-share-intent` is native code, so it does not work in Expo Go or
  on the web (the app turns it off there). Build with `expo prebuild` and `expo run:ios` /
  `expo run:android`, or with EAS.
- **Setup** is the `expo-share-intent` plugin in `apps/app/app.json`: text and web links on iOS, and
  `text/*` on Android.
- **Signed out?** What was shared waits in memory until the person has signed in, then the add
  screen opens.
- **Which link is it?** `lib/shared-link.ts` takes the address the other app found, or the first
  address in the shared text, and decides between a video (`/add/video`) and a website
  (`/add/website`). Plain words with no link open "paste text" with the words filled in (a copied recipe, for
  example), and anything else (a photo) opens the list of ways to add a recipe.
- **Router.** `app/+native-intent.tsx` keeps the share deep link from being shown as an unknown
  screen.
