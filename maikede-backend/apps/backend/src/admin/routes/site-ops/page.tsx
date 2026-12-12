import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Label, Table, Text } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import {
  adminSdkClient,
  extractAdminStatus,
  formatAdminDate,
  isAdminAccessDenied,
  isSafeClientSiteOpUrl,
} from "../../lib/operator-request"

type SiteOpType = "banner" | "category_rec" | "topic"

type AdminSiteOp = {
  id: string
  type: SiteOpType
  title_en: string | null
  title_zh: string | null
  subtitle_en: string | null
  subtitle_zh: string | null
  image_url: string | null
  link_url: string | null
  category_handle: string | null
  start_at: string | null
  end_at: string | null
  is_active: boolean
  sort_order: number
}

type SiteOpsListResponse = {
  site_ops: AdminSiteOp[]
  count: number
}

const endpoint = "/admin/site-ops"

const SiteOpsPage = () => {
  const [items, setItems] = useState<AdminSiteOp[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [formAlert, setFormAlert] = useState<string | null>(null)

  const [type, setType] = useState<SiteOpType>("banner")
  const [titleEn, setTitleEn] = useState("")
  const [titleZh, setTitleZh] = useState("")
  const [subtitleEn, setSubtitleEn] = useState("")
  const [subtitleZh, setSubtitleZh] = useState("")
  const [linkUrl, setLinkUrl] = useState("")
  const [imageUrl, setImageUrl] = useState("")
  const [categoryHandle, setCategoryHandle] = useState("")
  const [startAt, setStartAt] = useState("")
  const [endAt, setEndAt] = useState("")
  const [sortOrder, setSortOrder] = useState("0")

  const listEpoch = useRef(0)
  const accessEpoch = useRef(0)
  const actionActive = useRef(false)
  const readDenied = useRef(false)

  const denyRead = useCallback(() => {
    listEpoch.current += 1
    accessEpoch.current += 1
    readDenied.current = true
    setItems([])
    setFormAlert(null)
    setLoading(false)
    setListError("Your session or permissions do not allow reading site placements.")
  }, [])

  const loadPlacements = useCallback(async () => {
    const version = ++listEpoch.current
    setLoading(true)
    try {
      const response = await adminSdkClient.fetch<SiteOpsListResponse>(endpoint, {
        query: { limit: "50", offset: "0" },
      })
      if (version !== listEpoch.current) return
      readDenied.current = false
      setItems(response.site_ops)
      setListError(null)
    } catch (error) {
      if (version !== listEpoch.current) return
      if (isAdminAccessDenied(error)) {
        denyRead()
      } else {
        setListError("Site placements could not be loaded. Refresh to try again.")
      }
    } finally {
      if (version === listEpoch.current) setLoading(false)
    }
  }, [denyRead])

  useEffect(() => {
    void loadPlacements()
  }, [loadPlacements])

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (actionActive.current || readDenied.current) return
    setFormAlert(null)
    if (!titleEn.trim() && !titleZh.trim()) {
      setFormAlert("Provide at least an English or Chinese title.")
      return
    }
    if (!isSafeClientSiteOpUrl(linkUrl, 512) || !isSafeClientSiteOpUrl(imageUrl, 1024)) {
      setFormAlert("URLs must start with / or https://.")
      return
    }
    const trimmedOrder = sortOrder.trim()
    if (!/^-?(?:0|[1-9]\d{0,4})$/.test(trimmedOrder)) {
      setFormAlert("Sort order must be an integer between -10000 and 10000.")
      return
    }
    const parsedOrder = Number(trimmedOrder)
    if (!Number.isSafeInteger(parsedOrder) || parsedOrder < -10000 || parsedOrder > 10000) {
      setFormAlert("Sort order must be an integer between -10000 and 10000.")
      return
    }
    actionActive.current = true
    setBusy(true)
    const epochAtStart = accessEpoch.current
    try {
      await adminSdkClient.fetch(endpoint, {
        method: "POST",
        body: {
          type,
          title_en: titleEn.trim() || null,
          title_zh: titleZh.trim() || null,
          subtitle_en: subtitleEn.trim() || null,
          subtitle_zh: subtitleZh.trim() || null,
          link_url: linkUrl.trim() || null,
          image_url: imageUrl.trim() || null,
          category_handle: categoryHandle.trim() || null,
          start_at: startAt.trim() || null,
          end_at: endAt.trim() || null,
          is_active: true,
          sort_order: parsedOrder,
        },
      })
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      setTitleEn("")
      setTitleZh("")
      setSubtitleEn("")
      setSubtitleZh("")
      setLinkUrl("")
      setImageUrl("")
      setCategoryHandle("")
      setStartAt("")
      setEndAt("")
      setSortOrder("0")
      await loadPlacements()
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
      } else if (status === 403) {
        setFormAlert("Your permissions do not allow creating site placements.")
      } else {
        setFormAlert("Check schedule timestamps (UTC ISO-8601) and placement fields.")
      }
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  const toggleActive = async (item: AdminSiteOp) => {
    if (actionActive.current || readDenied.current) return
    actionActive.current = true
    setBusy(true)
    setFormAlert(null)
    const epochAtStart = accessEpoch.current
    try {
      await adminSdkClient.fetch(`${endpoint}/${item.id}`, {
        method: "POST",
        body: { is_active: !item.is_active },
      })
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      await loadPlacements()
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
      } else {
        setFormAlert(
          status === 403
            ? "Your permissions do not allow updating site placements."
            : "Could not update placement state."
        )
      }
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  const removePlacement = async (item: AdminSiteOp) => {
    if (actionActive.current || readDenied.current) return
    actionActive.current = true
    setBusy(true)
    setFormAlert(null)
    const epochAtStart = accessEpoch.current
    try {
      await adminSdkClient.fetch(`${endpoint}/${item.id}`, {
        method: "DELETE",
      })
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      await loadPlacements()
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
      } else {
        setFormAlert(
          status === 403
            ? "Your permissions do not allow deleting site placements."
            : "Could not delete placement."
        )
      }
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <Container className="flex flex-col gap-4 p-6">
        <Heading level="h1">Site Placements</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Manage scheduled homepage banners, category recommendations, and topic blocks in UTC.
        </Text>
        {formAlert && (
          <Text role="alert" size="small">
            {formAlert}
          </Text>
        )}
        <form onSubmit={(event) => void submitCreate(event)} className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-type">Placement type</Label>
            <select
              id="site-op-type"
              className="rounded border px-2 py-1.5 text-sm"
              value={type}
              onChange={(event) => setType(event.target.value as SiteOpType)}
            >
              <option value="banner">Banner</option>
              <option value="category_rec">Category recommendation</option>
              <option value="topic">Topic</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-sort">Sort order</Label>
            <Input
              id="site-op-sort"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-title-en">Title (EN)</Label>
            <Input
              id="site-op-title-en"
              value={titleEn}
              onChange={(event) => setTitleEn(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-title-zh">Title (ZH)</Label>
            <Input
              id="site-op-title-zh"
              value={titleZh}
              onChange={(event) => setTitleZh(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-subtitle-en">Subtitle (EN)</Label>
            <Input
              id="site-op-subtitle-en"
              value={subtitleEn}
              onChange={(event) => setSubtitleEn(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-subtitle-zh">Subtitle (ZH)</Label>
            <Input
              id="site-op-subtitle-zh"
              value={subtitleZh}
              onChange={(event) => setSubtitleZh(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-link">Link URL (/path or https://)</Label>
            <Input
              id="site-op-link"
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-image">Image URL (/path or https://)</Label>
            <Input
              id="site-op-image"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-category">Category handle</Label>
            <Input
              id="site-op-category"
              value={categoryHandle}
              onChange={(event) => setCategoryHandle(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-start">Start UTC (ISO-8601)</Label>
            <Input
              id="site-op-start"
              placeholder="2026-12-12T00:00:00Z"
              value={startAt}
              onChange={(event) => setStartAt(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="site-op-end">End UTC (ISO-8601)</Label>
            <Input
              id="site-op-end"
              placeholder="2026-12-20T00:00:00Z"
              value={endAt}
              onChange={(event) => setEndAt(event.target.value)}
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={busy}>
              Create placement
            </Button>
          </div>
        </form>
      </Container>

      <Container className="flex flex-col gap-4 p-6">
        <div className="flex items-center justify-between">
          <Heading level="h2">Configured placements</Heading>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => void loadPlacements()}>
            Refresh list
          </Button>
        </div>

        {listError && (
          <Text role="alert" size="small">
            {listError}
          </Text>
        )}
        {loading && (
          <Text role="status" size="small">
            Loading site placements…
          </Text>
        )}
        {!loading && !listError && items.length === 0 && (
          <Text size="small">No site placements configured.</Text>
        )}

        {items.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Type</Table.HeaderCell>
                  <Table.HeaderCell>Title</Table.HeaderCell>
                  <Table.HeaderCell>Window</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell>Actions</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {items.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell>{item.type}</Table.Cell>
                    <Table.Cell>{item.title_en || item.title_zh || item.id}</Table.Cell>
                    <Table.Cell>
                      {formatAdminDate(item.start_at)} → {formatAdminDate(item.end_at)}
                    </Table.Cell>
                    <Table.Cell>
                      <Badge color={item.is_active ? "green" : "grey"}>
                        {item.is_active ? "Active" : "Offline"}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex items-center gap-2">
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={busy}
                          aria-label={`Toggle placement ${item.id}`}
                          onClick={() => void toggleActive(item)}
                        >
                          {item.is_active ? "Take offline" : "Activate"}
                        </Button>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={busy}
                          aria-label={`Delete placement ${item.id}`}
                          onClick={() => void removePlacement(item)}
                        >
                          Delete
                        </Button>
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>
        )}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Site Placements",
  permissions: ["store:read"],
})

export default SiteOpsPage
