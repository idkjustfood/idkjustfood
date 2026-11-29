# idkjustfood

## The idea

Recipes on social media are hard to follow. In a short video the recipe is spread over the
caption, what the person says, and text shown on screen, and none of it can be saved as a recipe.

idkjustfood turns a recipe video into a clean written recipe: title, servings, ingredients with
amounts, and steps. The user shares or pastes a link, and the recipe comes back.

idkjustfood is **open source**.

## Supported platforms

- **Instagram Reels:** first, and the only one in the prototype.
- **YouTube Shorts** and **TikTok:** later.

Each platform is its own source module (see "Modular by design"), so adding one doesn't change the
rest of the pipeline.

## What we are building

Two parts that share one backend:

- **API:** takes a video link, collects caption, audio and frames, uses AI to turn them into a
  structured recipe, and stores it.
- **App:** one Expo (React Native) codebase for iOS, Android and web. Paste a link, read and manage
  your saved recipes, and on mobile share a reel straight from Instagram into the app.

**Mobile first.** The app is designed for the phone: touch targets, one-handed use, offline in the
shop. The web version comes from the same code. Desktop is a bonus and for the initial setup
(for example trying things on a computer), so it must work, but it never decides a design.

## Business model

- **Self-host: free.** Anyone can run the whole stack on their own server, with the AI of their
  choice.
- **Cloud: about 12 € a month.** We host it, and AI costs are included in the plan.

So everything must run self-hosted with simple setup and configuration. Cloud-only features (accounts,
billing, usage limits) must not be required for a self-hosted install.

## Ways to add a recipe

All of them end in the same structured recipe:

- **Video link:** Instagram Reels first, YouTube Shorts and TikTok later.
- **Website link:** most recipe pages already contain structured recipe data, so this needs little
  or no AI.
- **Photo or screenshot:** a cookbook page or a screenshot of a recipe.
- **Plain text paste.**

## Features

**Recipes**
- Structured data, not text. An ingredient has a name, quantity, unit and note. The quantity stays
  empty when the source doesn't say. Servings, times and steps are structured too.
- Nutritional values per recipe, looked up in a food database (Open Food Facts, USDA as fallback)
  and always shown as an estimate.
- Scale servings (4 to 6 updates every amount).
- Unit conversion (metric or imperial, grams or cups), set per user.
- Cooking mode: one step at a time, big text, screen stays on, hands-free "next" by voice.
- Timers from steps: "bake 30 minutes" becomes a tap-to-start timer.
- Search and tags. Cuisine, diet and cooking time are tagged by the same AI call that parses the
  recipe.
- Export and import: JSON, Markdown and schema.org Recipe.

**Shopping**
- Add a recipe's ingredients to a shopping list. Same ingredients merge (200 g + 100 g flour).
- Shared lists. The mobile app has to work offline, because lists are used in shops.

**Households**
- Shared recipes and lists for a household, built on Better Auth organizations. A self-hosted
  install supports several users.

**Later**
- Meal planner, then a calorie and nutrient optimizer on top of it. The optimizer is normal code,
  not AI. Price optimization is not planned, because there is no good open price data.

## Tech stack (planned)

TypeScript everywhere, in one monorepo.

- **API:** Hono on Bun, Zod schemas, OpenAPI. The app uses a typed client generated from it.
- **Database:** PostgreSQL with Drizzle.
- **Background jobs:** pg-boss (the queue lives in Postgres, no Redis). They run inside the
  extractions service (`apps/extractions`), which has no separate worker.
- **Extractions service (`apps/extractions`):** a second Hono on Bun service next to the API. It owns
  the prompts, the AI providers, the input modules and the jobs, with `/recipe/*` and `/money/*`
  endpoints. Only the API calls it, with a shared secret. See `docs/extractions.md`.
- **App (`apps/app`):** Expo (React Native) for iOS, Android and web, with Expo Router and
  TanStack Query. Styling is NativeWind (Tailwind) with React Native Reusables (shadcn-style
  components), so all platforms share one set of components and design tokens. Sharing a reel into
  the app needs `expo-share-intent` and our own app builds, not Expo Go.
- **Auth:** Better Auth, including organizations for households.
- **AI:** Vercel AI SDK behind our own provider interface.
- **Payments:** Stripe, as a cloud-only module.
- **Marketing page:** Astro in `apps/marketing`, cloud only. The self-host setup (`api`, `extractions`,
  `app` as a static web build, `postgres` in Docker Compose) does not contain it, and neither billing nor pricing screens.
- **Shared schemas:** `packages/schemas` holds the Zod recipe, ingredient and list schemas.

## Where we are

