import { Check, Heart, Utensils, X } from "lucide-react-native"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  Animated,
  PanResponder,
  ScrollView,
  Text,
  View,
} from "react-native"

import {
  mealSlots,
  tagKeys,
  tagGroup,
  todayString,
  type DinnerCard,
  type MealSlot,
  type TagKey,
} from "@workspace/schemas"

import { Screen } from "@/components/screen"
import { SpaceSwitcher } from "@/components/space-switcher"
import { EmptyState, ErrorState, LoadingState } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Chip } from "@/components/ui/chip"
import { Select } from "@/components/ui/select"
import { Sheet } from "@/components/ui/sheet"
import { TagBadge } from "@/components/tag-badge"
import {
  useChoose,
  useEndRound,
  useNarrowRound,
  useRound,
  useRounds,
  useStartRound,
  useSwipe,
} from "@/lib/dinner-swipe"
import {
  nextDays,
  swipeAnswer,
  timeLimits,
  totalMinutes,
} from "@/lib/dinner-swipe-logic"
import { formatMinutes } from "@/lib/format"
import { newId } from "@/lib/shopping-ops"
import { useHousehold } from "@/lib/households"
import { useIsWide } from "@/lib/layout"
import { dayLabel } from "@/lib/planner-format"
import { usePlans } from "@/lib/planner"
import { inSpace } from "@/lib/space"
import { tagName } from "@/lib/tags"

type Filters = { tag: string | null; maxMinutes: number | null }

/** Tags that make sense to narrow a dinner deck with (the time tags are covered by "longest time"). */
const filterTags = tagKeys.filter((tag) => tagGroup(tag) !== "time")

/** "What's for dinner": swipe saved recipes alone or with a household, then plan a match. */
export default function Dinner() {
  const { t } = useTranslation("dinner")
  const wide = useIsWide()
  const { household } = useHousehold()
  const householdId = household?.id ?? null
  const rounds = useRounds(householdId)
  const start = useStartRound(householdId)
  const [filters, setFilters] = useState<Filters>({ tag: null, maxMinutes: null })
  const [filterOpen, setFilterOpen] = useState(false)
  // One id per attempt, so a retry of a lost request doesn't make a second round.
  const startId = useRef(newId())

  // The newest round of the space is the one in play.
  const round = rounds.data?.[rounds.data.length - 1]
  const detail = useRound(round?.id, !!round?.householdId)
  const narrow = useNarrowRound(round?.id ?? "")

  return (
    <Screen
      title={t("title")}
      subtitle={household ? t("sharedWith", { name: household.name }) : t("ownDeck")}
      narrow
      toolbar={!wide ? <SpaceSwitcher /> : undefined}
      actions={
        round ? (
          <Button
            size="header"
            variant="outline"
            icon={Utensils}
            label={t("filters.open")}
            onPress={() => {
              setFilters({ tag: round.tag, maxMinutes: round.maxMinutes })
              setFilterOpen(true)
            }}
          />
        ) : undefined
      }
    >
      {rounds.isPending && <LoadingState label={t("loading")} rows={2} />}
      {rounds.isError && (
        <ErrorState
          title={t("loadError.title")}
          message={t("loadError.message")}
          onRetry={() => void rounds.refetch()}
        />
      )}
      {rounds.data && !round && (
        <View className="gap-4">
          <EmptyState
            icon={Heart}
            title={t("start.title")}
            message={t("start.message")}
          />
          <FilterFields filters={filters} onChange={setFilters} />
          <Button
            label={t("start.button")}
            onPress={() => start.mutate({ ...filters, id: startId.current })}
            disabled={start.isPending}
          />
        </View>
      )}
      {round && detail.isError && (
        <ErrorState
          title={t("loadError.title")}
          message={t("loadError.message")}
          onRetry={() => void detail.refetch()}
        />
      )}
      {round && detail.data && (
        <RoundView roundId={round.id} shared={!!round.householdId} data={detail.data} />
      )}
      {round && (
        <Sheet
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          title={t("filters.title")}
        >
          <View className="gap-4 pb-4">
            <FilterFields filters={filters} onChange={setFilters} />
            <Button
              label={t("filters.apply")}
              onPress={() =>
                narrow.mutate(filters, { onSuccess: () => setFilterOpen(false) })
              }
              disabled={narrow.isPending}
            />
          </View>
        </Sheet>
      )}
    </Screen>
  )
}

