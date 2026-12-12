"use client"

import { buildReviewMediaProxyPath, StoreLocale } from "../../../../lib/util/bilingual"
import { Button, Heading, Input, Label, Text, Textarea } from "@medusajs/ui"
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react"

export type PublicReviewMedia = {
  index: number
  token: string
}

export type PublicReviewItem = {
  id: string
  product_id: string
  rating: number
  title: string
  content: string
  flagged: boolean
  author_name: string
  image_count: number
  media?: PublicReviewMedia[]
  created_at: string
}

export type PublicQuestionItem = {
  id: string
  product_id: string
  question: string
  answer: string | null
  answered_at: string | null
  verified_purchase: boolean
  created_at: string
}

type ProductReviewsQaProps = {
  product: { id: string; title?: string | null }
  locale?: StoreLocale
  apiBaseUrl?: string
  publishableKey?: string
}

const MAX_FILES = 3
const MAX_FILE_BYTES = 5 * 1024 * 1024
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"])

const copy = {
  en: {
    reviewsHeading: "Customer reviews",
    noReviews: "No verified buyer reviews yet.",
    averageLabel: "Average rating",
    flaggedLabel: "Low-rating follow-ups",
    flaggedTag: "Flagged for support",
    writeReviewHeading: "Write a verified buyer review",
    ratingLabel: "Rating (1-5)",
    titleLabel: "Review title",
    contentLabel: "Your experience",
    photosLabel: "Photos (up to 3 PNG/JPEG/WebP, max 5 MiB each)",
    submitReview: "Submit review",
    reviewSaved: "Your review has been published.",
    errAuth: "Please sign in to your buyer account before submitting a review.",
    errNotBuyer: "Only customers who purchased this product can submit a review.",
    errDuplicate: "You have already reviewed this product.",
    errTooLarge: "Review attachment payload exceeds the upload limit.",
    errInvalidReview: "Check the rating (1-5), title, content, and up to 3 valid images.",
    errFileLimit: "Select at most 3 PNG, JPEG, or WebP images under 5 MiB each.",
    qaHeading: "Questions & official answers",
    noQuestions: "No published answers yet.",
    verifiedAsker: "Verified buyer question",
    askHeading: "Ask a question about this product",
    questionLabel: "Your question (5-2000 characters)",
    submitQuestion: "Submit question",
    questionPending: "Question submitted. It will appear once an operator publishes an answer.",
    errQuestionLength: "Question must be between 5 and 2000 characters.",
    errQuestionSubmit: "Could not submit your question right now. Please try again.",
  },
  zh: {
    reviewsHeading: "已购用户评价",
    noReviews: "暂无已购用户评价。",
    averageLabel: "综合评分",
    flaggedLabel: "低分关注数",
    flaggedTag: "客服重点跟进",
    writeReviewHeading: "提交已购评价",
    ratingLabel: "评分（1-5 分）",
    titleLabel: "评价标题",
    contentLabel: "使用体验",
    photosLabel: "晒图（最多 3 张 PNG/JPEG/WebP，单张不超过 5 MiB）",
    submitReview: "发布评价",
    reviewSaved: "评价已成功发布。",
    errAuth: "请先登录购买过该商品的会员账号。",
    errNotBuyer: "仅购买过该商品的客户可以提交评价。",
    errDuplicate: "您已经评价过该商品，不可重复提交。",
    errTooLarge: "上传的图片总大小超过限制。",
    errInvalidReview: "请检查评分（1-5）、标题、正文及最多 3 张合规图片。",
    errFileLimit: "最多选择 3 张 5 MiB 以内的 PNG、JPEG 或 WebP 图片。",
    qaHeading: "商品问答",
    noQuestions: "暂无已公开的问答回复。",
    verifiedAsker: "已购客户提问",
    askHeading: "向商家提问",
    questionLabel: "问题内容（5-2000 字）",
    submitQuestion: "提交问题",
    questionPending: "问题已提交，运营审核并回复后将公开展示。",
    errQuestionLength: "问题长度须在 5 到 2000 个字符之间。",
    errQuestionSubmit: "问题提交失败，请稍后重试。",
  },
} as const

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result)
      else reject(new Error("Invalid image data"))
    }
    reader.onerror = () => reject(new Error("Could not read image file"))
    reader.readAsDataURL(file)
  })
}

