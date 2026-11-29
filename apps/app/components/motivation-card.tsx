import { router, type Href } from "expo-router"
import { Flame, Trophy } from "lucide-react-native"
import { useTranslation } from "react-i18next"
import { Pressable, Text, View } from "react-native"

import { ProgressBar } from "@/components/money-progress"
import { Card } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { useMotivation } from "@/lib/gamification"
import { levelShare } from "@/lib/motivation-view"
import { formatNumber } from "@/lib/format"

/**
 * The card on Today: level, progress to the next level and the streak. It only exists for
 * people who switched Motivation on, so Today is unchanged for everyone else.
 */
export function MotivationCard() {
  const { t } = useTranslation("motivation")
  const { on, summary } = useMotivation()
  if (!on || !summary) return null
  return (
    <Pressable
      role="link"
      accessibilityLabel={t("card.open")}
      onPress={() => router.push("/motivation" as Href)}
      className="active:opacity-80"
    >
      <Card className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <Icon as={Trophy} className="text-primary" />
          <Text className="flex-1 text-base font-semibold text-foreground">
            {t("level", { level: summary.level })}
          </Text>
          <View className="flex-row items-center gap-1">
            <Icon as={Flame} size={18} className="text-primary" />
            <Text className="text-base text-foreground">
              {t("streak", { count: summary.streak })}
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
          {summary.doneToday
            ? t("doneToday")
            : summary.streak > 0
              ? t("keepGoing")
              : t("streakNone")}
        </Text>
      </Card>
    </Pressable>
  )
}
