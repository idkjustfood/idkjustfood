import * as ImagePicker from "expo-image-picker"
import { Redirect, router, useLocalSearchParams } from "expo-router"
import { Camera, ImagePlus } from "lucide-react-native"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Image, Pressable, Text, View } from "react-native"

import { Screen } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Chip } from "@/components/ui/chip"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import {
  addMethods,
  checkLink,
  isAddMethod,
  type AddMethod,
} from "@/lib/add-methods"
import type { PickedImage } from "@/lib/api/client"
import { useAppState } from "@/lib/app-state"
import {
  extractionErrorMessage,
  useStartExtraction,
  type ExtractionRequest,
} from "@/lib/extractions"

/** Sample links for trying the clickable prototype (demo mode only). */
const samples: Partial<Record<AddMethod, { good: string; bad: string }>> = {
  video: {
    good: "https://www.instagram.com/reel/example4",
    bad: "https://vimeo.com/123",
  },
  website: {
    good: "https://example-kitchen.com/salmon-traybake",
    bad: "not a link",
  },
}

export default function AddInput() {
  // `link` is filled in when a link was shared into the app (see `lib/shared-link.ts`).
  const params = useLocalSearchParams<{
    method: string
    link?: string | string[]
    text?: string | string[]
  }>()
  // A search parameter can be a list when it is repeated: use the first.
  const first = (value?: string | string[]) =>
    Array.isArray(value) ? value[0] : value
  const { method } = params
  if (!isAddMethod(method)) return <Redirect href="/add" />
  const link = first(params.link)
  const text = first(params.text)
  return (
    <AddForm
      key={`${link}|${text}`}
      method={method}
      initialLink={link}
      initialText={text}
    />
  )
}

function pickedImage(asset: ImagePicker.ImagePickerAsset): PickedImage {
  const mimeType = asset.mimeType ?? "image/jpeg"
  return {
    uri: asset.uri,
    mimeType,
    name: asset.fileName ?? `recipe.${mimeType.split("/")[1] ?? "jpg"}`,
    file: asset.file,
  }
}

function AddForm({
  method,
  initialLink,
  initialText,
}: {
  method: AddMethod
  initialLink?: string
  initialText?: string
}) {
  const { t } = useTranslation()
  const info = addMethods[method]
  const { demo } = useAppState()
  const start = useStartExtraction()
  const [link, setLink] = useState(initialLink ?? "")
  const [text, setText] = useState(initialText ?? "")
  const [photo, setPhoto] = useState<PickedImage | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const isLink = method === "video" || method === "website"
  const ready = isLink
    ? link.trim() !== ""
    : method === "text"
      ? text.trim() !== ""
      : photo !== null

  async function choosePhoto(source: "camera" | "library") {
    setProblem(null)
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted) {
          return setProblem(t("add:form.cameraDenied"))
        }
      }
      // A quality below 1 also turns iPhone HEIC photos into JPEG, which the server reads.
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        quality: 0.8,
      }
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options)
      const asset = result.canceled ? undefined : result.assets[0]
      if (asset) setPhoto(pickedImage(asset))
    } catch {
      setProblem(t("add:form.photoFailed"))
    }
  }

  function submit() {
    if (!ready || start.isPending) return
    if (isLink) {
      const issue = checkLink(method, link)
      if (issue === "invalid")
        return setProblem(t("add:form.invalidLink"))
      if (issue === "unsupported") {
        return router.push({
          pathname: "/add/error",
          params: { reason: "unsupported", link },
        })
      }
    }
    setProblem(null)

    const request: ExtractionRequest = isLink
      ? { type: "link", url: link }
      : method === "text"
        ? { type: "text", text }
        : { type: "photo", photo: photo! }

    start.mutate(request, {
      onSuccess: (job) =>
        router.push({
          pathname: "/add/progress",
          params: { method, job: job.id },
        }),
      onError: (error) => {
        if ("code" in error && error.code === "unsupported_link") {
          router.push({
            pathname: "/add/error",
            params: {
              reason: "unsupported",
              link: isLink ? link : undefined,
              code: error.code,
            },
          })
        } else {
          setProblem(extractionErrorMessage(error))
        }
      },
    })
  }

  const sample = demo ? samples[method] : undefined

  return (
    <Screen
      title={t(info.titleKey)}
      subtitle={t(info.descriptionKey)}
      back="/add"
      narrow
      footer={
        <View className="gap-3">
          {problem && method !== "video" && method !== "website" && (
            <Text role="alert" className="text-sm text-destructive">
              {problem}
            </Text>
          )}
          <Button
            label={start.isPending ? t("add:form.sending") : t("add:form.getRecipe")}
            disabled={!ready || start.isPending}
            onPress={submit}
          />
        </View>
      }
    >
      {isLink && (
        <View className="gap-3">
          <Input
            label={
              method === "video"
                ? t("add:form.videoLabel")
                : t("add:form.websiteLabel")
            }
            value={link}
            onChangeText={(value) => {
              setLink(value)
              setProblem(null)
            }}
            placeholder="https://"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onSubmitEditing={submit}
          />
          {problem && (
            <Text role="alert" className="text-sm text-destructive">
              {problem}
            </Text>
          )}
          {sample && (
            <View className="gap-2">
              <Text className="text-sm text-muted-foreground">
                {t("add:form.sampleIntro")}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                <Chip
                  label={t("add:form.sampleGood")}
                  onPress={() => setLink(sample.good)}
                />
                <Chip
                  label={
                    method === "video"
                      ? t("add:form.sampleUnsupported")
                      : t("add:form.sampleBroken")
                  }
                  onPress={() => setLink(sample.bad)}
                />
              </View>
            </View>
          )}
        </View>
      )}

      {method === "text" && (
        <Input
          label={t("add:form.textLabel")}
          value={text}
          onChangeText={(value) => {
            setText(value)
            setProblem(null)
          }}
          multiline
          textAlignVertical="top"
          className="h-64 py-3"
          placeholder={t("add:form.textPlaceholder")}
        />
      )}

      {method === "photo" &&
        (photo ? (
          <Card className="gap-3 p-4">
            <Image
              source={{ uri: photo.uri }}
              accessibilityLabel={t("add:form.photoChosen")}
              resizeMode="contain"
              className="h-56 w-full rounded-md bg-muted"
            />
            <Button
              variant="outline"
              label={t("add:form.photoChange")}
              onPress={() => setPhoto(null)}
            />
          </Card>
        ) : (
          <View className="gap-3 md:flex-row">
            <PhotoOption
              icon={Camera}
              label={t("add:form.takePhoto")}
              onPress={() => void choosePhoto("camera")}
            />
            <PhotoOption
              icon={ImagePlus}
              label={t("add:form.chooseLibrary")}
              onPress={() => void choosePhoto("library")}
            />
          </View>
        ))}
    </Screen>
  )
}

function PhotoOption({
  icon,
  label,
  onPress,
}: {
  icon: typeof Camera
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      role="button"
      onPress={onPress}
      className="h-40 flex-1 items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border active:bg-accent web:hover:bg-accent"
    >
      <Icon as={icon} size={32} className="text-primary" />
      <Text className="text-base font-medium text-foreground">{label}</Text>
    </Pressable>
  )
}
