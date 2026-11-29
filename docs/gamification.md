# Motivation (gamification)

Motivation is **optional**. It gives points for finishing things, a daily streak, a level, badges,
and shared challenges for a household. It is off for everyone until they switch it on, and nothing
in it needs the cloud edition, an account tier or an extra service: it runs on the same `api` and
`postgres` as the rest, so self-hosted installs have it too. There is no AI in it, only plain code.

## Opting in

There are two steps, both per person:

1. **Switch it on** in Settings → Motivation. It is off by default.
2. **Choose the households** you take part in. Switching it on asks, and the choice can be changed
   later. Challenges of a household only count and show for members who take part there.

Switching it off hides everything: the Today card, the Motivation module, the point pickers on
tasks and chores, and the challenges. Points, badges and the household choices are kept, so
switching it on again brings them back. While it is off, finishing things earns nothing.

While it is off, the Motivation module is treated like a switched-off module (it is marked
`optIn` in `lib/modules.ts`), so it is not in navigation, "+", or the Modules settings page. The
only trace is the Settings row that switches it on.

## Points

- **Tasks and chores** have a point value from 1 to 100 (default 10). The forms offer 5, 10, 20 and
  50, and the picker only shows while Motivation is on. Plants, pets and home maintenance count as
  chores (they share one engine). Changing the value later does not change points already earned.
- **Other actions** give a fixed number, in `fixedPoints` in `packages/schemas/src/gamification.ts`:
  a bill paid on or before its due day (20), a recipe cooked to the last step in cooking mode (20),
  a shopping list whose last open item was checked (10).
- **No farming.** Every finished thing has a key, and `(user, action, key)` is unique:
  - a task earns once, however often it is opened and ticked off again
  - a chore earns once for every day it is checked (`<choreId>:<day>`)
  - a bill earns once for every due day (`<billId>:<dueDay>`), a late payment earns nothing
  - undoing a check never earns points
  - a day that is more than one day ahead of the server counts for today, so a wrong clock cannot
    fill future days of the streak
- Deleting a finished task keeps its points.

```mermaid
flowchart LR
  A[Tick off a task, check a chore, pay a bill] --> B[API route]
  B --> C{Motivation on?}
  C -- no --> D[Nothing is stored]
  C -- yes --> E[gamification_event, once per key]
  F[Cooking mode, shopping list done] --> G[POST /api/gamification/events]
  G --> C
  E --> H[Level, streak, badges, challenge progress]
```

## Level, streak and badges

All rules are in `packages/schemas/src/gamification.ts` with tests next to it.

- **Level:** level 2 starts at 50 points, level 3 at 150, level 4 at 300 (`pointsForLevel`).
- **Streak:** at least one finished thing per day, on the person's own calendar day. A streak that
  has no action yet today stays alive until the day ends. Each week (Monday to Sunday) has **one
  rest day**: it neither counts nor breaks the streak. A second missed day in the same week ends it.
- **Badges:** `first_step`, `streak_7`, `streak_30`, `tasks_25`, `cooked_10`, `points_500`. They are
  worked out from the events, so they never get lost. To add one, add its id to `badgeIds`, its
  rule to `earnedBadges`, a test, and its texts under `badges` in `locales/*/motivation.json`.

## Household challenges

A household **owner** adds a challenge: a name, a target in points, a time frame (this week, this
month) and a reward. The reward is free text, a note for the household ("Pizza night"). The app never
buys or orders anything.

- Progress is one shared total: the points of household items (tasks, chores, bills, cooking,
  shopping that belong to that household) finished inside the time frame by members who take
  part. There is **no ranking** of members anywhere.
- A member who does not take part (or switched Motivation off, or left the household) sees no
  challenges and adds nothing. Their own points still count for them.
- When the target is reached the challenge shows "Reached", and an owner can mark the reward as
  given (and take that back). Owners can delete challenges.

## Offline

Tasks and chores are changed through the same offline queue as before, which now also sends the
day (`doneOn`, or the chore's `lastDoneOn`), so something finished in the shop counts after the
next sync. Cooking and shopping events are kept in a small queue on the device
(`lib/game-events.ts`) and sent when the server can be reached again, and the same key counts once.
The last summary is saved on the device, so level and streak show offline.

## API

All endpoints need a signed-in user and are in the OpenAPI document.

| Method and path | What it does |
| --- | --- |
| `GET /api/gamification?today=` | Your settings, points, level, streak and badges. `today` is the date on your device |
| `PUT /api/gamification/settings` | Switch Motivation on or off, and set the households you take part in |
| `POST /api/gamification/events` | Report cooking or a finished shopping list (`action`, `key`, `day`, optional `householdId`) |
| `GET /api/gamification/households/{id}/challenges` | The challenges of a household (only for members who take part) |
| `POST /api/gamification/households/{id}/challenges` | Add a challenge (owners) |
| `PATCH /api/gamification/challenges/{id}` | Change name or reward, or mark the reward as given (owners, once reached) |
| `DELETE /api/gamification/challenges/{id}` | Delete a challenge (owners) |

Tasks and chores take an optional `points` on create and change. Tasks also take `doneOn` when
ticked off. Bills are counted by `POST /api/money/bills/{id}/pay`.

## Data

`packages/database/src/schema/gamification.ts`: `gamification_profile` (a row means the person
switched it on at least once), `gamification_household` (the households they take part in),
`gamification_event` (finished things) and `gamification_challenge`. `task` and `chore` have a
`points` column.

## Adding something that earns points

1. Pick a stable `key` that is the same every time the same thing is finished.
2. If the server sees it (a route), call `gamificationStore(db).record(userId, {...})` after the
   change. If only the app sees it, add the action to `reportedActions` and `fixedPoints`, and call
   `report(action, key, householdId)` from `useMotivation()`.
3. Add a test that finishing it twice earns once.
