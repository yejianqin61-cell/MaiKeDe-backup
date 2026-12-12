import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Label, Table, Text } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import {
  adminSdkClient,
  extractAdminStatus,
  isAdminAccessDenied,
} from "../../lib/operator-request"

type MemberPolicy = {
  require_company_for_enterprise: boolean
  require_company_for_all: boolean
  require_sales_domain: boolean
  require_purchase_purpose: boolean
  require_phone: boolean
  privacy_policy_version: string
}

type AdminCustomerRow = {
  id: string
  email: string
  account_type: string
  company_name: string | null
  sales_domain: string | null
  purchase_purpose: string | null
  tags: string[]
}

type AdminCouponRow = {
  id: string
  code: string
  kind: "threshold_fixed" | "percentage" | "new_customer"
  currency_code: string | null
  min_subtotal_minor: number
  value_minor: number
  percentage_bps: number
  total_limit: number
  redeemed_count: number
  is_active: boolean
}

const MembersMarketingPage = () => {
  const [policy, setPolicy] = useState<MemberPolicy | null>(null)
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([])
  const [coupons, setCoupons] = useState<AdminCouponRow[]>([])
  const [tagFilter, setTagFilter] = useState("")
  const [appliedTag, setAppliedTag] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [actionAlert, setActionAlert] = useState<string | null>(null)

  const [couponCode, setCouponCode] = useState("")
  const [couponKind, setCouponKind] = useState<"threshold_fixed" | "percentage" | "new_customer">(
    "threshold_fixed"
  )
  const [couponValueMinor, setCouponValueMinor] = useState("1500")
  const [couponMinMinor, setCouponMinMinor] = useState("10000")
  const [couponLimit, setCouponLimit] = useState("50")

  const listEpoch = useRef(0)
  const accessEpoch = useRef(0)
  const actionActive = useRef(false)
  const readDenied = useRef(false)

  const denyRead = useCallback(() => {
    listEpoch.current += 1
    accessEpoch.current += 1
    readDenied.current = true
    setPolicy(null)
    setCustomers([])
    setCoupons([])
    setActionAlert(null)
    setLoading(false)
    setListError("Your session or permissions do not allow reading member and marketing data.")
  }, [])

  const loadAll = useCallback(async () => {
    const version = ++listEpoch.current
    setLoading(true)
    try {
      const [policyRes, custRes, cpnRes] = await Promise.all([
        adminSdkClient.fetch<{ policy: MemberPolicy }>("/admin/member-policy"),
        adminSdkClient.fetch<{ customers: AdminCustomerRow[] }>("/admin/customers/profiles", {
          query: {
            limit: "25",
            offset: "0",
            ...(appliedTag ? { tag: appliedTag } : {}),
          },
        }),
        adminSdkClient.fetch<{ coupons: AdminCouponRow[] }>("/admin/coupons"),
      ])
      if (version !== listEpoch.current) return
      readDenied.current = false
      setPolicy(policyRes.policy)
      setCustomers(custRes.customers)
      setCoupons(cpnRes.coupons)
      setListError(null)
    } catch (error) {
      if (version !== listEpoch.current) return
      if (isAdminAccessDenied(error)) {
        denyRead()
      } else {
        setListError("Member and coupon data could not be loaded.")
      }
    } finally {
      if (version === listEpoch.current) setLoading(false)
    }
  }, [appliedTag, denyRead])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const toggleRequireSalesDomain = async () => {
    if (!policy || actionActive.current || readDenied.current) return
    actionActive.current = true
    setBusy(true)
    setActionAlert(null)
    const epochAtStart = accessEpoch.current
    try {
      const res = await adminSdkClient.fetch<{ policy: MemberPolicy }>("/admin/member-policy", {
        method: "POST",
        body: { require_sales_domain: !policy.require_sales_domain },
      })
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      setPolicy(res.policy)
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
        return
      }
      setActionAlert(
        status === 403
          ? "Your permissions do not allow updating member registration rules."
          : "Could not update member registration rules."
      )
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  const createCoupon = async (event: FormEvent) => {
    event.preventDefault()
    if (actionActive.current || readDenied.current) return
    setActionAlert(null)

    const cleanCode = couponCode.trim().toUpperCase()
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(cleanCode)) {
      setActionAlert("Coupon code must be 3-32 uppercase letters, digits, hyphens, or underscores.")
      return
    }
    if (
      !/^\d+$/.test(couponValueMinor.trim()) ||
      !/^\d+$/.test(couponMinMinor.trim()) ||
      !/^[1-9]\d{0,5}$/.test(couponLimit.trim())
    ) {
      setActionAlert("Enter integer minor-unit amounts and a positive total limit.")
      return
    }

    const valNum = Number(couponValueMinor.trim())
    const minNum = Number(couponMinMinor.trim())
    const limNum = Number(couponLimit.trim())

    actionActive.current = true
    setBusy(true)
    const epochAtStart = accessEpoch.current
    try {
      await adminSdkClient.fetch("/admin/coupons", {
        method: "POST",
        body: {
          code: cleanCode,
          kind: couponKind,
          currency_code: couponKind === "percentage" ? null : "usd",
          min_subtotal_minor: minNum,
          value_minor: couponKind === "percentage" ? 0 : valNum,
          percentage_bps: couponKind === "percentage" ? valNum : 0,
          total_limit: limNum,
          is_active: true,
        },
      })
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      setCouponCode("")
      await loadAll()
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
        return
      }
      setActionAlert(
        status === 403
          ? "Your permissions do not allow creating coupons."
          : "Check coupon thresholds, duplicate code, or percentage bounds."
      )
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <Container className="flex flex-col gap-4 p-6">
        <div className="flex items-center justify-between">
          <div>
            <Heading level="h1">Members, Personas & Coupons</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Configure registration field requirements, filter/export tagged customer personas, and manage coupons.
            </Text>
          </div>
          <Button size="small" variant="secondary" disabled={busy} onClick={() => void loadAll()}>
            Refresh workspace
          </Button>
        </div>

        {listError && (
          <Text role="alert" size="small">
            {listError}
          </Text>
        )}
        {actionAlert && (
          <Text role="alert" size="small">
            {actionAlert}
          </Text>
        )}
        {loading && (
          <Text role="status" size="small">
            Loading members & promotions…
          </Text>
        )}

        {policy && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border p-3">
            <Text size="small">
              Policy {policy.privacy_policy_version} · Require sales domain:{" "}
              {policy.require_sales_domain ? "Yes" : "No"}
            </Text>
            <Button
              size="small"
              variant="secondary"
              disabled={busy}
              onClick={() => void toggleRequireSalesDomain()}
            >
              Toggle sales domain required
            </Button>
          </div>
        )}
      </Container>

      {!readDenied.current && !listError && (
        <Container className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-end gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="member-tag-filter">Filter by persona tag</Label>
                <Input
                  id="member-tag-filter"
                  placeholder="enterprise_buyer"
                  value={tagFilter}
                  onChange={(event) => setTagFilter(event.target.value)}
                />
              </div>
              <Button
                size="small"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  const candidate = tagFilter.trim().toLowerCase()
                  if (candidate && !/^[a-z0-9][a-z0-9:_-]{1,63}$/.test(candidate)) {
                    setActionAlert("Persona tag filter must use 2-64 lowercase letters, digits, colons, hyphens, or underscores.")
                    return
                  }
                  setActionAlert(null)
                  setAppliedTag(candidate)
                }}
              >
                Apply tag filter
              </Button>
            </div>
            <a
              href={`/admin/customers/profiles/export${appliedTag ? `?tag=${encodeURIComponent(appliedTag)}` : ""}`}
              className="rounded border px-3 py-1.5 text-sm font-medium"
            >
              Export CSV
            </a>
          </div>

          {customers.length > 0 ? (
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Email</Table.HeaderCell>
                  <Table.HeaderCell>Type</Table.HeaderCell>
                  <Table.HeaderCell>Company</Table.HeaderCell>
                  <Table.HeaderCell>Tags</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {customers.map((cust) => (
                  <Table.Row key={cust.id}>
                    <Table.Cell>{cust.email}</Table.Cell>
                    <Table.Cell>{cust.account_type}</Table.Cell>
                    <Table.Cell>{cust.company_name ?? "—"}</Table.Cell>
                    <Table.Cell>
                      <div className="flex flex-wrap gap-1">
                        {cust.tags.map((tag) => (
                          <Badge key={tag} color={tag === "enterprise_buyer" ? "blue" : "grey"}>
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          ) : (
            !loading && <Text size="small">No matching customer profiles.</Text>
          )}
        </Container>
      )}

      {!readDenied.current && !listError && (
        <Container className="flex flex-col gap-4 p-6">
          <Heading level="h2">Coupons</Heading>
          <form onSubmit={(event) => void createCoupon(event)} className="grid grid-cols-1 gap-3 md:grid-cols-5">
            <div className="flex flex-col gap-1">
              <Label htmlFor="cpn-code">Coupon code</Label>
              <Input
                id="cpn-code"
                value={couponCode}
                onChange={(event) => setCouponCode(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cpn-kind">Coupon kind</Label>
              <select
                id="cpn-kind"
                className="rounded border px-2 py-1.5 text-sm"
                value={couponKind}
                onChange={(event) => setCouponKind(event.target.value as typeof couponKind)}
              >
                <option value="threshold_fixed">Threshold fixed</option>
                <option value="percentage">Percentage (bps)</option>
                <option value="new_customer">New customer</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cpn-val">Value (cents or bps)</Label>
              <Input
                id="cpn-val"
                value={couponValueMinor}
                onChange={(event) => setCouponValueMinor(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cpn-min">Min subtotal (cents)</Label>
              <Input
                id="cpn-min"
                value={couponMinMinor}
                onChange={(event) => setCouponMinMinor(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="cpn-lim">Total limit</Label>
              <div className="flex gap-2">
                <Input
                  id="cpn-lim"
                  value={couponLimit}
                  onChange={(event) => setCouponLimit(event.target.value)}
                />
                <Button type="submit" disabled={busy}>
                  Create coupon
                </Button>
              </div>
            </div>
          </form>

          {coupons.length > 0 && (
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Code</Table.HeaderCell>
                  <Table.HeaderCell>Kind</Table.HeaderCell>
                  <Table.HeaderCell>Redeemed</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {coupons.map((cpn) => (
                  <Table.Row key={cpn.id}>
                    <Table.Cell>{cpn.code}</Table.Cell>
                    <Table.Cell>{cpn.kind}</Table.Cell>
                    <Table.Cell>
                      {cpn.redeemed_count} / {cpn.total_limit}
                    </Table.Cell>
                    <Table.Cell>
                      <Badge color={cpn.is_active ? "green" : "grey"}>
                        {cpn.is_active ? "Active" : "Paused"}
                      </Badge>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          )}
        </Container>
      )}
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Members & Coupons",
  permissions: ["customer:read"],
})

export default MembersMarketingPage
