# idkjustfood

Turns recipe videos into clean written recipes. See `AGENTS.md` for the idea and the plan.

## Layout

```text
apps/
  api/         Hono on Bun: auth, households, recipes and the rest (OpenAPI at /api/openapi.json).
  extractions/ Hono on Bun: turns links, photos and text into recipes and reads receipts, with the
               prompts, the AI providers and the background jobs (pg-boss queue in Postgres).
  app/      Expo (React Native) app for iOS, Android and web, styled with NativeWind (Tailwind) and
            shadcn-style components. Mobile first.
packages/
  schemas/           Shared Zod schemas and recipe logic.
  database/          Drizzle schema and migrations.
  logger/            The small JSON logger used by the api and the extractions service.
  eslint-config/     Shared ESLint configs.
  typescript-config/ Shared tsconfig bases.
```

## Commands

Run from the repo root:

```bash
bun install
bun run dev        # api, extractions and the app (Expo)
bun run typecheck
bun run lint
```

Web preview: press `w` in the Expo terminal, or `bun run build` in `apps/app` for a static web build.

The app reads the API address from `EXPO_PUBLIC_API_URL` (see `apps/app/.env.example`; default `http://localhost:3001`). On a phone, `localhost` is the phone itself, so use your computer's network address instead.
Copy `apps/api/.env.example` to `apps/api/.env` and `apps/extractions/.env.example` to `apps/extractions/.env`. Both need the same `EXTRACTIONS_SECRET`, and the extractions service needs `DATABASE_URL` and the AI key (the api port defaults to 3001, the service to 3002).

## Adding recipes (supported inputs)

All of these end in the same structured recipe, saved to the user's recipes:

| Input | How it is read |
| --- | --- |
| Instagram Reel, TikTok, YouTube Short link | Caption and video are downloaded with yt-dlp. ffmpeg extracts the audio (transcribed) and a few frames (read for on-screen text). |
| Website link | The page's schema.org Recipe data is used when it is complete (no AI call). Otherwise the page text goes to the AI. |
| Photo or screenshot | JPEG, PNG, WebP or GIF up to 10 MB, read by a vision model. |
| Pasted text | Up to 20 000 characters, parsed by the AI. |

Amounts that the source does not give stay empty; nothing is guessed.

The API queues a job (`POST /api/extractions/link`, `/text`, `/image`) and the extractions service
runs it. Poll `GET /api/extractions/{jobId}` for the status and the finished recipe. Website links to
local or private network addresses are refused. See [the extractions service](docs/extractions.md).

Setup: set `EXTRACTIONS_SECRET` (the same value for the api and the extractions service),
`AI_PROVIDER=openrouter` and `AI_API_KEY` (see `.env.example`). Models are settings
(`AI_TRANSCRIPTION_MODEL`, `AI_VISION_MODEL`, `AI_PARSING_MODEL`), not code. Without a key, websites
with recipe data still work; everything else answers with a clear message.

To run the extractions service outside Docker you need `yt-dlp` and `ffmpeg` on your `PATH`.

The Docker image installs both. **yt-dlp changes often** because platforms change, so the version is
pinned in `docker/extractions.Dockerfile` (`YT_DLP_VERSION`). If downloads start failing, update it:

```bash
docker compose build --build-arg YT_DLP_VERSION=<release from github.com/yt-dlp/yt-dlp/releases> extractions
docker compose up -d
```

More: [the extractions service](docs/extractions.md), [sharing a reel into the app](docs/share-intent.md), [how to add an input or platform](docs/adding-an-input.md) and
[how to add an AI provider](docs/ai-providers.md).

## Logs

The api and the extractions service write JSON log lines to the standard output (`docker compose logs api extractions`).
Set `LOG_LEVEL` (`debug`, `info`, `warn`, `error` or `silent`; default `info`) to print more or less.
A request ID links a request to the extraction job it started. No logging service is needed. See
[logging](docs/logging.md).

## Shopping lists

Personal and household shopping lists that work offline on the phone, with recipe ingredients
merged into one line per ingredient. See [shopping lists](docs/shopping-lists.md) for the API and
how offline works.

## Pantry stock

The food at home with optional expiry dates, personal or for a household, offline on the phone.
Food that expires soon comes first, and ticking off a shopping list item adds it (this can be
switched off). See [pantry stock](docs/pantry.md).

## Calendar

Entries with a title and a colour on a day, in a month view. Personal or for a household, offline on
the phone. Today shows the entries of today and tomorrow. See [calendar](docs/calendar.md).

