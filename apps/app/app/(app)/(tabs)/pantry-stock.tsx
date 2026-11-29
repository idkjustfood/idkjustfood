import { Plus, Refrigerator } from "lucide-react-native"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Pressable, Text, View } from "react-native"

import {
  EXPIRING_SOON_DAYS,
  daysUntilExpiry,
  expiryStatus,
  isValidDay,
  localDay,
  parseQuantity,
  searchPantryStock,
  sortPantryStock,
  type PantryStockItem,
  type UnitKey,
} from "@workspace/schemas"

import { ListGroup, ListRow } from "@/components/list-row"
import { OfflineBanner } from "@/components/offline-banner"
import { Screen } from "@/components/screen"
import { SpaceSwitcher } from "@/components/space-switcher"
import { EmptyState, ErrorState, LoadingState } from "@/components/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CheckboxBox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { SearchField } from "@/components/ui/search-field"
import { Sheet } from "@/components/ui/sheet"
import { UnitPicker } from "@/components/ui/unit-picker"
import { useAppState } from "@/lib/app-state"
import { formatAmount, formatDay } from "@/lib/format"
import { useHousehold } from "@/lib/households"
import { useIsWide } from "@/lib/layout"
import {
  useAddToPantry,
  usePantryStockActions,
  usePantryStockState,
} from "@/lib/pantry-stock"
import { inSpace } from "@/lib/space"

