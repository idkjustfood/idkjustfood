# Pantry stock

Pantry stock lists the food a person or household has at home, with an optional expiry date:
"Milk, 1 l, expires 12 Dec". Items are **personal** or **shared with a household** (every member sees
and changes them). Nothing here needs the cloud edition, so self-hosted installs have it too.

## Decision: its own list

The app already has a **pantry of staples** (`/api/pantry`, `docs/shopping-lists.md`): names like salt
and oil that are left out when a recipe's ingredients go to a shopping list. That is a set of names
with no amounts. Pantry stock is a different thing, a list of what is in the house with amounts and
dates.

Pantry stock is its own table, `pantry_stock_item`, and its own routes, `/api/pantry-stock`:

- **Not the Home inventory table.** Inventory lists what a household owns (candles, drills) with a
  place and a whole-number quantity. Food needs a decimal quantity, a unit and an expiry date, and
  has nothing to do with places. Using one table for both would add columns that are empty for
  most rows.
- **Not the staples table.** Staples are unique per name and have no amounts, and a staple with an
  expiry date makes no sense.

It does use the same building blocks as inventory: `spaceStore` on the API
(`apps/api/src/space-store.ts`) and `createSyncedList` in the app (`apps/app/lib/synced-list.tsx`).

## In the app

- **Food → Pantry stock.** The dropdown at the top switches between your own food and the food of a
  household.
- An item has a name, an optional amount with a unit and an optional expiry date. Only the name is
  required. An amount or date that was not written down stays empty; nothing is guessed.
- Items are sorted by expiry date. Expired items and items that expire within
  `EXPIRING_SOON_DAYS` (3) days are marked with a badge ("Expired", "Today", "In 2 days"). Items
  without a date come last.
- Search finds an item by name.
- **Offline:** items are kept on the phone and changes are sent when there is a connection again
  (the generic list store, see `docs/home-inventory.md`).

### Ticking off a shopping list item

When an item on a shopping list is ticked off, the app adds it to the pantry stock of the list's
space (the household of the list, or the person) with the same name, quantity and unit. The expiry
date stays empty until the person sets one.

- The pantry item's id is made from the space and the shopping item's id (another person cannot take it first) (`shopping-<space>-<id>`, where the space is the household or the person), so ticking the same
  item off twice, also offline and after a retry, never creates a second pantry item.
- The behaviour is a device setting, **on by default**. Switch it off with the checkbox "Add
  ticked-off shopping items" at the bottom of the Pantry stock screen.
- The shopping list API is not changed. This happens in the app (`lib/pantry-stock-ops.ts`).

## API

| Method and path | What it does |
| --- | --- |
| `GET /api/pantry-stock` | Your items and the items of your households. `?householdId=` limits it to one household |
| `POST /api/pantry-stock` | Add an item: `name`, optional `quantity`, `unit`, `expiresOn` (`YYYY-MM-DD`), `householdId` (none means personal) and `id` |
| `PATCH /api/pantry-stock/{itemId}` | Change `name`, `quantity`, `unit` or `expiresOn` (send `null` to clear one) |
| `DELETE /api/pantry-stock/{itemId}` | Delete an item |

An item you can't see answers `404`. `POST` accepts an `id` chosen by the client: sending an id that
already exists returns that item and changes nothing, and an id that belongs to someone else gives
`409`.

## Not built yet

Using the stock in the planner and the shopping list (separate tickets), barcode scanning and expiry
dates read from photos.
