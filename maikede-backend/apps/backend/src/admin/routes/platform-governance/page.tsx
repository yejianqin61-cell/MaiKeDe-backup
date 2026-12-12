import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Label, Table, Text } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  adminSdkClient,
  isAdminAccessDenied,
} from "../../lib/operator-request"

type OperatorCapabilities = {
  actor_id: string
  roles: Array<"merchant_operator" | "platform_admin">
  report_scope: "platform" | "merchant" | "none"
  allowed_merchant_ids: string[]
  surfaces: {
    merchant_workspace: { read: boolean; write: boolean }
    inquiries: { read: boolean; write: boolean }
    product_questions: { read: boolean; write: boolean }
    refunds_after_sales: { read: boolean; write: boolean }
    sales_reports: { read: boolean }
    platform_product_audits: { read: boolean; write: boolean }
    site_ops: { read: boolean; write: boolean }
    members_marketing: { read: boolean; write: boolean; export: boolean }
  }
  navigation: {
    show_merchant_workspace: boolean
    show_sales_reports: boolean
    show_platform_governance: boolean
    show_site_ops: boolean
    show_members_marketing: boolean
  }
}

type MerchantCatalogProduct = {
  id: string
  handle: string | null
  title: string | null
  status: string
  audit_status: string
  certification_ok: boolean
  certification_missing_fields: string[]
}

type LowStockAlert = {
  inventory_item_id: string
  sku: string | null
  title: string | null
  location_id: string | null
  stocked_quantity: number
  reserved_quantity: number
  available_quantity: number
}

type MerchantOverviewResponse = {
  merchant: { merchant_id: string; merchant_code: string; display_name: string }
  low_stock_threshold: number
  catalog: {
    published_count: number
    draft_count: number
    pending_audit_count: number
    rejected_audit_count: number
    certification_blocked_count: number
    products: MerchantCatalogProduct[]
  }
  queues: {
    pending_inquiries_count: number
    pending_questions_count: number
    open_after_sales_count: number
    awaiting_fulfillment_orders_count: number
  }
  low_stock_alerts: LowStockAlert[]
}

type PlatformProductAuditRow = {
  product_id: string
  handle: string | null
  title: string | null
  status: string
  merchant_id: string
  merchant_code: string
  audit_status: "unsubmitted" | "pending" | "approved" | "rejected"
  audited_by: string | null
  audited_at: string | null
  audit_note: string | null
  submitted_at: string | null
  certification_ok: boolean
  certification_missing_fields: string[]
  certification_message: string
}

