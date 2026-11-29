import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth.js"
import { recipe } from "./recipes.js"

/**
 * A "What's for dinner" round: a deck of saved recipes that people swipe through. It is
 * personal, or shared with a household (every member can swipe the same deck).
 */
export const dinnerRound = pgTable(
  "dinner_round",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Null means a personal round. */
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    /** Only recipes with this tag are in the deck (a tag key), or null for all. */
    tag: text("tag"),
    /** Only recipes that take at most this long (prepare plus cook) are in the deck. */
    maxMinutes: integer("max_minutes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("dinner_round_userId_idx").on(table.userId),
    index("dinner_round_organizationId_idx").on(table.organizationId),
  ]
)

/** One person's swipe on one recipe in a round: liked or skipped. */
export const dinnerVote = pgTable(
  "dinner_vote",
  {
    roundId: text("round_id")
      .notNull()
      .references(() => dinnerRound.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    liked: boolean("liked").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roundId, table.userId, table.recipeId] }),
    index("dinner_vote_recipeId_idx").on(table.recipeId),
  ]
)
