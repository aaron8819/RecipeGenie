import type { Json } from "@/types/database"

export function readImportSource(value: Json | undefined) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.capturedAt !== "string" || !Number.isFinite(Date.parse(value.capturedAt))) return null
  if (value.format === "text" && typeof value.text === "string") {
    return { capturedAt: value.capturedAt, text: value.text }
  }
  if (value.format === "url" && typeof value.url === "string" && /^https?:\/\//i.test(value.url) &&
      value.extracted && typeof value.extracted === "object" && !Array.isArray(value.extracted)) {
    return { capturedAt: value.capturedAt, text: value.url + "\n" + JSON.stringify(value.extracted, null, 2) }
  }
  return null
}
