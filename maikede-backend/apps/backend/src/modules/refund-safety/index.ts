import { Module } from "@medusajs/framework/utils"
import RefundSafetyModuleService from "./service"

export const REFUND_SAFETY_MODULE = "refund_safety"

export default Module(REFUND_SAFETY_MODULE, { service: RefundSafetyModuleService })