export default function ProductReviewsQa({
  product,
  locale = "en",
  apiBaseUrl,
  publishableKey,
}: ProductReviewsQaProps) {
  const t = copy[locale]
  const envBackendUrl =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MEDUSA_BACKEND_URL : undefined
  const envPublishableKey =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY : undefined
  const resolvedBase = (apiBaseUrl ?? envBackendUrl ?? "").replace(/\/+$/, "")
  const resolvedKey = publishableKey ?? envPublishableKey ?? ""

  const [reviews, setReviews] = useState<PublicReviewItem[]>([])
  const [averageRating, setAverageRating] = useState<number | null>(null)
  const [flaggedCount, setFlaggedCount] = useState(0)
  const [loadingReviews, setLoadingReviews] = useState(false)

  const [reviewRating, setReviewRating] = useState("5")
  const [reviewTitle, setReviewTitle] = useState("")
  const [reviewContent, setReviewContent] = useState("")
  const [imageDataUrls, setImageDataUrls] = useState<string[]>([])
  const [submittingReview, setSubmittingReview] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null)

  const [questions, setQuestions] = useState<PublicQuestionItem[]>([])
  const [loadingQuestions, setLoadingQuestions] = useState(false)
  const [questionText, setQuestionText] = useState("")
  const [submittingQuestion, setSubmittingQuestion] = useState(false)
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [questionSuccess, setQuestionSuccess] = useState<string | null>(null)

  const reviewBusyRef = useRef(false)
  const questionBusyRef = useRef(false)
  const reviewsEpochRef = useRef(0)
  const questionsEpochRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const buildHeaders = useCallback(
    (json = false): Record<string, string> => ({
      ...(resolvedKey ? { "x-publishable-api-key": resolvedKey } : {}),
      ...(json ? { "Content-Type": "application/json" } : {}),
    }),
    [resolvedKey]
  )

  const loadReviews = useCallback(async () => {
    const version = ++reviewsEpochRef.current
    setLoadingReviews(true)
    try {
      const response = await fetch(`${resolvedBase}/store/products/${product.id}/reviews`, {
        method: "GET",
        headers: buildHeaders(),
        credentials: "include",
        cache: "no-store",
      })
      if (!response.ok || version !== reviewsEpochRef.current) return
      const data = (await response.json()) as {
        reviews?: PublicReviewItem[]
        average_rating?: number | null
        flagged_count?: number
      }
      if (version !== reviewsEpochRef.current) return
      setReviews(Array.isArray(data.reviews) ? data.reviews : [])
      setAverageRating(typeof data.average_rating === "number" ? data.average_rating : null)
      setFlaggedCount(typeof data.flagged_count === "number" ? data.flagged_count : 0)
    } catch {
      if (version === reviewsEpochRef.current) {
        setReviews((prev) => prev)
      }
    } finally {
      if (version === reviewsEpochRef.current) {
        setLoadingReviews(false)
      }
    }
  }, [buildHeaders, product.id, resolvedBase])

  const loadQuestions = useCallback(async () => {
    const version = ++questionsEpochRef.current
    setLoadingQuestions(true)
    try {
      const response = await fetch(
        `${resolvedBase}/store/questions?product_id=${encodeURIComponent(product.id)}`,
        {
          method: "GET",
          headers: buildHeaders(),
          credentials: "include",
          cache: "no-store",
        }
      )
      if (!response.ok || version !== questionsEpochRef.current) return
      const data = (await response.json()) as { questions?: PublicQuestionItem[] }
      if (version !== questionsEpochRef.current) return
      setQuestions(Array.isArray(data.questions) ? data.questions : [])
    } catch {
      if (version === questionsEpochRef.current) {
        setQuestions((prev) => prev)
      }
    } finally {
      if (version === questionsEpochRef.current) {
        setLoadingQuestions(false)
      }
    }
  }, [buildHeaders, product.id, resolvedBase])

  useEffect(() => {
    void loadReviews()
    void loadQuestions()
  }, [loadQuestions, loadReviews])

  const onFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    setReviewError(null)
    const files = Array.from(event.target.files ?? [])
    if (files.length === 0) {
      setImageDataUrls([])
      return
    }
    if (
      files.length > MAX_FILES ||
      files.some((file) => !ALLOWED_MIME.has(file.type) || file.size === 0 || file.size > MAX_FILE_BYTES)
    ) {
      setImageDataUrls([])
      event.target.value = ""
      setReviewError(t.errFileLimit)
      return
    }
    try {
      const encoded = await Promise.all(files.map(readFileAsDataUrl))
      setImageDataUrls(encoded)
    } catch {
      setImageDataUrls([])
      setReviewError(t.errFileLimit)
    }
  }

  const handleReviewSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (reviewBusyRef.current) return
    setReviewError(null)
    setReviewSuccess(null)

    const ratingNum = Number(reviewRating)
    const titleClean = reviewTitle.replace(/\s+/g, " ").trim()
    const contentClean = reviewContent.replace(/\s+/g, " ").trim()
    if (
      !Number.isInteger(ratingNum) ||
      ratingNum < 1 ||
      ratingNum > 5 ||
      !titleClean ||
      titleClean.length > 120 ||
      !contentClean ||
      contentClean.length > 5000 ||
      imageDataUrls.length > MAX_FILES
    ) {
      setReviewError(t.errInvalidReview)
      return
    }

    reviewBusyRef.current = true
    setSubmittingReview(true)
    try {
      const response = await fetch(`${resolvedBase}/store/products/${product.id}/reviews`, {
        method: "POST",
        headers: buildHeaders(true),
        credentials: "include",
        body: JSON.stringify({
          product_id: product.id,
          rating: ratingNum,
          title: titleClean,
          content: contentClean,
          images: imageDataUrls,
        }),
      })
      if (response.status === 401) {
        setReviewError(t.errAuth)
        return
      }
      if (response.status === 403) {
        setReviewError(t.errNotBuyer)
        return
      }
      if (response.status === 409) {
        setReviewError(t.errDuplicate)
        return
      }
      if (response.status === 413) {
        setReviewError(t.errTooLarge)
        return
      }
      if (!response.ok) {
        setReviewError(t.errInvalidReview)
        return
      }
      setReviewSuccess(t.reviewSaved)
      setReviewTitle("")
      setReviewContent("")
      setReviewRating("5")
      setImageDataUrls([])
      if (fileInputRef.current) fileInputRef.current.value = ""
      await loadReviews()
    } catch {
      setReviewError(t.errInvalidReview)
    } finally {
      reviewBusyRef.current = false
      setSubmittingReview(false)
    }
  }

  const handleQuestionSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (questionBusyRef.current) return
    setQuestionError(null)
    setQuestionSuccess(null)

    const cleaned = questionText.replace(/\s+/g, " ").trim()
    if (cleaned.length < 5 || cleaned.length > 2000) {
      setQuestionError(t.errQuestionLength)
      return
    }

    questionBusyRef.current = true
    setSubmittingQuestion(true)
    try {
      const response = await fetch(`${resolvedBase}/store/questions`, {
        method: "POST",
        headers: buildHeaders(true),
        credentials: "include",
        body: JSON.stringify({
          product_id: product.id,
          question: cleaned,
        }),
      })
      if (!response.ok) {
        setQuestionError(t.errQuestionSubmit)
        return
      }
      setQuestionSuccess(t.questionPending)
      setQuestionText("")
      await loadQuestions()
    } catch {
      setQuestionError(t.errQuestionSubmit)
    } finally {
      questionBusyRef.current = false
      setSubmittingQuestion(false)
    }
  }

  return (
    <div className="grid grid-cols-1 gap-12 medium:grid-cols-2" data-testid="reviews-qa-root">
      <section className="flex flex-col gap-6" data-testid="reviews-section">
        <div>
          <Heading level="h2" className="text-xl mb-1">
            {t.reviewsHeading}
          </Heading>
          {averageRating !== null && (
            <Text className="text-sm text-ui-fg-subtle" data-testid="reviews-summary">
              {t.averageLabel}: {averageRating.toFixed(1)} / 5 ({reviews.length})
              {flaggedCount > 0 ? ` · ${t.flaggedLabel}: ${flaggedCount}` : ""}
            </Text>
          )}
        </div>

        {!loadingReviews && reviews.length === 0 ? (
          <Text className="text-sm text-ui-fg-muted" data-testid="reviews-empty">
            {t.noReviews}
          </Text>
        ) : (
          <ul className="flex flex-col gap-4" data-testid="reviews-list">
            {reviews.map((review) => {
              const mediaItems = (Array.isArray(review.media) ? review.media : [])
                .map((entry) => ({
                  index: entry.index,
                  src: buildReviewMediaProxyPath(product.id, review.id, entry.index, entry.token),
                }))
                .filter((entry): entry is { index: number; src: string } => entry.src !== null)
              return (
                <li
                  key={review.id}
                  className="rounded border border-ui-border-base p-4 flex flex-col gap-2"
                  data-testid={`review-card-${review.id}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Text className="font-semibold text-ui-fg-base">
                      {"★".repeat(Math.max(1, Math.min(5, review.rating)))} · {review.title}
                    </Text>
                    {review.flagged && (
                      <span
                        className="rounded bg-ui-bg-subtle px-2 py-0.5 text-xs text-ui-fg-subtle"
                        data-testid={`review-flagged-${review.id}`}
                      >
                        {t.flaggedTag}
                      </span>
                    )}
                  </div>
                  <Text className="text-sm text-ui-fg-subtle">{review.content}</Text>
                  {mediaItems.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1" data-testid={`review-media-${review.id}`}>
                      {mediaItems.map((media) => (
                        <img
                          key={`${review.id}-${media.index}`}
                          src={media.src}
                          alt={`${review.title} ${media.index + 1}`}
                          className="h-20 w-20 rounded border object-cover"
                          data-testid={`review-image-${review.id}-${media.index}`}
                        />
                      ))}
                    </div>
                  )}
                  <Text className="text-xs text-ui-fg-muted">{review.author_name}</Text>
                </li>
              )
            })}
          </ul>
        )}

        <form
          onSubmit={(event) => void handleReviewSubmit(event)}
          className="flex flex-col gap-3 rounded border border-ui-border-base p-4"
          data-testid="review-form"
        >
          <Heading level="h3" className="text-base">
            {t.writeReviewHeading}
          </Heading>
          <div className="flex flex-col gap-1">
            <Label htmlFor="review-rating-select">{t.ratingLabel}</Label>
            <select
              id="review-rating-select"
              data-testid="review-rating"
              className="rounded border px-2 py-1.5 text-sm"
              value={reviewRating}
              onChange={(event) => setReviewRating(event.target.value)}
            >
              {[5, 4, 3, 2, 1].map((score) => (
                <option key={score} value={String(score)}>
                  {score}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="review-title-input">{t.titleLabel}</Label>
            <Input
              id="review-title-input"
              data-testid="review-title"
              value={reviewTitle}
              onChange={(event) => setReviewTitle(event.target.value)}
              maxLength={120}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="review-content-input">{t.contentLabel}</Label>
            <Textarea
              id="review-content-input"
              data-testid="review-content"
              value={reviewContent}
              onChange={(event) => setReviewContent(event.target.value)}
              maxLength={5000}
              rows={3}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="review-photos-input">{t.photosLabel}</Label>
            <input
              ref={fileInputRef}
              id="review-photos-input"
              data-testid="review-photos"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={(event) => void onFilesSelected(event)}
            />
          </div>
          {reviewError && (
            <Text role="alert" className="text-sm text-ui-fg-error" data-testid="review-error">
              {reviewError}
            </Text>
          )}
          {reviewSuccess && (
            <Text className="text-sm text-ui-fg-interactive" data-testid="review-success">
              {reviewSuccess}
            </Text>
          )}
          <Button
            type="submit"
            disabled={submittingReview}
            isLoading={submittingReview}
            data-testid="review-submit"
          >
            {t.submitReview}
          </Button>
        </form>
      </section>

      <section className="flex flex-col gap-6" data-testid="questions-section">
        <Heading level="h2" className="text-xl">
          {t.qaHeading}
        </Heading>

        {!loadingQuestions && questions.length === 0 ? (
          <Text className="text-sm text-ui-fg-muted" data-testid="questions-empty">
            {t.noQuestions}
          </Text>
        ) : (
          <ul className="flex flex-col gap-4" data-testid="questions-list">
            {questions.map((item) => (
              <li
                key={item.id}
                className="rounded border border-ui-border-base p-4 flex flex-col gap-2"
                data-testid={`question-card-${item.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Text className="font-medium text-ui-fg-base">Q: {item.question}</Text>
                  {item.verified_purchase && (
                    <span className="rounded bg-ui-bg-subtle px-2 py-0.5 text-xs text-ui-fg-subtle">
                      {t.verifiedAsker}
                    </span>
                  )}
                </div>
                {item.answer && (
                  <Text className="text-sm text-ui-fg-subtle">A: {item.answer}</Text>
                )}
              </li>
            ))}
          </ul>
        )}

        <form
          onSubmit={(event) => void handleQuestionSubmit(event)}
          className="flex flex-col gap-3 rounded border border-ui-border-base p-4"
          data-testid="question-form"
        >
          <Heading level="h3" className="text-base">
            {t.askHeading}
          </Heading>
          <div className="flex flex-col gap-1">
            <Label htmlFor="question-input">{t.questionLabel}</Label>
            <Textarea
              id="question-input"
              data-testid="question-input"
              value={questionText}
              onChange={(event) => setQuestionText(event.target.value)}
              maxLength={2000}
              rows={3}
              required
            />
          </div>
          {questionError && (
            <Text role="alert" className="text-sm text-ui-fg-error" data-testid="question-error">
              {questionError}
            </Text>
          )}
          {questionSuccess && (
            <Text className="text-sm text-ui-fg-interactive" data-testid="question-success">
              {questionSuccess}
            </Text>
          )}
          <Button
            type="submit"
            disabled={submittingQuestion}
            isLoading={submittingQuestion}
            data-testid="question-submit"
          >
            {t.submitQuestion}
          </Button>
        </form>
      </section>
    </div>
  )
}
