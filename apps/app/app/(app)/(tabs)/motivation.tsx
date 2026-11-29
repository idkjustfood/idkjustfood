import { router, type Href } from "expo-router"
import { Award, Check, Flame, Gift, Lock, Plus, Trophy } from "lucide-react-native"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Pressable, Text, View } from "react-native"

import {
  badgeIds,
  challengeRange,
  type BadgeId,
} from "@workspace/schemas"

import { ProgressBar, StateTag } from "@/components/money-progress"
import { Screen } from "@/components/screen"
import { EmptyState, ErrorState, LoadingState } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Chip } from "@/components/ui/chip"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Sheet } from "@/components/ui/sheet"
import { useToday } from "@/lib/chores"
import { formatNumber } from "@/lib/format"
import {
  useChallengeActions,
  useChallenges,
  useMotivation,
  type Challenge,
} from "@/lib/gamification"
import { isOwner, useHouseholds, type Household } from "@/lib/households"
import {
  challengeShare,
  challengeTiming,
  levelShare,
  sortChallenges,
} from "@/lib/motivation-view"
import { cn } from "@/lib/utils"

/**
 * Motivation: level, streak and badges, and the challenges of the households the person takes
 * part in. Only reachable while Motivation is switched on (it is a module that needs an opt-in).
 */
export default function Motivation() {
  const { t } = useTranslation("motivation")
  const { on, summary, loading } = useMotivation()
  const { households } = useHouseholds()

  if (loading) {
    return (
      <Screen title={t("title")} back="/life" narrow>
        <LoadingState label={t("loading")} rows={2} />
      </Screen>
    )
  }
  if (!on || !summary) {
    return (
      <Screen title={t("title")} back="/life" narrow>
        <EmptyState
          icon={Trophy}
          title={t("off.title")}
          message={t("off.message")}
          action={t("off.action")}
          onAction={() => router.push("/settings/motivation" as Href)}
        />
      </Screen>
    )
  }

  const taking = households.filter((h) => summary.householdIds.includes(h.id))
  return (
    <Screen title={t("title")} subtitle={t("subtitle")} back="/life" narrow>
      <Card className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <Icon as={Trophy} size={28} className="text-primary" />
          <View className="flex-1">
            <Text className="text-2xl font-semibold text-foreground">
              {t("level", { level: summary.level })}
            </Text>
            <Text className="text-sm text-muted-foreground">
              {t("totalPoints", { count: summary.totalPoints, points: formatNumber(summary.totalPoints) })}
            </Text>
          </View>
        </View>
        <ProgressBar
          share={levelShare(summary)}
          label={t("levelProgress", {
            into: formatNumber(summary.levelInto),
            span: formatNumber(summary.levelSpan),
            next: summary.level + 1,
          })}
        />
        <Text className="text-sm text-muted-foreground">
          {t("levelProgress", {
            into: formatNumber(summary.levelInto),
            span: formatNumber(summary.levelSpan),
            next: summary.level + 1,
          })}
        </Text>
      </Card>

      <Card className="gap-1 p-4">
        <View className="flex-row items-center gap-2">
          <Icon as={Flame} className="text-primary" />
          <Text className="text-lg font-semibold text-foreground">
            {t("streak", { count: summary.streak })}
          </Text>
        </View>
        <Text className="text-sm text-muted-foreground">
          {summary.doneToday
            ? t("doneToday")
            : summary.streak > 0
              ? t("keepGoing")
              : t("streakNone")}
        </Text>
        <Text className="text-sm text-muted-foreground">
          {t("longest", { count: summary.longestStreak })}
        </Text>
        <Text className="text-sm text-muted-foreground">{t("restDay")}</Text>
      </Card>

      <View className="gap-2">
        <Text role="heading" className="text-sm font-semibold text-muted-foreground">
          {t("badges.title")}
        </Text>
        <View className="gap-2">
          {badgeIds.map((id) => (
            <BadgeRow key={id} id={id} earned={summary.badges.includes(id)} />
          ))}
        </View>
      </View>

      <View className="gap-3">
        <Text role="heading" className="text-sm font-semibold text-muted-foreground">
          {t("challenges.title")}
        </Text>
        {taking.length === 0 ? (
          <Card className="gap-3 p-4">
            <Text className="text-base text-foreground">
              {households.length === 0
                ? t("challenges.noHousehold")
                : t("challenges.noneTaking")}
            </Text>
            {households.length > 0 && (
              <View className="flex-row">
                <Button
                  variant="outline"
                  label={t("challenges.choose")}
                  onPress={() => router.push("/settings/motivation" as Href)}
                />
              </View>
            )}
          </Card>
        ) : (
          taking.map((household) => (
            <HouseholdChallenges key={household.id} household={household} />
          ))
        )}
      </View>
    </Screen>
  )
}

