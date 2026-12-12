import {
  filterActiveSiteOps,
  isSafeSiteOpUrl,
  parseIsoTimestamp,
  validateSiteOpCreate,
  validateSiteOpUpdate,
} from "../site-ops-contract"
import { GET as getAdminSiteOps, POST as postAdminSiteOps } from "../../api/admin/site-ops/route"
import { DELETE as deleteAdminSiteOp, POST as updateAdminSiteOp } from "../../api/admin/site-ops/[id]/route"
import { GET as getStoreSiteOps } from "../../api/store/site-ops/route"
import { readSiteOps, writeSiteOps } from "../../api/admin/site-ops/permission"
import { SITE_OPS_MODULE } from "../../modules/site-ops"

describe("site-ops contract, schedule filtering and route permissions", () => {
  it("accepts safe relative paths and https URLs while rejecting XSS, http and open-redirect vectors", () => {
    expect(isSafeSiteOpUrl("/categories/umbrellas", 512)).toBe(true)
    expect(isSafeSiteOpUrl("https://cdn.example.com/banner.webp", 512)).toBe(true)
    for (const unsafe of [
      "javascript:alert(1)",
      "data:text/html;base64,PHNjcmlwdD4=",
      "http://insecure.example.com/banner.png",
      "//evil.example.com/phish",
      "/path\\with\\backslash",
      "https://user:pass@example.com/img.png",
      "relative-without-slash",
      "/control\u0000char",
      "/../admin",
      "/path with spaces",
      "/bidi\u202eoverride",
    ]) {
      expect(isSafeSiteOpUrl(unsafe, 512)).toBe(false)
    }
  })

  it("validates ISO-8601 calendar dates, schedule ordering and partial updates", () => {
    expect(parseIsoTimestamp("2026-02-31T00:00:00Z")).toBe("invalid")
    expect(parseIsoTimestamp("2025-02-29T00:00:00Z")).toBe("invalid")
    expect(parseIsoTimestamp("2024-02-29T00:00:00Z")).toBeInstanceOf(Date)
    expect(parseIsoTimestamp("2026-12-12T00:00:00-00:00")).toBe("invalid")
    expect(parseIsoTimestamp("2026-12-12T00:00:00+24:00")).toBe("invalid")
    expect(parseIsoTimestamp("2026-12-12 00:00:00")).toBe("invalid")
    expect(parseIsoTimestamp("2026-12-12T08:00:00+08:00")).toBeInstanceOf(Date)

    const valid = validateSiteOpCreate({
      type: "banner",
      title_en: "  Winter   Rain Gear ",
      title_zh: "冬季晴雨专场",
      link_url: "/store",
      start_at: "2026-12-12T00:00:00Z",
      end_at: "2026-12-20T00:00:00Z",
      sort_order: 2,
    })
    expect("value" in valid).toBe(true)
    if ("value" in valid) {
      expect(valid.value.title_en).toBe("Winter Rain Gear")
      expect(valid.value.is_active).toBe(true)
    }

    expect("error" in validateSiteOpCreate({
      type: "banner",
      title_en: "Inverted window",
      start_at: "2026-12-20T00:00:00Z",
      end_at: "2026-12-12T00:00:00Z",
    })).toBe(true)

    expect("error" in validateSiteOpCreate({
      type: "category_rec",
      title_en: "Missing category target",
    })).toBe(true)

    const existing = {
      id: "sops_01JTEST",
      type: "banner",
      title_en: "Existing",
      start_at: "2026-12-10T00:00:00Z",
      end_at: "2026-12-15T00:00:00Z",
      is_active: true,
      sort_order: 1,
    }
    expect("error" in validateSiteOpUpdate(existing, {
      start_at: "2026-12-16T00:00:00Z",
    })).toBe(true)
    expect("value" in validateSiteOpUpdate(existing, {
      is_active: false,
    })).toBe(true)
  })

  it("filters active items strictly across start_at <= now < end_at and manual offline flag", () => {
    const tStart = Date.parse("2026-12-12T10:00:00Z")
    const tEnd = Date.parse("2026-12-12T12:00:00Z")
    const rows = [
      {
        id: "sops_b",
        type: "banner",
        title_en: "Scheduled B",
        start_at: "2026-12-12T10:00:00Z",
        end_at: "2026-12-12T12:00:00Z",
        is_active: true,
        sort_order: 2,
      },
      {
        id: "sops_a",
        type: "banner",
        title_en: "Scheduled A",
        start_at: "2026-12-12T10:00:00Z",
        end_at: "2026-12-12T12:00:00Z",
        is_active: true,
        sort_order: 1,
      },
      {
        id: "sops_offline",
        type: "banner",
        title_en: "Offline",
        is_active: false,
        sort_order: 0,
      },
    ]

    expect(filterActiveSiteOps(rows, tStart - 1)).toEqual([])
    expect(filterActiveSiteOps(rows, tStart).map((item) => item.id)).toEqual(["sops_a", "sops_b"])
    expect(filterActiveSiteOps(rows, tEnd - 1).map((item) => item.id)).toEqual(["sops_a", "sops_b"])
    expect(filterActiveSiteOps(rows, tEnd)).toEqual([])
  })

  it("enforces operator permissions and executes admin/store site-ops routes with no-store headers", async () => {
    const readBackup = process.env.SITE_OPS_OPERATOR_READ_IDS
    const writeBackup = process.env.SITE_OPS_OPERATOR_WRITE_IDS
    try {
      delete process.env.SITE_OPS_OPERATOR_READ_IDS
      delete process.env.SITE_OPS_OPERATOR_WRITE_IDS

      const runGuard = async (guard: any, actorId: string, actorType = "user") => {
        let allowed = false
        let errorPassed: unknown
        await guard(
          {
            auth_context: { actor_type: actorType, actor_id: actorId, auth_identity_id: "auth_1" },
          },
          {},
          (err?: unknown) => {
            if (err) errorPassed = err
            else allowed = true
          }
        )
        if (errorPassed) throw errorPassed
        return allowed
      }

      await expect(runGuard(readSiteOps, "user_reader", "customer")).rejects.toThrow(/signed-in admin user/)
      await expect(runGuard(readSiteOps, "user_reader")).rejects.toThrow(/permission is required/)
      process.env.SITE_OPS_OPERATOR_READ_IDS = "user_reader,user_writer"
      process.env.SITE_OPS_OPERATOR_WRITE_IDS = "user_writer"
      expect(await runGuard(readSiteOps, "user_reader")).toBe(true)
      await expect(runGuard(writeSiteOps, "user_reader")).rejects.toThrow(/permission is required/)
      expect(await runGuard(writeSiteOps, "user_writer")).toBe(true)
    } finally {
      if (readBackup === undefined) delete process.env.SITE_OPS_OPERATOR_READ_IDS
      else process.env.SITE_OPS_OPERATOR_READ_IDS = readBackup
      if (writeBackup === undefined) delete process.env.SITE_OPS_OPERATOR_WRITE_IDS
      else process.env.SITE_OPS_OPERATOR_WRITE_IDS = writeBackup
    }

    const db = new Map<string, any>()
    let seq = 0
    const scope = {
      resolve: (key: string) => {
        expect(key).toBe(SITE_OPS_MODULE)
        return {
          listAndCountSiteOpItems: async () => [[...db.values()], db.size],
          listSiteOpItems: async (filter: { id?: string; is_active?: boolean; type?: string }) =>
            [...db.values()].filter((row) =>
              (filter.id === undefined || row.id === filter.id) &&
              (filter.is_active === undefined || row.is_active === filter.is_active) &&
              (filter.type === undefined || row.type === filter.type)
            ),
          createSiteOpItems: async (data: any) => {
            const item = { id: `sops_01JITEM${++seq}`, ...data }
            db.set(item.id, item)
            return item
          },
          updateSiteOpItems: async (data: any) => {
            const next = { ...db.get(data.id), ...data }
            db.set(data.id, next)
            return next
          },
          deleteSiteOpItems: async (id: string) => {
            db.delete(id)
          },
        }
      },
    }

    const mockRes = () => {
      const headers: Record<string, string> = {}
      let code = 200
      let payload: any = null
      return {
        headers,
        getCode: () => code,
        getPayload: () => payload,
        setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v },
        status(c: number) { code = c; return this },
        json(p: any) { payload = p; return this },
      }
    }

    const createRes = mockRes()
    await postAdminSiteOps({
      body: {
        type: "topic",
        title_en: "Umbrella Craftsmanship",
        title_zh: "制伞工艺专题",
        link_url: "/store",
      },
      scope,
    } as never, createRes as never)
    expect(createRes.getCode()).toBe(201)
    expect(createRes.headers["cache-control"]).toBe("no-store")
    const createdId = createRes.getPayload().site_op.id

    const storeRes1 = mockRes()
    await getStoreSiteOps({ query: {}, scope } as never, storeRes1 as never)
    expect(storeRes1.getPayload().count).toBe(1)

    const updateRes = mockRes()
    await updateAdminSiteOp({
      params: { id: createdId },
      body: { is_active: false },
      scope,
    } as never, updateRes as never)
    expect(updateRes.getPayload().site_op.is_active).toBe(false)

    const storeRes2 = mockRes()
    await getStoreSiteOps({ query: {}, scope } as never, storeRes2 as never)
    expect(storeRes2.getPayload().count).toBe(0)

    const listRes = mockRes()
    await getAdminSiteOps({ query: { limit: "10", offset: "0" }, scope } as never, listRes as never)
    expect(listRes.getPayload().count).toBe(1)

    const delRes = mockRes()
    await deleteAdminSiteOp({ params: { id: createdId }, scope } as never, delRes as never)
    expect(delRes.getPayload()).toEqual({ id: createdId, deleted: true })
  })
})
