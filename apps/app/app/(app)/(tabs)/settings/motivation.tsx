import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Switch, Text, View } from "react-native"

import { ListGroup, ListRow } from "@/components/list-row"
import { Screen } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/sheet"
import { useAppState } from "@/lib/app-state"
import { useMotivation, useSaveMotivation } from "@/lib/gamification"
import { useHouseholds } from "@/lib/households"

/**
 * Switches Motivation on or off, and chooses the households the person takes part in. Off by
 * default. Switching it on asks which households take part, so nobody ends up in a household's
 * challenges by accident.
 */
export default function MotivationSettings() {
  const { t } = useTranslation("motivation")
  const { demo } = useAppState()
  const { on, summary } = useMotivation()
  const { households } = useHouseholds()
  const save = useSaveMotivation()
  const [choosing, setChoosing] = useState(false)
  const [picked, setPicked] = useState<string[]>([])

  const chosen = summary?.householdIds ?? []
  const toggleOn = (value: boolean) => {
    if (!value) return save.mutate({ enabled: false })
    // With households, ask where to take part first. Without, there is nothing to ask.
    if (households.length === 0) return save.mutate({ enabled: true, householdIds: [] })
    setPicked(chosen)
    setChoosing(true)
  }
  const toggleHousehold = (id: string, part: boolean) =>
    save.mutate({
      enabled: true,
      householdIds: part ? [...new Set([...chosen, id])] : chosen.filter((x) => x !== id),
    })

  return (
    <Screen
      title={t("settings.title")}
      subtitle={t("settings.subtitle")}
      back="/settings"
      narrow
    >
      {demo ? (
        <Text className="text-base text-muted-foreground">{t("settings.demo")}</Text>
      ) : (
        <>
          <ListGroup>
            <ListRow
              title={t("settings.switch")}
              detail={t("settings.switchHint")}
              right={
                <Switch
                  accessibilityLabel={t("settings.switch")}
                  value={on}
                  disabled={save.isPending}
                  onValueChange={toggleOn}
                />
              }
            />
          </ListGroup>
          <Text className="px-1 text-sm text-muted-foreground">
            {t("settings.offNote")}
          </Text>

          {on && (
            <ListGroup title={t("settings.households")}>
              {households.length === 0 ? (
                <ListRow title={t("settings.noHouseholds")} />
              ) : (
                households.map((household) => (
                  <ListRow
                    key={household.id}
                    title={t("settings.takePart", { name: household.name })}
                    right={
                      <Switch
                        accessibilityLabel={t("settings.takePart", {
                          name: household.name,
                        })}
                        value={chosen.includes(household.id)}
                        disabled={save.isPending}
                        onValueChange={(value) =>
                          toggleHousehold(household.id, value)
                        }
                      />
                    }
                  />
                ))
              )}
            </ListGroup>
          )}
          {on && households.length > 0 && (
            <Text className="px-1 text-sm text-muted-foreground">
              {t("settings.householdsHint")}
            </Text>
          )}
          {save.isError && (
            <Text className="px-1 text-sm text-destructive">{t("errors.save")}</Text>
          )}
        </>
      )}

      <Sheet
        open={choosing}
        onClose={() => setChoosing(false)}
        title={t("settings.chooseTitle")}
      >
        <Text className="text-base text-foreground">{t("settings.chooseMessage")}</Text>
        <ListGroup>
          {households.map((household) => (
            <ListRow
              key={household.id}
              title={t("settings.takePart", { name: household.name })}
              right={
                <Switch
                  accessibilityLabel={t("settings.takePart", {
                    name: household.name,
                  })}
                  value={picked.includes(household.id)}
                  onValueChange={(value) =>
                    setPicked((now) =>
                      value
                        ? [...new Set([...now, household.id])]
                        : now.filter((x) => x !== household.id)
                    )
                  }
                />
              }
            />
          ))}
        </ListGroup>
        <View className="flex-row gap-3">
          <Button
            variant="outline"
            label={t("settings.cancel")}
            className="flex-1"
            onPress={() => setChoosing(false)}
          />
          <Button
            label={t("settings.turnOn")}
            className="flex-1"
            disabled={save.isPending}
            onPress={() =>
              save.mutate(
                { enabled: true, householdIds: picked },
                { onSuccess: () => setChoosing(false) }
              )
            }
          />
        </View>
      </Sheet>
    </Screen>
  )
}
