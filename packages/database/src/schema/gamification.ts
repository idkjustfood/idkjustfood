import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"

import { organization, user } from "./auth.js"

/**
 * Gamification ("Motivation") is optional. A row here exists only for people who switched it on
 * at least once. No row means off. See `docs/gamification.md`.
 */
export const gamificationProfile = pgTable("gamification_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

/** The households a person takes part in. Challenges only count and show for these members. */
export const gamificationHousehold = pgTable(
  "gamification_household",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.organizationId] }),
    index("gamification_household_organizationId_idx").on(table.organizationId),
  ]
)

/**
 * One finished thing that earned points. `key` identifies the thing (a task id, a chore id and
 * the day it was checked), and (user, action, key) is unique, so un-doing and re-doing something
 * can never earn points twice. `day` is the calendar day on the person's device (`YYYY-MM-DD`).
 * `organizationId` is the household the thing belongs to, or null for a personal one.
 */
export const gamificationEvent = pgTable(
  "gamification_event",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    action: text("action").notNull(),
    key: text("key").notNull(),
    points: integer("points").notNull(),
    day: text("day").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("gamification_event_once_idx").on(
      table.userId,
      table.action,
      table.key
    ),
    index("gamification_event_userId_idx").on(table.userId),
    index("gamification_event_organizationId_idx").on(table.organizationId),
  ]
)

/** A shared goal of a household: reach `targetPoints` together between two days, then get a reward. */
export const gamificationChallenge = pgTable(
  "gamification_challenge",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    targetPoints: integer("target_points").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    /** Free text the household chose. The app never buys or orders anything. */
    reward: text("reward").notNull(),
    rewardGivenAt: timestamp("reward_given_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("gamification_challenge_organizationId_idx").on(table.organizationId),
  ]
)