function BadgeRow({ id, earned }: { id: BadgeId; earned: boolean }) {
  const { t } = useTranslation("motivation")
  return (
    <View
      className={cn(
        "min-h-16 flex-row items-center gap-3 rounded-lg border border-border bg-card px-4 py-3",
        !earned && "opacity-60"
      )}
    >
      <Icon as={earned ? Award : Lock} className="text-primary" />
      <View className="flex-1 gap-0.5">
        <Text className="text-base text-foreground">{t(`badges.${id}.name`)}</Text>
        <Text className="text-sm text-muted-foreground">
          {t(`badges.${id}.description`)}
        </Text>
      </View>
      <StateTag
        label={earned ? t("badges.earned") : t("badges.locked")}
        tone={earned ? "ok" : "warning"}
      />
    </View>
  )
}

/** The challenges of one household, with a button to add one for owners. */
function HouseholdChallenges({ household }: { household: Household }) {
  const { t } = useTranslation("motivation")
  const today = useToday()
  const owner = isOwner(household.role)
  const { challenges, isPending, isError, refetch } = useChallenges(household.id)
  const actions = useChallengeActions(household.id)
  const [adding, setAdding] = useState(false)

  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 text-base font-semibold text-foreground">
          {household.name}
        </Text>
        {owner && (
          <Button
            size="sm"
            variant="outline"
            icon={Plus}
            label={t("challenges.new")}
            onPress={() => setAdding(true)}
          />
        )}
      </View>
      {isPending && <LoadingState label={t("loading")} rows={1} />}
      {isError && (
        <ErrorState
          title={t("challenges.loadError")}
          message={t("errors.try")}
          onRetry={() => void refetch()}
        />
      )}
      {!isPending && !isError && challenges.length === 0 && (
        <Text className="text-sm text-muted-foreground">
          {owner ? t("challenges.emptyOwner") : t("challenges.emptyMember")}
        </Text>
      )}
      {sortChallenges(challenges, today).map((challenge) => (
        <ChallengeCard
          key={challenge.id}
          challenge={challenge}
          today={today}
          owner={owner}
          busy={actions.update.isPending || actions.remove.isPending}
          onGiven={(given) =>
            actions.update.mutate({ id: challenge.id, change: { rewardGiven: given } })
          }
          onDelete={() => actions.remove.mutate(challenge.id)}
        />
      ))}
      {(actions.update.isError || actions.remove.isError) && (
        <Text className="text-sm text-destructive">{t("errors.save")}</Text>
      )}
      <ChallengeForm
        key={adding ? "open" : "closed"}
        open={adding}
        today={today}
        saving={actions.create.isPending}
        failed={actions.create.isError}
        onClose={() => setAdding(false)}
        onSave={(input) =>
          actions.create.mutate(input, { onSuccess: () => setAdding(false) })
        }
      />
    </View>
  )
}

