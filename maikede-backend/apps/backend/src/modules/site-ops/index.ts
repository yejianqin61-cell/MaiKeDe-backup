import { Module } from "@medusajs/framework/utils"
import SiteOpsModuleService from "./service"

export const SITE_OPS_MODULE = "site_ops"

export default Module(SITE_OPS_MODULE, { service: SiteOpsModuleService })
