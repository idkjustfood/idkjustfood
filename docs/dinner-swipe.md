# What's for dinner (swipe)

"I don't know, you pick" turns into a quick game. You swipe through your saved recipes, like or
skip each one, and a recipe everybody likes becomes a **match** you can put in the meal plan.
Nothing here uses AI, so self-hosted installs have it too.

## In the app

- **Food → What's for dinner** (also in the "+" sheet). The space switcher at the top decides
  whether you swipe alone (personal space) or with a household.
- **Start swiping** makes a *round*. A round is one deck of the space's saved recipes.
- Swipe the top card **right to like, left to skip**. The **Like** and **Skip** buttons do the same,
  so the screen also works without gestures (and with a screen reader).
- **Narrow the deck** (button in the header) by a tag and by the longest time (preparing plus
  cooking). A recipe that gives no time is left out when a time limit is set, nothing is guessed.
  Swipes already made are kept when the filters change.
- A recipe you swiped **never comes back in the same round**. Start a new round to see it again
  (**End this round** removes everybody's swipes).
- **Matches** are listed under the deck. From a match you can **Cook tonight** (adds it to
  tonight's afternoon meal) or **Pick a day**: choose one of the next seven days and a slot, and
  **Fill this slot** only adds the recipe when that slot is empty.
- Matches in a household refresh every few seconds, so they show up while the others swipe.

## Rules

- **Who is a participant:** everybody who swiped at least once in the round.
- **A match** is a recipe every participant liked. In a household round at least **two**
  participants are needed, so one person's likes are not a match yet. In a personal round your
  own likes are the matches.
- Choosing a match **adds** the recipe to a slot, next to what is planned there. It never removes
  or changes planned meals. With `onlyIfEmpty` the request fails with `409` when the slot has a
  meal.
- A household round fills a plan of that household; a personal round, a personal plan.
- Only the person who started a round, or a household owner or admin, can end it.

## API

All endpoints need a session. See `apps/api/openapi.json` for the exact shapes.

| Method and path | What it does |
| --- | --- |
| `GET /api/dinner-rounds?householdId=` | Rounds of your space or a household |
| `POST /api/dinner-rounds` | Start a round (`householdId`, `tag`, `maxMinutes`, optional `id`) |
| `GET /api/dinner-rounds/{roundId}` | Your deck (not yet swiped), participants, matches, progress |
| `PATCH /api/dinner-rounds/{roundId}` | Change `tag` and `maxMinutes` |
| `DELETE /api/dinner-rounds/{roundId}` | End the round |
| `PUT /api/dinner-rounds/{roundId}/votes/{recipeId}` | `{ "like": true }` or `false`; sending again changes the vote |
| `POST /api/dinner-rounds/{roundId}/matches/{recipeId}/choose` | Add a match to a plan (`planId`, `date`, `slot`, `servings`, `onlyIfEmpty`) |

## Code

- Tables `dinner_round` and `dinner_vote`: `packages/database/src/schema/dinner-swipe.ts`.
- Schemas, deck filter and match rule (plain code): `packages/schemas/src/dinner-swipe.ts`.
- API: `apps/api/src/dinner-swipe/`.
- App: `apps/app/app/(app)/(tabs)/dinner.tsx`, `lib/dinner-swipe.ts`, `lib/dinner-swipe-logic.ts`.

## Not included

AI recommendations, and recipes that aren't saved yet. Swiping needs a connection (it is not
available offline).