function ChallengeCard({
  challenge,
  today,
  owner,
  busy,
  onGiven,
  onDelete,
}: {
  challenge: Challenge
  today: string
  owner: boolean
  busy: boolean
  onGiven: (given: boolean) => void
  onDelete: () => void
}) {
  const { t } = useTranslation("motivation")
  const timing = challengeTiming(challenge, today)
  const given = challenge.rewardGivenAt !== null
  return (
    <Card className="gap-3 p-4">
      <View className="flex-row items-center gap-2">
        <Text className="flex-1 text-base font-semibold text-foreground">
          {challenge.title}
        </Text>
        {given ? (
          <StateTag label={t("challenges.given")} tone="ok" />
        ) : challenge.reached ? (
          <StateTag label={t("challenges.reached")} tone="ok" />
        ) : null}
      </View>
      <ProgressBar
        share={challengeShare(challenge.points, challenge.targetPoints)}
        label={t("challenges.progress", {
          points: formatNumber(challenge.points),
          target: formatNumber(challenge.targetPoints),
        })}
      />
      <Text className="text-sm text-foreground">
        {t("challenges.progress", {
          points: formatNumber(challenge.points),
          target: formatNumber(challenge.targetPoints),
        })}
      </Text>
      <Text className="text-sm text-muted-foreground">
        {timing.state === "running"
          ? t("challenges.daysLeft", { count: timing.days })
          : timing.state === "upcoming"
            ? t("challenges.starts", { count: timing.days })
            : t("challenges.ended")}
      </Text>
      <View className="flex-row items-center gap-2">
        <Icon as={Gift} size={16} className="text-muted-foreground" />
        <Text className="flex-1 text-sm text-foreground">
          {t("challenges.reward", { reward: challenge.reward })}
        </Text>
      </View>
      {owner && (
        <View className="flex-row flex-wrap gap-2">
          {challenge.reached && (
            <Button
              size="sm"
              variant="outline"
              icon={Check}
              disabled={busy}
              label={given ? t("challenges.takeBack") : t("challenges.markGiven")}
              onPress={() => onGiven(!given)}
            />
          )}
          <Pressable
            role="button"
            disabled={busy}
            onPress={onDelete}
            className="h-9 justify-center px-3 active:opacity-70"
          >
            <Text className="text-sm text-destructive">
              {t("challenges.delete")}
            </Text>
          </Pressable>
        </View>
      )}
    </Card>
  )
}

function ChallengeForm({
  open,
  today,
  saving,
  failed,
  onClose,
  onSave,
}: {
  open: boolean
  today: string
  saving: boolean
  failed: boolean
  onClose: () => void
  onSave: (input: {
    title: string
    targetPoints: number
    startDate: string
    endDate: string
    reward: string
  }) => void
}) {
  const { t } = useTranslation("motivation")
  const [title, setTitle] = useState("")
  const [target, setTarget] = useState("100")
  const [period, setPeriod] = useState<"week" | "month">("week")
  const [reward, setReward] = useState("")
  const targetPoints = Number.parseInt(target, 10)
  const valid =
    title.trim().length > 0 &&
    reward.trim().length > 0 &&
    Number.isInteger(targetPoints) &&
    targetPoints >= 1 &&
    targetPoints <= 100_000

  return (
    <Sheet open={open} onClose={onClose} title={t("challenges.form.title")}>
      <Input
        label={t("challenges.form.name")}
        value={title}
        onChangeText={setTitle}
        placeholder={t("challenges.form.namePlaceholder")}
        maxLength={120}
        autoFocus
      />
      <Input
        label={t("challenges.form.target")}
        value={target}
        onChangeText={(value) => setTarget(value.replace(/[^0-9]/g, ""))}
        keyboardType="number-pad"
        maxLength={6}
      />
      <View className="gap-2">
        <Text className="text-sm font-medium text-foreground">
          {t("challenges.form.period")}
        </Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip
            label={t("challenges.form.week")}
            selected={period === "week"}
            onPress={() => setPeriod("week")}
          />
          <Chip
            label={t("challenges.form.month")}
            selected={period === "month"}
            onPress={() => setPeriod("month")}
          />
        </View>
      </View>
      <Input
        label={t("challenges.form.reward")}
        value={reward}
        onChangeText={setReward}
        placeholder={t("challenges.form.rewardPlaceholder")}
        maxLength={200}
      />
      <Text className="text-sm text-muted-foreground">
        {t("challenges.form.hint")}
      </Text>
      {failed && (
        <Text className="text-sm text-destructive">{t("errors.save")}</Text>
      )}
      <Button
        label={t("challenges.form.create")}
        disabled={!valid || saving}
        onPress={() =>
          onSave({
            title: title.trim(),
            targetPoints,
            reward: reward.trim(),
            ...challengeRange(period, today),
          })
        }
      />
    </Sheet>
  )
}
