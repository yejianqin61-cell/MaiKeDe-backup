import { Module } from "@medusajs/framework/utils"
import MemberMarketingModuleService from "./service"

export const MEMBER_MARKETING_MODULE = "member_marketing"

export default Module(MEMBER_MARKETING_MODULE, { service: MemberMarketingModuleService })