- The API has auth, households, recipes (manual entry) and recipe extraction. The extraction work
  lives in its own service, `apps/extractions` (`/recipe/*` and `/money/*` endpoints, background
  jobs inside it, no separate worker): input modules (Instagram, TikTok, YouTube Shorts, websites,
  photos, text), swappable AI providers (OpenRouter built in) and the prompts. The API only checks
  who is asking and calls it. See `README.md`, `docs/extractions.md`, `docs/adding-an-input.md`
  and `docs/ai-providers.md`.
- Shopping lists (personal and household) work end to end, including merging ingredients and
  offline use on the phone. See `docs/shopping-lists.md`.
- The meal planner works end to end: personal and household plans, three meals a day for any
  number of weeks, manual planning, an automatic planner in plain code (goals, wizard) and adding a
  plan's ingredients to a shopping list. See `docs/meal-planner.md`. The calorie and nutrient
  optimizer on top of it is not built yet.
- "What's for dinner" works end to end (Food): swipe saved recipes alone or with a household, a recipe
  everybody likes becomes a match, and a match goes to tonight or an empty planner slot. Plain
  code, no AI. See `docs/dinner-swipe.md`.
- The calendar works end to end: entries with a title and a colour, a month view, personal or for a
  household, offline on the phone. Today shows the entries of today and tomorrow. See
  `docs/calendar.md`.
- To-do tasks work end to end (Life → Tasks): personal or shared with a household, optional due
  day and assignee, offline on the phone, due ones show on Today. See `docs/tasks.md`.
- Motivation (optional gamification) works end to end: points per task and chore, a daily streak,
  levels, badges and shared household challenges. It is off by default, per person and per household.
  See `docs/gamification.md`.
- Household chores work end to end: tasks that come back after a number of days, personal or
  shared with a household, offline on the phone. See `docs/household-tasks.md`.
- Money works end to end: Expenses (with who owes whom in a household), Budget, Bills (due ones show
  on Today), Savings and Receipts (a photo read by the AI, checked by the person), personal or for a
  household, offline on the phone except adding a receipt. Amounts are whole cents. See
  `docs/money.md`.
- Every Home module works. Home maintenance, Plants and Pets work like chores (tasks that come
  back after a number of days, one shared engine with a `kind`), and the due ones show on Today.
  Home inventory and Contacts are lists, personal or for a household, offline on the phone. See
  `docs/household-tasks.md`, `docs/home-inventory.md` and `docs/contacts.md`.
- Pantry stock works end to end (Food): food at home with optional amount and expiry date,
  personal or for a household, offline on the phone. Ticking off a shopping list item adds it (can
  be switched off). Separate from the pantry staples. See `docs/pantry.md`.
- Documents (warranties, contracts, scans) can be uploaded, personal or shared with a household.
  Files are stored on the server's own disk, never in a cloud. See `docs/files.md`.
- Notes and Wishlists work end to end (Life): plain notes, and wishes per person or at the
  root, personal or for a household, offline on the phone. See `docs/notes.md` and
  `docs/wishlists.md`.
- The app has a theme system (cozy hand-drawn look by default, chosen in settings). See
  `docs/themes.md`. Screens use design tokens only, never hardcoded colours.
- The app is built from a module registry with five areas (Today, Plan, Food, Money, More), a
  "+" quick add and a Modules switch in settings. Planned modules without a feature yet show
  a placeholder. See `docs/adding-a-module.md`.
- The app has all its screens. Adding a recipe from a link, photo or text works through the API's
  extraction endpoints, and on mobile a reel shared from Instagram opens the same flow
  (`expo-share-intent`, in our own builds, not Expo Go).

## Modular by design

The pipeline is built from parts that can be swapped:

- **Sources:** one module per platform (Instagram, YouTube Shorts, TikTok, ...). A source turns a
  link into a caption and a video. Adding a platform means adding a source, nothing else.
- **AI providers:** use whatever AI you want:
  - self-hosted models (for example Ollama or llama.cpp)
  - hosted providers (OpenRouter, OpenAI, Anthropic, Google, ...)
  Transcription and recipe parsing can use different providers. The rest of the code talks to one
  shared interface and never to a specific provider.
- **Clients:** the app (web and mobile) only talks to the API, so other clients can be
  built on it too.

## Guiding principles

- **Self-hosting comes first.** If something only works in our cloud, it is a cloud add-on, not
  part of the core.
- **No lock-in.** No feature may depend on one platform or one AI provider. The default provider
  (OpenRouter today) is a setting, not a requirement.
- **Mobile first.** Design and test on the phone first. Web and desktop are a bonus from the same
  code, never a separate design.
- **Open source friendly.** Easy for others to read, run and extend. Keep modules small with
  clear boundaries, and document how to add a source or a provider.
- **Never invent recipe details.** If an amount isn't in the video, say so instead of guessing.

## Project workflow

- Commit messages follow Conventional Commits (`.claude/skills/commit/SKILL.md`).
- Rules for tests, translations and the database are in `.claude/rules/`.
- Work is planned as GitHub issues; see the skills in `.claude/skills/`.