const OperationsGovernancePage = () => {
  const [capabilities, setCapabilities] = useState<OperatorCapabilities | null>(null)
  const [merchantOverview, setMerchantOverview] = useState<MerchantOverviewResponse | null>(null)
  const [platformAudits, setPlatformAudits] = useState<PlatformProductAuditRow[]>([])
  const [auditNotes, setAuditNotes] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null)
  const [accessDenied, setAccessDenied] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  const loadEpochRef = useRef(0)
  const actionInFlightRef = useRef(false)

  const wipeAllRoleState = useCallback(() => {
    setCapabilities(null)
    setMerchantOverview(null)
    setPlatformAudits([])
    setAuditNotes({})
    setStatusMessage(null)
  }, [])

  const loadAll = useCallback(async () => {
    const epoch = ++loadEpochRef.current
    setLoading(true)
    setErrorMessage(null)

    try {
      const capRes = await adminSdkClient.fetch<{ capabilities: OperatorCapabilities }>(
        "/admin/operator-session/capabilities",
        { method: "GET" }
      )
      if (epoch !== loadEpochRef.current) return
      const caps = capRes.capabilities

      const [overviewRes, auditsRes] = await Promise.all([
        caps.surfaces.merchant_workspace.read
          ? adminSdkClient.fetch<MerchantOverviewResponse>("/admin/merchant-workspace/overview", {
              method: "GET",
            })
          : Promise.resolve(null),
        caps.surfaces.platform_product_audits.read
          ? adminSdkClient.fetch<{ audits: PlatformProductAuditRow[] }>(
              "/admin/platform/product-audits",
              { method: "GET" }
            )
          : Promise.resolve(null),
      ])

      if (epoch !== loadEpochRef.current) return
      setAccessDenied(false)
      setCapabilities(caps)
      setMerchantOverview(overviewRes)
      setPlatformAudits(auditsRes ? auditsRes.audits : [])
    } catch (err) {
      if (epoch !== loadEpochRef.current) return
      if (isAdminAccessDenied(err)) {
        loadEpochRef.current += 1
        wipeAllRoleState()
        setAccessDenied(true)
        setLoading(false)
        setErrorMessage("Operator session expired or access to requested workspace was denied.")
      } else {
        setErrorMessage(
          err instanceof Error && err.message ? err.message : "Failed to load role workspace"
        )
      }
    } finally {
      if (epoch === loadEpochRef.current) {
        setLoading(false)
      }
    }
  }, [wipeAllRoleState])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handleSubmitForAudit = async (productId: string) => {
    if (actionInFlightRef.current) return
    actionInFlightRef.current = true
    loadEpochRef.current += 1
    setBusyActionKey(`submit:${productId}`)
    setErrorMessage(null)
    setStatusMessage(null)

    try {
      await adminSdkClient.fetch(`/admin/merchant-workspace/products/${productId}/submit-audit`, {
        method: "POST",
      })
      setStatusMessage(`Submitted ${productId} for platform compliance audit.`)
      await loadAll()
    } catch (err) {
      if (isAdminAccessDenied(err)) {
        loadEpochRef.current += 1
        wipeAllRoleState()
        setAccessDenied(true)
        setErrorMessage("Permission revoked while submitting product for platform audit.")
      } else {
        setErrorMessage(
          err instanceof Error && err.message ? err.message : "Failed to submit product for audit"
        )
      }
    } finally {
      setBusyActionKey(null)
      actionInFlightRef.current = false
    }
  }

  const handlePlatformAuditDecision = async (
    productId: string,
    action: "approve" | "reject",
    publish: boolean
  ) => {
    if (actionInFlightRef.current) return
    const note = (auditNotes[productId] ?? "").trim()
    if (action === "reject" && note.length < 3) {
      setErrorMessage("Rejecting a product requires an audit note of at least 3 characters.")
      return
    }

    actionInFlightRef.current = true
    loadEpochRef.current += 1
    setBusyActionKey(`${action}:${productId}`)
    setErrorMessage(null)
    setStatusMessage(null)

    try {
      await adminSdkClient.fetch(`/admin/platform/product-audits/${productId}`, {
        method: "POST",
        body: {
          action,
          note: note || null,
          publish,
        },
      })
      setStatusMessage(
        action === "approve"
          ? `Approved ${productId}${publish ? " and published to storefront" : ""}.`
          : `Rejected ${productId} back to draft.`
      )
      await loadAll()
    } catch (err) {
      if (isAdminAccessDenied(err)) {
        loadEpochRef.current += 1
        wipeAllRoleState()
        setAccessDenied(true)
        setErrorMessage("Platform governance write permission was revoked.")
      } else {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Failed to record platform audit decision"
        )
      }
    } finally {
      setBusyActionKey(null)
      actionInFlightRef.current = false
    }
  }

  return (
    <div className="flex flex-col gap-y-4" data-testid="operations-governance-page">
      <Container>
        <div className="flex items-center justify-between mb-2">
          <div>
            <Heading level="h1">Merchant Workbench & Platform Governance</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Role-isolated operations workspace backed by server-enforced API policies.
            </Text>
          </div>
          <div className="flex items-center gap-x-2">
            {capabilities && (
              <Badge color="blue" data-testid="operator-roles-badge">
                {capabilities.roles.length > 0 ? capabilities.roles.join(" + ") : "no-assigned-role"}
              </Badge>
            )}
            <Button
              size="small"
              variant="secondary"
              onClick={() => void loadAll()}
              data-testid="governance-refresh-btn"
            >
              Refresh
            </Button>
          </div>
        </div>

        {errorMessage && (
          <Text className="text-ui-fg-error mt-2" data-testid="governance-error">
            {errorMessage}
          </Text>
        )}
        {statusMessage && (
          <Text className="text-ui-fg-interactive mt-2" data-testid="governance-status">
            {statusMessage}
          </Text>
        )}
        {!loading &&
          !accessDenied &&
          capabilities &&
          !capabilities.surfaces.merchant_workspace.read &&
          !capabilities.surfaces.platform_product_audits.read && (
            <Text className="text-ui-fg-subtle mt-2" data-testid="governance-no-surface">
              Your operator account has neither Merchant Workbench nor Platform Governance access.
            </Text>
          )}
      </Container>

      {!accessDenied &&
        capabilities?.surfaces.merchant_workspace.read &&
        merchantOverview && (
          <Container data-testid="merchant-workbench-panel">
            <div className="flex items-center justify-between mb-3">
              <div>
                <Heading level="h2">
                  Self-Operated Merchant Workbench ({merchantOverview.merchant.merchant_code})
                </Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  Daily catalog readiness, low-stock inventory warnings, and fulfillment queues.
                </Text>
              </div>
              <Badge color="green" data-testid="merchant-id-badge">
                {merchantOverview.merchant.merchant_id}
              </Badge>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <div className="p-3 rounded border">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Awaiting Fulfillment
                </Text>
                <Text weight="plus" data-testid="queue-awaiting-fulfillment">
                  {merchantOverview.queues.awaiting_fulfillment_orders_count}
                </Text>
              </div>
              <div className="p-3 rounded border">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Pending Inquiries
                </Text>
                <Text weight="plus" data-testid="queue-pending-inquiries">
                  {merchantOverview.queues.pending_inquiries_count}
                </Text>
              </div>
              <div className="p-3 rounded border">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Pending Q&A
                </Text>
                <Text weight="plus" data-testid="queue-pending-questions">
                  {merchantOverview.queues.pending_questions_count}
                </Text>
              </div>
              <div className="p-3 rounded border">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Open After-Sales
                </Text>
                <Text weight="plus" data-testid="queue-open-after-sales">
                  {merchantOverview.queues.open_after_sales_count}
                </Text>
              </div>
            </div>

            <div className="mb-4">
              <Heading level="h3" className="mb-2">
                Low-Stock Alerts (Available &le; {merchantOverview.low_stock_threshold})
              </Heading>
              {merchantOverview.low_stock_alerts.length === 0 ? (
                <Text size="small" className="text-ui-fg-subtle" data-testid="low-stock-empty">
                  All inventory items exceed the low-stock threshold.
                </Text>
              ) : (
                <Table data-testid="low-stock-table">
                  <Table.Header>
                    <Table.Row>
                      <Table.HeaderCell>SKU</Table.HeaderCell>
                      <Table.HeaderCell>Title</Table.HeaderCell>
                      <Table.HeaderCell>Location</Table.HeaderCell>
                      <Table.HeaderCell>Available</Table.HeaderCell>
                      <Table.HeaderCell>Stocked / Reserved</Table.HeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {merchantOverview.low_stock_alerts.map((alert) => (
                      <Table.Row
                        key={`${alert.inventory_item_id}:${alert.location_id ?? "default"}`}
                        data-testid={`low-stock-row-${alert.sku ?? alert.inventory_item_id}`}
                      >
                        <Table.Cell>{alert.sku ?? alert.inventory_item_id}</Table.Cell>
                        <Table.Cell>{alert.title ?? "—"}</Table.Cell>
                        <Table.Cell>{alert.location_id ?? "—"}</Table.Cell>
                        <Table.Cell>{alert.available_quantity}</Table.Cell>
                        <Table.Cell>
                          {alert.stocked_quantity} / {alert.reserved_quantity}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              )}
            </div>

            <div>
              <Heading level="h3" className="mb-2">
                Merchant Catalog & Compliance Readiness
              </Heading>
              <Table data-testid="merchant-catalog-table">
                <Table.Header>
                  <Table.Row>
                    <Table.HeaderCell>Product</Table.HeaderCell>
                    <Table.HeaderCell>Status</Table.HeaderCell>
                    <Table.HeaderCell>Certification Gate</Table.HeaderCell>
                    <Table.HeaderCell>Platform Audit</Table.HeaderCell>
                    <Table.HeaderCell>Action</Table.HeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {merchantOverview.catalog.products.map((prod) => (
                    <Table.Row key={prod.id} data-testid={`merchant-prod-row-${prod.id}`}>
                      <Table.Cell>{prod.title ?? prod.handle ?? prod.id}</Table.Cell>
                      <Table.Cell>{prod.status}</Table.Cell>
                      <Table.Cell>
                        {prod.certification_ok ? (
                          <Badge color="green">Ready</Badge>
                        ) : (
                          <Badge color="orange">
                            Missing: {prod.certification_missing_fields.join(", ")}
                          </Badge>
                        )}
                      </Table.Cell>
                      <Table.Cell data-testid={`merchant-audit-status-${prod.id}`}>
                        {prod.audit_status}
                      </Table.Cell>
                      <Table.Cell>
                        {capabilities.surfaces.merchant_workspace.write && (
                          <Button
                            size="small"
                            variant="secondary"
                            disabled={
                              !prod.certification_ok ||
                              prod.audit_status === "pending" ||
                              prod.audit_status === "approved" ||
                              busyActionKey !== null
                            }
                            onClick={() => void handleSubmitForAudit(prod.id)}
                            data-testid={`submit-audit-btn-${prod.id}`}
                          >
                            Submit for Audit
                          </Button>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </div>
          </Container>
        )}

      {!accessDenied && capabilities?.surfaces.platform_product_audits.read && (
        <Container data-testid="platform-governance-panel">
          <div className="flex items-center justify-between mb-3">
            <div>
              <Heading level="h2">Platform Governance & Product Compliance Queue</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                Platform-only product certification review and restricted governance links.
              </Text>
            </div>
            <div className="flex items-center gap-x-3">
              {capabilities.navigation.show_site_ops && (
                <a
                  href="/app/site-ops"
                  className="text-sm underline"
                  data-testid="platform-link-site-ops"
                >
                  Site Operations
                </a>
              )}
              {capabilities.navigation.show_members_marketing && (
                <a
                  href="/app/members-marketing"
                  className="text-sm underline"
                  data-testid="platform-link-members"
                >
                  Members & Persona Governance
                </a>
              )}
            </div>
          </div>

          {platformAudits.length === 0 ? (
            <Text size="small" className="text-ui-fg-subtle" data-testid="platform-audits-empty">
              No products in platform audit queue.
            </Text>
          ) : (
            <Table data-testid="platform-audits-table">
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Product</Table.HeaderCell>
                  <Table.HeaderCell>Merchant</Table.HeaderCell>
                  <Table.HeaderCell>Certification</Table.HeaderCell>
                  <Table.HeaderCell>Audit Status</Table.HeaderCell>
                  <Table.HeaderCell>Decision Note</Table.HeaderCell>
                  <Table.HeaderCell>Decision</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {platformAudits.map((row) => (
                  <Table.Row key={row.product_id} data-testid={`platform-audit-row-${row.product_id}`}>
                    <Table.Cell>{row.title ?? row.handle ?? row.product_id}</Table.Cell>
                    <Table.Cell>{row.merchant_code}</Table.Cell>
                    <Table.Cell>
                      {row.certification_ok ? (
                        <Badge color="green">Pass</Badge>
                      ) : (
                        <Badge color="red">
                          Missing: {row.certification_missing_fields.join(", ")}
                        </Badge>
                      )}
                    </Table.Cell>
                    <Table.Cell data-testid={`platform-audit-status-${row.product_id}`}>
                      {row.audit_status} ({row.status})
                    </Table.Cell>
                    <Table.Cell>
                      <Label htmlFor={`audit-note-${row.product_id}`} className="sr-only">
                        Audit Note {row.product_id}
                      </Label>
                      <Input
                        id={`audit-note-${row.product_id}`}
                        placeholder={row.audit_note ?? "Compliance review note"}
                        value={auditNotes[row.product_id] ?? ""}
                        onChange={(e) =>
                          setAuditNotes((prev) => ({
                            ...prev,
                            [row.product_id]: e.target.value,
                          }))
                        }
                        data-testid={`audit-note-input-${row.product_id}`}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      {capabilities.surfaces.platform_product_audits.write && (
                        <div className="flex items-center gap-x-2">
                          <Button
                            size="small"
                            disabled={!row.certification_ok || busyActionKey !== null}
                            onClick={() =>
                              void handlePlatformAuditDecision(row.product_id, "approve", true)
                            }
                            data-testid={`approve-publish-btn-${row.product_id}`}
                          >
                            Approve & Publish
                          </Button>
                          <Button
                            size="small"
                            variant="secondary"
                            disabled={busyActionKey !== null}
                            onClick={() =>
                              void handlePlatformAuditDecision(row.product_id, "reject", false)
                            }
                            data-testid={`reject-audit-btn-${row.product_id}`}
                          >
                            Reject to Draft
                          </Button>
                        </div>
                      )}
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
  label: "Operations & Governance",
})

export default OperationsGovernancePage
