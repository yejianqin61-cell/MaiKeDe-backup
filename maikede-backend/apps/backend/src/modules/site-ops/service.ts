import { MedusaService } from "@medusajs/framework/utils"
import SiteOpItem from "./models/site-op-item"

class SiteOpsModuleService extends MedusaService({ SiteOpItem }) {}

export default SiteOpsModuleService
