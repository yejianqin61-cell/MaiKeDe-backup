import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Label, Table, Text, Textarea } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import {
  adminSdkClient,
  extractAdminStatus,
  formatAdminDate,
  isAdminAccessDenied,
} from "../../lib/operator-request"

type QuestionStatus = "pending" | "published" | "hidden"

type AdminQuestion = {
  id: string
  product_id: string | null
  question: string
  answer: string | null
  status: QuestionStatus
  answered_at: string | null
  created_at: string
}

type QueueResponse = {
  questions: AdminQuestion[]
  count: number
  limit: number
  offset: number
}

const endpoint = "/admin/product-questions"
const pageSize = 20

const statusMeta: Record<QuestionStatus, { label: string; color: "orange" | "green" | "grey" }> = {
  pending: { label: "Pending", color: "orange" },
  published: { label: "Published", color: "green" },
  hidden: { label: "Hidden", color: "grey" },
}

const ProductQuestionsPage = () => {
  const [statusFilter, setStatusFilter] = useState<QuestionStatus>("pending")
  const [questions, setQuestions] = useState<AdminQuestion[]>([])
  const [selected, setSelected] = useState<AdminQuestion | null>(null)
  const [answerDraft, setAnswerDraft] = useState("")
  const [count, setCount] = useState(0)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [actionAlert, setActionAlert] = useState<string | null>(null)

  const listEpoch = useRef(0)
  const accessEpoch = useRef(0)
  const actionActive = useRef(false)
  const readDenied = useRef(false)

  const denyRead = useCallback(() => {
    listEpoch.current += 1
    accessEpoch.current += 1
    readDenied.current = true
    setQuestions([])
    setCount(0)
    setSelected(null)
    setAnswerDraft("")
    setActionAlert(null)
    setLoading(false)
    setListError("Your session or permissions do not allow reading product questions.")
  }, [])

  const loadQueue = useCallback(async () => {
    const version = ++listEpoch.current
    setLoading(true)
    try {
      const response = await adminSdkClient.fetch<QueueResponse>(endpoint, {
        query: { status: statusFilter, limit: String(pageSize), offset: String(offset) },
      })
      if (version !== listEpoch.current) return
      readDenied.current = false
      setQuestions(response.questions)
      setCount(response.count)
      setSelected((prev) =>
        prev ? (response.questions.find((row) => row.id === prev.id) ?? null) : null
      )
      setListError(null)
    } catch (error) {
      if (version !== listEpoch.current) return
      if (isAdminAccessDenied(error)) {
        denyRead()
      } else {
        setListError("Product questions could not be loaded. Refresh to try again.")
      }
    } finally {
      if (version === listEpoch.current) setLoading(false)
    }
  }, [denyRead, offset, statusFilter])

  useEffect(() => {
    void loadQueue()
  }, [loadQueue])

  const selectQuestion = (question: AdminQuestion) => {
    if (readDenied.current) return
    setSelected(question)
    setAnswerDraft(question.answer ?? "")
    setActionAlert(null)
  }

  const runModeration = async (body: { action: "publish"; answer: string } | { action: "hide" }) => {
    if (!selected || actionActive.current || readDenied.current) return
    actionActive.current = true
    setBusy(true)
    setActionAlert(null)
    const epochAtStart = accessEpoch.current
    try {
      await adminSdkClient.fetch(`${endpoint}/${selected.id}`, {
        method: "POST",
        body,
      })
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      setSelected(null)
      setAnswerDraft("")
      await loadQueue()
    } catch (error) {
      if (epochAtStart !== accessEpoch.current || readDenied.current) return
      const status = extractAdminStatus(error)
      if (status === 401) {
        denyRead()
      } else if (status === 403) {
        setActionAlert("Your session or permissions do not allow moderating questions.")
      } else if (status === 409) {
        setActionAlert("This question was already moderated. Refresh the queue.")
      } else {
        setActionAlert("Moderation failed. Check the answer length and try again.")
      }
    } finally {
      actionActive.current = false
      setBusy(false)
    }
  }

  const submitPublish = async (event: FormEvent) => {
    event.preventDefault()
    const normalized = answerDraft.replace(/\s+/g, " ").trim()
    if (normalized.length < 5 || normalized.length > 2000) {
      setActionAlert("Answer must be between 5 and 2000 characters.")
      return
    }
    await runModeration({ action: "publish", answer: normalized })
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <Container className="flex flex-col gap-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Heading level="h1">Product Questions</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Review submitted questions before answers become visible on the storefront.
            </Text>
          </div>
          <div className="flex items-center gap-2">
            {(["pending", "published", "hidden"] as const).map((tab) => (
              <Button
                key={tab}
                size="small"
                variant={statusFilter === tab ? "primary" : "secondary"}
                disabled={busy}
                onClick={() => {
                  setOffset(0)
                  setSelected(null)
                  setStatusFilter(tab)
                }}
              >
                {statusMeta[tab].label}
              </Button>
            ))}
            <Button size="small" variant="secondary" disabled={busy} onClick={() => void loadQueue()}>
              Refresh queue
            </Button>
          </div>
        </div>

        {listError && (
          <Text role="alert" size="small">
            {listError}
          </Text>
        )}
        {loading && (
          <Text role="status" size="small">
            Loading product questions…
          </Text>
        )}
        {!loading && !listError && questions.length === 0 && (
          <Text size="small">No questions in this queue.</Text>
        )}

        {questions.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Question</Table.HeaderCell>
                  <Table.HeaderCell>Product</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell>Submitted</Table.HeaderCell>
                  <Table.HeaderCell>Action</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {questions.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell>{item.question}</Table.Cell>
                    <Table.Cell>{item.product_id ?? "—"}</Table.Cell>
                    <Table.Cell>
                      <Badge color={statusMeta[item.status].color}>
                        {statusMeta[item.status].label}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell>{formatAdminDate(item.created_at)}</Table.Cell>
                    <Table.Cell>
                      <Button
                        size="small"
                        variant="secondary"
                        disabled={busy}
                        aria-label={`Review question ${item.id}`}
                        onClick={() => selectQuestion(item)}
                      >
                        Moderate
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>
        )}

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            disabled={loading || offset === 0}
            onClick={() => setOffset(Math.max(0, offset - pageSize))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={loading || offset + pageSize >= count}
            onClick={() => setOffset(offset + pageSize)}
          >
            Next
          </Button>
        </div>
      </Container>

      {selected && (
        <Container aria-label="Selected question" className="flex flex-col gap-4 p-6">
          <Heading level="h2">Moderate {selected.id}</Heading>
          <Text size="small">Question: {selected.question}</Text>
          {actionAlert && (
            <Text role="alert" size="small">
              {actionAlert}
            </Text>
          )}
          {selected.status !== "hidden" && (
            <form onSubmit={(event) => void submitPublish(event)} className="flex flex-col gap-3">
              {selected.answer === null && (
                <div className="flex flex-col gap-1">
                  <Label htmlFor="question-answer-input">Official answer</Label>
                  <Textarea
                    id="question-answer-input"
                    value={answerDraft}
                    onChange={(event) => setAnswerDraft(event.target.value)}
                    rows={4}
                  />
                </div>
              )}
              <div className="flex items-center gap-2">
                {selected.answer === null && (
                  <Button type="submit" disabled={busy}>
                    Publish answer
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void runModeration({ action: "hide" })}
                >
                  Hide question
                </Button>
              </div>
            </form>
          )}
        </Container>
      )}
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Questions",
  permissions: ["product:read"],
})

export default ProductQuestionsPage
