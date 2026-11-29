# The extractions service

`apps/extractions` is a second service next to the API. It does everything that needs the AI:
turning a link, a photo or pasted text into a recipe, completing a recipe, and reading a receipt.
It also runs the background jobs itself, so there is no separate worker.

```mermaid
flowchart LR
  App[App] -->|session cookie| API[api]
  API -->|"x-extractions-secret"| EX[extractions]
  EX --> AI[AI provider]
  EX --> DB[(Postgres)]
  API --> DB
  subgraph EX_[extractions service]
    R["/recipe/*"]
    M["/money/*"]
    Q[pg-boss queue and jobs]
  end
```

The app never talks to the service. It talks to the API (`/api/extractions/*`,
`/api/recipes/{id}/complete`, `/api/money/receipts`). The API checks who is asking, checks the
household, and passes the work on. Prompts, AI providers and input modules (Instagram, TikTok,
YouTube Shorts, websites, photos, text) live only in the service.

## Endpoints

Every endpoint except `/health` needs the secret in the `x-extractions-secret` header. The service
trusts what the API says about the person (`userId`, `householdId`), because the API has checked it.
The shapes are in `packages/schemas/src/extractions.ts`; the service serves its own OpenAPI document
at `/openapi.json`.

| Endpoint | What it does |
| --- | --- |
| `POST /recipe/link` | Checks a video or website link and queues a job. Answers 202 with the job. |
| `POST /recipe/text` | The same for pasted text. |
| `POST /recipe/image` | The same for a photo or screenshot (multipart). |
| `GET /recipe/jobs/{jobId}?userId=` | The status of a job. When it succeeded, `recipeId` is the saved recipe. |
| `POST /recipe/complete` | Takes a recipe and a message ("add a pizza dough") and returns the recipe with the AI's additions merged in. Saves nothing. |
| `POST /money/receipt` | Reads the shop, the date, the total and the lines from a photo of a bill or receipt. Saves nothing. |

Failures are `{ "error": "...", "code": "..." }`: 400 for a bad input, 503 when no AI key is set, 502
when the AI call failed. The API passes them on, so the app can show a message for the `code`.

A job runs in the same process that queued it (pg-boss, stored in Postgres, no Redis). The service
saves the finished recipe in the database for the person, so the API only has to read it.

## Settings

| Variable | Used by | Meaning |
| --- | --- | --- |
| `EXTRACTIONS_SECRET` | api and extractions | The shared secret. Must be the same on both. The service refuses to start without it. |
| `EXTRACTIONS_URL` | api | Where the service listens. Docker Compose sets `http://extractions:3002`. Default: `http://localhost:3002`. |
| `DATABASE_URL`, `PORT` (3002), `LOG_LEVEL` | extractions | As for the API. |
| `AI_*` | extractions | The AI provider and models. See [AI providers](ai-providers.md). The API does not read them. |

Without Docker, run the API and the service next to each other with the same `EXTRACTIONS_SECRET`
(`bun run dev` starts both). `yt-dlp` and `ffmpeg` must be on the `PATH` of the service.

## Upgrading from the separate worker

Older installs ran a `worker` service. It is gone: the extractions service runs the jobs.

1. Set `EXTRACTIONS_SECRET` in your `.env` (for example `openssl rand -base64 32`). Compose refuses
   to start without it.
2. Run `docker compose up -d --build --remove-orphans`. The `--remove-orphans` stops the old
   `worker` container.
3. The `AI_*` settings now belong to `extractions`. They stay in the same `.env`, so nothing else
   changes. Jobs that were queued under the old worker are picked up by the new service.

## Layout

```text
apps/extractions/src/
  index.ts      Starts the service: database, job queue and worker, HTTP server.
  app.ts        The HTTP app: logging, the secret check, the two groups of routes.
  recipe/       Everything for /recipe: routes, input modules, pipeline, prompts, jobs.
  money/        Everything for /money: routes, receipt reading, prompts.
  shared/       What both use: AI providers, errors, image checks, test fakes.
```

`recipe/` and `money/` do not import each other (a test checks it). A separate money service is
planned: `money/` and its schemas can move there without touching the recipe code. Both may use
`shared/`.

## Adding an endpoint

1. Put the request and response shapes in `packages/schemas/src/extractions.ts`.
2. Add the route in `recipe/routes.ts` or `money/routes.ts`, and the code and prompts next to it.
3. Add the call to `ExtractionsClient` in `apps/api/src/extractions/client.ts`, and to its fake in
   `testing.ts`.
4. Use it from an API route. Test the service route in `apps/extractions` and the API route with the
   fake client.
