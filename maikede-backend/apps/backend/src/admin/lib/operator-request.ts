import Medusa from "@medusajs/js-sdk"

export const adminSdkClient = new Medusa({ baseUrl: "/", auth: { type: "session" } }).client

export function extractAdminStatus(error: unknown): number | undefined {
  const status = error && typeof error === "object" && "status" in error ? error.status : undefined
  return typeof status === "number" ? status : undefined
}

export function isAdminAccessDenied(error: unknown): boolean {
  const status = extractAdminStatus(error)
  return status === 401 || status === 403
}

export function formatAdminDate(value: string | null | undefined): string {
  if (!value) return "—"
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? "Unavailable" : parsed.toLocaleString()
}

export function isSafeClientSiteOpUrl(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return false
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//")
  try {
    const parsed = new URL(trimmed)
    return (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}
