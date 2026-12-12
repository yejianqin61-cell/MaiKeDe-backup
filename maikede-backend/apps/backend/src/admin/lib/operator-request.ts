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

const UNSAFE_CLIENT_URL_RE = /[\s\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\\]/

export function isSafeClientSiteOpUrl(value: string, maxLength = 512): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (trimmed.length > maxLength || UNSAFE_CLIENT_URL_RE.test(trimmed)) return false
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) return false
    const pathPart = trimmed.split(/[?#]/)[0]
    return !/(?:^|\/)\.\.(?:\/|$)/.test(pathPart)
  }
  try {
    const parsed = new URL(trimmed)
    return (
      parsed.protocol === "https:" &&
      Boolean(parsed.hostname) &&
      !parsed.hostname.endsWith(".") &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}
