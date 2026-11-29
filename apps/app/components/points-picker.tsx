import { useTranslation } from "react-i18next"
import { Text, View } from "react-native"

import { taskPointPresets } from "@workspace/schemas"

import { Chip } from "@/components/ui/chip"

/**
 * Picks what finishing a task is worth. Only shown while Motivation is on, so the forms are
 * unchanged for everyone else. A value outside the presets (set elsewhere) stays selectable.
 */
export function PointsPicker({
  value,
  onChange,
}: {
  value: number
  onChange: (points: number) => void
}) {
  const { t } = useTranslation("motivation")
  const options: number[] = (taskPointPresets as readonly number[]).includes(value)
    ? [...taskPointPresets]
    : [...taskPointPresets, value].sort((a, b) => a - b)
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium text-foreground">
        {t("points.label")}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((points) => (
          <Chip
            key={points}
            label={t("points.value", { count: points })}
            selected={value === points}
            onPress={() => onChange(points)}
          />
        ))}
      </View>
      <Text className="text-sm text-muted-foreground">{t("points.hint")}</Text>
    </View>
  )
}
