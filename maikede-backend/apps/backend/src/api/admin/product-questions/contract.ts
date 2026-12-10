import { z } from "@medusajs/framework/zod"
import { MAX_QUESTION_LENGTH } from "../../../lib/review-input"

const numberParameter = z.string().regex(/^[0-9]{1,6}$/).transform(Number)

export const questionQueue = z.strictObject({
  status: z.enum(["pending", "published", "hidden"]).default("pending"),
  limit: numberParameter.pipe(z.number().int().min(1).max(50)).optional().transform((value) => value ?? 20),
  offset: numberParameter.pipe(z.number().int().min(0).max(100_000)).optional().transform((value) => value ?? 0),
})

export const questionId = z.string().regex(/^pque_[A-Za-z0-9]{1,64}$/)

export const questionAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("hide") }),
  z.strictObject({
    action: z.literal("publish"),
    answer: z.string().max(MAX_QUESTION_LENGTH).transform((text) => text.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(5)),
  }),
])
