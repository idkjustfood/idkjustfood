import {
  doublePrecision,
  index,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth.js"

/**
 * An item of pantry stock: food at home with an optional expiry date. Not the pantry of staples
 * (`pantry`). It belongs to the user who made it and, when shared, to a household. Quantity, unit
 * and expiry date are null when nobody said.
 */
export const pantryStockItem = pgTable(
  "pantry_stock_item",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Null means a personal item. */
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    quantity: doublePrecision("quantity"),
    unit: text("unit"),
    /** A calendar day, `YYYY-MM-DD`. */
    expiresOn: text("expires_on"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("pantry_stock_item_userId_idx").on(table.userId),
    index("pantry_stock_item_organizationId_idx").on(table.organizationId),
  ]
)
