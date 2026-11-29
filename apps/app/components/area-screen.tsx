import { router, type Href } from "expo-router"
import { Blocks, Pin } from "lucide-react-native"
import { useTranslation } from "react-i18next"
import { Text, View } from "react-native"

import { AreaSettingsButton } from "@/components/area-settings-button"
import { FoodSettingsSheet } from "@/components/food-settings-sheet"
import { ListGroup, ListRow } from "@/components/list-row"
import { ModuleCard } from "@/components/module-card"
import { Screen } from "@/components/screen"
import { MoneySettingsButton } from "@/components/money-settings-button"
import { SpaceSwitcher } from "@/components/space-switcher"
import { EmptyState } from "@/components/states"
import { Button } from "@/components/ui/button"
import { useAppState } from "@/lib/app-state"
import { highlightCount, hubSections } from "@/lib/area-hub"
import { useIsWide } from "@/lib/layout"
import { moduleIcon } from "@/lib/module-icons"
import { useTodayItems } from "@/lib/use-today"
import {
  type AppModule,
  type ModuleArea,
  type ModuleGroup,
} from "@/lib/modules"

const groupOrder: (ModuleGroup | undefined)[] = [undefined, "family"]

/** The settings button of an area, for the areas that have settings. */
function AreaSettings({ area }: { area: ModuleArea }) {
  if (area === "money") return <MoneySettingsButton />
  if (area === "food")
    return (
      <AreaSettingsButton>
        {(sheet) => <FoodSettingsSheet {...sheet} />}
      </AreaSettingsButton>
    )
  return null
}

/**
 * The hub of an area (Life, Home, Food, Money, More): the pinned modules on top as cards with a
 * short highlight, and the other enabled modules as a list. Without pins it is just the list.
 */
export function AreaScreen({ area }: { area: ModuleArea }) {
  const { t } = useTranslation("modules")
  const wide = useIsWide()
  const { disabledModules, pinnedModules, togglePinned } = useAppState()
  const { items: todayItems } = useTodayItems()
  const sections = hubSections(area, disabledModules, pinnedModules)
  const empty = sections.pinned.length + sections.rest.length === 0

  const open = (module: AppModule) => router.push(module.route as Href)
  const description = (module: AppModule) =>
    module.built
      ? t(`${module.id}.description`)
      : `${t("comingSoon")} · ${t(`${module.id}.description`)}`

  const row = (module: AppModule) => (
    <ListRow
      key={module.id}
      icon={moduleIcon(module.id)}
      title={t(`${module.id}.name`)}
      detail={description(module)}
      onPress={() => open(module)}
      right={
        <Button
          variant="ghost"
          size="icon"
          icon={Pin}
          label={t("area.pin", { name: t(`${module.id}.name`) })}
          onPress={() => togglePinned(module.id)}
        />
      }
    />
  )

  const card = (module: AppModule) => {
    const count = highlightCount(module, todayItems)
    const name = t(`${module.id}.name`)
    return (
      <View key={module.id} className={wide ? "w-[48%] grow" : "w-full"}>
        <ModuleCard
          id={module.id}
          title={name}
          detail={
            count === null
              ? description(module)
              : t(`${module.id}.highlight`, { count })
          }
          highlighted={count !== null}
          unpinLabel={t("area.unpin", { name })}
          onPress={() => open(module)}
          onUnpin={() => togglePinned(module.id)}
        />
      </View>
    )
  }

  const hasPins = sections.pinned.length > 0
  return (
    <Screen
      title={t(`areas.${area}`)}
      subtitle={t(`areaSubtitles.${area}`)}
      actions={<AreaSettings area={area} />}
      toolbar={!wide ? <SpaceSwitcher /> : undefined}
      narrow
    >
      {empty ? (
        <EmptyState
          icon={Blocks}
          title={t("area.emptyTitle")}
          message={t("area.emptyMessage")}
          action={t("area.manage")}
          onAction={() => router.push("/settings/modules")}
        />
      ) : (
        <>
          {hasPins && (
            <View className="gap-2">
              <Text className="px-1 text-sm font-medium uppercase tracking-wide text-muted-foreground">
                {t("area.pinned")}
              </Text>
              <View className="flex-row flex-wrap gap-3">
                {sections.pinned.map(card)}
              </View>
            </View>
          )}
          {hasPins && sections.rest.length > 0 && (
            <Text className="px-1 text-sm font-medium uppercase tracking-wide text-muted-foreground">
              {t("area.all")}
            </Text>
          )}
          {groupOrder.map((group) => {
            const inGroup = sections.rest.filter((m) => m.group === group)
            if (inGroup.length === 0) return null
            return (
              <ListGroup
                key={group ?? "main"}
                title={group ? t(`groups.${group}`) : undefined}
              >
                {inGroup.map(row)}
              </ListGroup>
            )
          })}
        </>
      )}
    </Screen>
  )
}