function FilterFields({
  filters,
  onChange,
}: {
  filters: Filters
  onChange: (filters: Filters) => void
}) {
  const { t } = useTranslation("dinner")
  const tagOptions = useMemo(
    () => [
      { value: "", label: t("filters.anyTag") },
      ...filterTags.map((tag) => ({ value: tag as string, label: tagName(tag) })),
    ],
    [t]
  )
  const timeOptions = [
    { value: "", label: t("filters.anyTime") },
    ...timeLimits.map((m) => ({ value: String(m), label: formatMinutes(m) })),
  ]
  return (
    <View className="gap-3">
      <Select
        label={t("filters.tag")}
        value={filters.tag ?? ""}
        options={tagOptions}
        onChange={(value) => onChange({ ...filters, tag: value || null })}
      />
      <Select
        label={t("filters.time")}
        value={filters.maxMinutes ? String(filters.maxMinutes) : ""}
        options={timeOptions}
        onChange={(value) =>
          onChange({ ...filters, maxMinutes: value ? Number(value) : null })
        }
      />
    </View>
  )
}

function RoundView({
  roundId,
  shared,
  data,
}: {
  roundId: string
  shared: boolean
  data: NonNullable<ReturnType<typeof useRound>["data"]>
}) {
  const { t } = useTranslation("dinner")
  const swipe = useSwipe(roundId)
  const end = useEndRound(roundId)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [choosing, setChoosing] = useState<DinnerCard | null>(null)
  const top = data.deck[0]
  // A failed swipe brings the card back: a new key makes it start again at the middle.
  const [failures, setFailures] = useState(0)

  const answer = (like: boolean) => {
    if (top && !swipe.isPending) {
      swipe.mutate(
        { recipeId: top.id, like },
        { onError: () => setFailures((n) => n + 1) }
      )
    }
  }

  return (
    <View className="gap-6">
      {data.total === 0 ? (
        <EmptyState
          icon={Utensils}
          title={t("noRecipes.title")}
          message={t("noRecipes.message")}
        />
      ) : top ? (
        <View className="gap-4">
          <Text className="text-center text-sm text-muted-foreground">
            {t("deck.progress", { done: data.swiped, total: data.total })}
          </Text>
          <SwipeCard key={`${top.id}:${failures}`} card={top} onAnswer={answer} />
          {swipe.isError && (
            <Text role="alert" className="text-center text-destructive">
              {t("deck.error")}
            </Text>
          )}
          <View className="flex-row gap-3">
            <Button
              className="flex-1"
              size="lg"
              variant="outline"
              icon={X}
              label={t("deck.skip")}
              aria-label={t("deck.skipLabel", { title: top.title })}
              onPress={() => answer(false)}
            />
            <Button
              className="flex-1"
              size="lg"
              icon={Heart}
              label={t("deck.like")}
              aria-label={t("deck.likeLabel", { title: top.title })}
              onPress={() => answer(true)}
            />
          </View>
          <Text className="text-center text-xs text-muted-foreground">
            {t("deck.hint")}
          </Text>
        </View>
      ) : (
        <EmptyState
          icon={Check}
          title={t("deck.doneTitle")}
          message={shared ? t("deck.doneShared") : t("deck.doneAlone")}
        />
      )}

      {shared && data.participants.length > 0 && (
        <Text className="text-sm text-muted-foreground">
          {t("participants", {
            names: data.participants.map((p) => p.name).join(", "),
          })}
        </Text>
      )}

      <View className="gap-3">
        <Text role="heading" className="text-lg font-semibold text-foreground">
          {t("matches.title")}
        </Text>
        {data.matches.length === 0 && (
          <Text className="text-muted-foreground">
            {shared && data.participants.length < 2
              ? t("matches.waiting")
              : t("matches.none")}
          </Text>
        )}
        {data.matches.map((card) => (
          <Card key={card.id} className="gap-3 p-4">
            <CardSummary card={card} />
            <Button
              label={t("matches.pick")}
              variant="outline"
              onPress={() => setChoosing(card)}
            />
          </Card>
        ))}
      </View>

      <Button
        variant="ghost"
        label={t("end.button")}
        onPress={() => setConfirmEnd(true)}
      />
      <Sheet
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title={t("end.title")}
      >
        <View className="gap-4 pb-4">
          <Text className="text-foreground">{t("end.message")}</Text>
          <Button
            variant="destructive"
            label={t("end.confirm")}
            onPress={() => end.mutate(undefined, { onSuccess: () => setConfirmEnd(false) })}
          />
          <Button
            variant="outline"
            label={t("cancel")}
            onPress={() => setConfirmEnd(false)}
          />
        </View>
      </Sheet>
      <ChooseSheet
        roundId={roundId}
        shared={shared}
        card={choosing}
        onClose={() => setChoosing(null)}
      />
    </View>
  )
}