Tasks (one-off to-dos, personal or for a household, offline on the phone, assignable in a household) work end to end. See [tasks](docs/tasks.md).
Motivation (optional gamification: points per task, a daily streak, levels, badges, and shared household challenges with a reward) is off by default, per person and per household. See [gamification](docs/gamification.md).

## Money

Expenses, budgets, bills, savings goals and receipts, personal or for a household, offline on the
phone. A receipt photo is read by the AI you choose (shop, date, total) and checked by you. Amounts are
whole cents. See [money](docs/money.md).

## Household chores

Tasks that come back after a number of days ("switch towels, every 3 days"). Check one off and it
returns at 00:00 on its day. Personal or shared with a household, and they work offline on the
phone. See [household chores](docs/household-tasks.md).

Home maintenance, plants and pets work the same way (one task engine, a kind per module). Home
inventory and contacts are lists for what you own and who to call, also personal or for a
household. See [home inventory](docs/home-inventory.md) and [contacts](docs/contacts.md).
Notes and wishlists (wishes per person or at the root) work the same way: see [notes](docs/notes.md)
and [wishlists](docs/wishlists.md).

## Meal planner

Plan breakfast, midday and afternoon meals for as many weeks as you like, by hand or filled
automatically from your saved recipes and goals (plain code, no AI). Personal or household. See
[meal planner](docs/meal-planner.md).

Cooking mode keeps the screen on and can be controlled by voice ("next", "start timer"). See
[cooking mode](docs/cooking-mode.md).

Documents (contracts, receipts, scans), sorted into folders, are uploaded to the server and kept on its own disk,
personal or shared with a household. See [files and documents](docs/files.md).

## Self-hosting

One Compose file (`docker-compose.yml`) runs everything: `postgres`, `api`, `extractions` and `web` (the
app as a static build). It publishes no host ports, so put a reverse proxy in front. Route your API
domain to `api` (port 3001) and your app domain to `web` (port 80). HTTPS is up to the proxy.

Settings live in `.env` (see `.env.example`): database password, the public `API_URL` and
`APP_URL`, `EXTRACTIONS_SECRET` (generate with `openssl rand -base64 32`; it keeps everyone but the api
out of the extractions service) and the AI provider (`AI_PROVIDER`, `AI_API_KEY`, optional `AI_BASE_URL` and models).
With only `AI_PROVIDER=openrouter` and `AI_API_KEY` set, every input type works.
Auth needs `BETTER_AUTH_SECRET` (generate with `openssl rand -base64 32`). Email and password
sign-in works without anything else. To add Google or GitHub sign-in, set that provider's
`*_CLIENT_ID` and `*_CLIENT_SECRET`; a provider with no keys stays off. The callback URL is
`<API_URL>/api/auth/callback/<provider>`. Signed-in people change their own password in the app
under Settings → Account → Change password (current password plus a new one of at least 8
characters). No email is needed or sent, so this works without an email setup. A one-shot `migrate` service creates the database tables
before `api` and `extractions` start. Coming from the old `worker` service? See [upgrading](docs/extractions.md#upgrading-from-the-separate-worker). `extractions` is only reached by `api`: do not route to it from the proxy.
`API_URL` is baked into the web build, so rebuild `web` after changing it.

#### Who can register (`SIGNUP_MODE`)

| Value | What happens |
| --- | --- |
| `first-user-only` (default) | The first account becomes the admin. Every later sign-up is rejected. A fresh install needs no setup and is safe on the open internet. |
| `invite` | New accounts can only be created through a household invite link. The first account is still allowed. Social sign-up is not available for new accounts in this mode. |
| `open` | Anyone can register. Choose this on purpose, because everyone who registers can use your AI key. The cloud version uses it. |

People who already have an account can sign in in every mode. A value that is not one of the three
stops the server from starting. Existing installs that upgrade keep their users, but nobody is
admin yet, because only the first account created after the upgrade gets the role.

### Plain Docker Compose

```bash
cp .env.example .env   # then edit .env
docker compose up -d --build
docker compose ps      # all services should become healthy
docker compose down    # stop; the database volume is kept
```

Database data is in the named volume `postgres-data`. It survives restarts and redeploys. Only
`docker compose down -v` deletes it.

### Coolify

1. Add a new resource from this Git repository and choose **Docker Compose** as the build pack.
2. Enter the variables from `.env.example` in Coolify's environment variables.
3. Assign your domains: the API domain to `api` (port 3001), the app domain to `web` (port 80).
4. Deploy.

## Design tokens

Colour tokens live in `apps/app/global.css` (HSL, read by `tailwind.config.js`).