/** Pantry stock: the food at home, with expiry dates. Items that expire soon come first. */
export default function PantryStock() {
  const { t } = useTranslation("pantryStock")
  const wide = useIsWide()
  const { units } = useAppState()
  const { household, ready } = useHousehold()
  const { items: all, loaded, error, online, pending } = usePantryStockState()
  const actions = usePantryStockActions()
  const [addFromShopping, setAddFromShopping] = useAddToPantry()
  const [query, setQuery] = useState("")
  // "new" is the form for a new item, an item is the form for editing it.
  const [form, setForm] = useState<PantryStockItem | "new" | null>(null)

  const items = inSpace(all, household?.id ?? null)
  const shown = sortPantryStock(searchPantryStock(items, query))
  const today = localDay()

  return (
    <Screen
      title={t("title")}
      subtitle={
        household ? t("sharedWith", { name: household.name }) : t("ownItems")
      }
      narrow
      toolbar={
        <View className="gap-3">
          {!wide && <SpaceSwitcher />}
          {items.length > 0 && (
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder={t("search")}
            />
          )}
        </View>
      }
      actions={
        <Button
          size="header"
          icon={Plus}
          label={t("add")}
          onPress={() => setForm("new")}
        />
      }
    >
      <OfflineBanner online={online} pending={pending} />
      {!loaded && !error && <LoadingState label={t("loading")} rows={3} />}
      {!loaded && error && (
        <ErrorState
          title={t("loadError.title")}
          message={t("loadError.message")}
          onRetry={() => void actions.sync()}
        />
      )}
      {loaded && items.length === 0 && (
        <EmptyState
          icon={Refrigerator}
          title={t("empty.title")}
          message={t("empty.message")}
          action={t("add")}
          onAction={() => setForm("new")}
        />
      )}
      {loaded && items.length > 0 && shown.length === 0 && (
        <EmptyState
          icon={Refrigerator}
          title={t("noMatch.title")}
          message={t("noMatch.message")}
        />
      )}
      {shown.length > 0 && (
        <ListGroup>
          {shown.map((item) => {
            const status = expiryStatus(item.expiresOn, today)
            const days = daysUntilExpiry(item.expiresOn, today)
            const amount = formatAmount(item, 1, units)
            return (
              <ListRow
                key={item.id}
                icon={Refrigerator}
                title={item.name}
                detail={[
                  amount,
                  item.expiresOn
                    ? t("expires", { date: formatDay(item.expiresOn) })
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                right={
                  status === "expired" || status === "soon" ? (
                    <Badge
                      label={
                        status === "expired"
                          ? t("expired")
                          : days === 0
                            ? t("today")
                            : t("inDays", { count: days ?? 0 })
                      }
                      variant={status === "expired" ? "default" : "warning"}
                    />
                  ) : undefined
                }
                onPress={() => setForm(item)}
              />
            )
          })}
        </ListGroup>
      )}

      <Pressable
        role="checkbox"
        aria-checked={addFromShopping}
        accessibilityLabel={t("fromShopping")}
        onPress={() => setAddFromShopping(!addFromShopping)}
        className="min-h-12 flex-row items-center gap-3 py-2"
      >
        <CheckboxBox checked={addFromShopping} />
        <View className="flex-1">
          <Text className="text-base text-foreground">{t("fromShopping")}</Text>
          <Text className="text-sm text-muted-foreground">
            {t("fromShoppingHint")}
          </Text>
        </View>
      </Pressable>

      <ItemForm
        // A new key resets the fields each time the form opens for another item.
        key={form === null ? "closed" : form === "new" ? "new" : form.id}
        item={form === "new" || form === null ? null : form}
        open={form !== null}
        onClose={() => setForm(null)}
        householdName={household?.name}
        disabled={!ready}
        onSave={(fields) => {
          if (form && form !== "new") actions.edit(form.id, fields)
          else actions.add(fields, household?.id ?? null)
          setForm(null)
        }}
        onDelete={() => {
          if (form && form !== "new") actions.remove(form.id)
          setForm(null)
        }}
      />
    </Screen>
  )
}

type Fields = Pick<PantryStockItem, "name" | "quantity" | "unit" | "expiresOn">

function ItemForm({
  item,
  open,
  onClose,
  onSave,
  onDelete,
  householdName,
  disabled,
}: {
  item: PantryStockItem | null
  open: boolean
  onClose: () => void
  onSave: (fields: Fields) => void
  onDelete: () => void
  householdName?: string
  disabled: boolean
}) {
  const { t } = useTranslation("pantryStock")
  const [name, setName] = useState(item?.name ?? "")
  const [amount, setAmount] = useState(
    item?.quantity != null ? String(item.quantity) : ""
  )
  const [unit, setUnit] = useState<UnitKey | null>(item?.unit ?? null)
  const [expiresOn, setExpiresOn] = useState(item?.expiresOn ?? "")
  const [invalid, setInvalid] = useState<"amount" | "date" | null>(null)
  const trimmed = name.trim()

  const inDays = (days: number) => {
    const date = new Date()
    date.setDate(date.getDate() + days)
    setExpiresOn(localDay(date))
    setInvalid(null)
  }

  const save = () => {
    if (!trimmed || disabled) return
    const quantity = parseQuantity(amount)
    if (quantity === undefined) return setInvalid("amount")
    const date = expiresOn.trim()
    if (date && !isValidDay(date)) {
      return setInvalid("date")
    }
    onSave({
      name: trimmed,
      quantity,
      unit: quantity === null ? null : unit,
      expiresOn: date || null,
    })
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={item ? t("form.editTitle") : t("form.newTitle")}
    >
      <Input
        label={t("form.name")}
        value={name}
        onChangeText={setName}
        placeholder={t("form.placeholder")}
        maxLength={200}
        autoFocus={!item}
      />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Input
            label={t("form.amount")}
            value={amount}
            onChangeText={(text) => {
              setAmount(text)
              setInvalid(null)
            }}
            keyboardType="numbers-and-punctuation"
            maxLength={12}
          />
        </View>
        <View className="flex-1 justify-end">
          <UnitPicker
            label={t("form.unit")}
            value={unit}
            onChange={setUnit}
            className="h-11"
          />
        </View>
      </View>
      {invalid === "amount" && (
        <Text role="alert" className="text-sm text-destructive">
          {t("form.amountError")}
        </Text>
      )}
      <Input
        label={t("form.expiresOn")}
        value={expiresOn}
        onChangeText={(text) => {
          setExpiresOn(text)
          setInvalid(null)
        }}
        placeholder={t("form.datePlaceholder")}
        maxLength={10}
        keyboardType="numbers-and-punctuation"
      />
      {invalid === "date" && (
        <Text role="alert" className="text-sm text-destructive">
          {t("form.dateError")}
        </Text>
      )}
      <View className="flex-row flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          label={t("form.inDays", { count: EXPIRING_SOON_DAYS })}
          onPress={() => inDays(EXPIRING_SOON_DAYS)}
        />
        <Button
          variant="outline"
          size="sm"
          label={t("form.inDays", { count: 7 })}
          onPress={() => inDays(7)}
        />
        <Button
          variant="outline"
          size="sm"
          label={t("form.noDate")}
          onPress={() => {
            setExpiresOn("")
            setInvalid(null)
          }}
        />
      </View>
      {!item && (
        <Text className="text-sm text-muted-foreground">
          {householdName
            ? t("form.visibleHousehold", { name: householdName })
            : t("form.visiblePersonal")}
        </Text>
      )}
      <View className="flex-row gap-3">
        {item && (
          <Button
            variant="outline"
            label={t("form.delete")}
            className="flex-1"
            onPress={onDelete}
          />
        )}
        <Button
          label={item ? t("form.save") : t("form.create")}
          className="flex-1"
          disabled={!trimmed || disabled}
          onPress={save}
        />
      </View>
    </Sheet>
  )
}