function CardSummary({ card }: { card: DinnerCard }) {
  const { t } = useTranslation("dinner")
  const minutes = totalMinutes(card)
  return (
    <View className="gap-2">
      <Text className="text-xl font-semibold text-foreground">{card.title}</Text>
      <Text className="text-sm text-muted-foreground">
        {minutes === null ? t("card.noTime") : formatMinutes(minutes)}
        {" · "}
        {t("card.servings", { count: card.servings })}
      </Text>
      {card.tags.length > 0 && (
        <View className="flex-row flex-wrap gap-2">
          {card.tags.slice(0, 4).map((tag) => (
            <TagBadge key={tag} tag={tag as TagKey} />
          ))}
        </View>
      )}
    </View>
  )
}

/** The top card. Drag it right to like, left to skip; the buttons below do the same. */
function SwipeCard({
  card,
  onAnswer,
}: {
  card: DinnerCard
  onAnswer: (like: boolean) => void
}) {
  const x = useRef(new Animated.Value(0)).current
  const onAnswerRef = useRef(onAnswer)
  onAnswerRef.current = onAnswer
  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderMove: Animated.event([null, { dx: x }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: (_, g) => {
        const result = swipeAnswer(g.dx)
        if (result) onAnswerRef.current(result === "like")
        else Animated.spring(x, { toValue: 0, useNativeDriver: false }).start()
      },
    })
  ).current
  const rotate = x.interpolate({
    inputRange: [-200, 0, 200],
    outputRange: ["-8deg", "0deg", "8deg"],
  })
  return (
    <Animated.View
      {...responder.panHandlers}
      style={{ transform: [{ translateX: x }, { rotate }] }}
    >
      <Card className="min-h-48 justify-center p-6">
        <CardSummary card={card} />
        {card.description ? (
          <Text className="mt-3 text-foreground" numberOfLines={3}>
            {card.description}
          </Text>
        ) : null}
      </Card>
    </Animated.View>
  )
}

/** Puts a match in the meal plan: tonight, or any empty slot in the next days. */
function ChooseSheet({
  roundId,
  shared,
  card,
  onClose,
}: {
  roundId: string
  shared: boolean
  card: DinnerCard | null
  onClose: () => void
}) {
  const { t } = useTranslation("dinner")
  const { t: tp } = useTranslation("planner")
  const { household } = useHousehold()
  const plans = usePlans()
  const choose = useChoose(roundId)
  const today = todayString()
  const days = nextDays(today, 7)
  const [date, setDate] = useState(today)
  const [slot, setSlot] = useState<MealSlot>("afternoon")
  const [message, setMessage] = useState<string | null>(null)
  const plan = inSpace(plans.data ?? [], shared ? (household?.id ?? null) : null)[0]

  // Start clean each time the sheet opens for a recipe.
  useEffect(() => setMessage(null), [card])

  const send = (when: string, which: MealSlot, onlyIfEmpty: boolean) => {
    if (!card || !plan) return
    setMessage(null)
    choose.mutate(
      { recipeId: card.id, planId: plan.id, date: when, slot: which, onlyIfEmpty },
      {
        onSuccess: () => {
          setMessage(null)
          onClose()
        },
        onError: (error) =>
          setMessage(
            "status" in error && error.status === 409
              ? t("choose.full")
              : t("choose.error")
          ),
      }
    )
  }

  return (
    <Sheet
      open={!!card}
      onClose={onClose}
      title={card ? t("choose.title", { title: card.title }) : ""}
    >
      <View className="gap-4 pb-4">
        {!plan ? (
          <Text className="text-foreground">{t("choose.noPlan")}</Text>
        ) : (
          <>
            <Button
              label={t("matches.tonight")}
              onPress={() => send(today, "afternoon", false)}
              disabled={choose.isPending}
            />
            <Text className="font-medium text-foreground">{t("choose.day")}</Text>
            <ScrollView horizontal contentContainerClassName="gap-2">
              {days.map((d) => (
                <Chip
                  key={d}
                  label={dayLabel(d)}
                  selected={d === date}
                  onPress={() => setDate(d)}
                />
              ))}
            </ScrollView>
            <Text className="font-medium text-foreground">{t("choose.slot")}</Text>
            <View className="flex-row flex-wrap gap-2">
              {mealSlots.map((s) => (
                <Chip
                  key={s}
                  label={tp(`slots.${s}`)}
                  selected={s === slot}
                  onPress={() => setSlot(s)}
                />
              ))}
            </View>
            <Button
              variant="outline"
              label={t("choose.add")}
              onPress={() => send(date, slot, true)}
              disabled={choose.isPending}
            />
          </>
        )}
        {message && <Text className="text-muted-foreground">{message}</Text>}
      </View>
    </Sheet>
  )
}
