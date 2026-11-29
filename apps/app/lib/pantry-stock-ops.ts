import {
  stockIdForShoppingItem,
  type ShoppingItem,
  type PantryStockItem,
} from "@workspace/schemas"

/** What ticking off a shopping list item adds to the pantry stock. */
export type StockFromShopping = {
  id: string
  fields: Pick<PantryStockItem, "name" | "quantity" | "unit" | "expiresOn">
}

/**
 * The pantry item for a shopping list item that was just ticked off: same name, quantity and
 * unit, no expiry date (the person can set one later). The id comes from the space and the shopping item, so
 * ticking it off again changes nothing.
 */
export function stockFromShoppingItem(
  space: string,
  item: Pick<ShoppingItem, "id" | "name" | "quantity" | "unit">
): StockFromShopping {
  return {
    id: stockIdForShoppingItem(space, item.id),
    fields: {
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      expiresOn: null,
    },
  }
}

/** A shopping item is added to the pantry when it is ticked on, the setting is on and it is not there yet. */
export function shouldAddToPantry(options: {
  enabled: boolean
  checked: boolean
  stockIds: ReadonlySet<string>
  space: string
  shoppingItemId: string
}): boolean {
  return (
    options.enabled &&
    options.checked &&
    !options.stockIds.has(stockIdForShoppingItem(options.space, options.shoppingItemId))
  )
}
