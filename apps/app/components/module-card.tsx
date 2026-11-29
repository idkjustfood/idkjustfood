import { PinOff } from "lucide-react-native"
import { Pressable, Text, View } from "react-native"

import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { moduleIcon } from "@/lib/module-icons"
import { useTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"

/**
 * A pinned module in an area hub: a larger card with the module's icon, its name and one line
 * (a highlight like "3 chores due", or its description). The pin button on the right unpins it.
 */
export function ModuleCard({
  id,
  title,
  detail,
  highlighted,
  unpinLabel,
  onPress,
  onUnpin,
}: {
  id: string
  title: string
  detail: string
  /** True when `detail` is a live highlight, which is drawn stronger than a description. */
  highlighted: boolean
  unpinLabel: string
  onPress: () => void
  onUnpin: () => void
}) {
  const { cardStyle } = useTheme()
  return (
    <View
      style={cardStyle}
      className="flex-row items-center rounded-lg border border-border bg-card"
    >
      <Pressable
        role="button"
        onPress={onPress}
        className="min-h-20 flex-1 flex-row items-center gap-3 rounded-lg px-4 py-3 active:bg-accent web:hover:bg-accent"
      >
        <Icon as={moduleIcon(id)} size={28} className="text-primary" />
        <View className="flex-1 gap-0.5">
          <Text className="text-lg font-medium text-foreground">{title}</Text>
          <Text
            className={cn(
              "text-sm",
              highlighted
                ? "font-medium text-foreground"
                : "text-muted-foreground"
            )}
          >
            {detail}
          </Text>
        </View>
      </Pressable>
      <Button
        variant="ghost"
        size="icon"
        icon={PinOff}
        label={unpinLabel}
        onPress={onUnpin}
      />
    </View>
  )
}
