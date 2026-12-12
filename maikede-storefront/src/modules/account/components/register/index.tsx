"use client"

import { useActionState } from "react"
import Input from "@modules/common/components/input"
import { LOGIN_VIEW } from "@modules/account/templates/login-template"
import ErrorMessage from "@modules/checkout/components/error-message"
import { SubmitButton } from "@modules/checkout/components/submit-button"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { signup } from "@lib/data/customer"

type Props = {
  setCurrentView: (view: LOGIN_VIEW) => void
}

const Register = ({ setCurrentView }: Props) => {
  const [message, formAction] = useActionState(signup, null)

  return (
    <div
      className="max-w-sm flex flex-col items-center"
      data-testid="register-page"
    >
      <h1 className="text-large-semi uppercase mb-6">
        Become a Medusa Store Member
      </h1>
      <p className="text-center text-base-regular text-ui-fg-base mb-4">
        Create your Medusa Store Member profile, and get access to an enhanced
        shopping experience.
      </p>
      <form className="w-full flex flex-col" action={formAction}>
        <div className="flex flex-col w-full gap-y-2">
          <Input
            label="First name"
            name="first_name"
            required
            autoComplete="given-name"
            data-testid="first-name-input"
          />
          <Input
            label="Last name"
            name="last_name"
            required
            autoComplete="family-name"
            data-testid="last-name-input"
          />
          <Input
            label="Email"
            name="email"
            required
            type="email"
            autoComplete="email"
            data-testid="email-input"
          />
          <Input
            label="Phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            data-testid="phone-input"
          />
          <Input
            label="Password"
            name="password"
            required
            type="password"
            autoComplete="new-password"
            data-testid="password-input"
          />
          <div className="flex flex-col gap-y-1 mt-2">
            <label htmlFor="register-account-type" className="text-xs text-ui-fg-subtle">
              Account type / 账号类型
            </label>
            <select
              id="register-account-type"
              name="account_type"
              defaultValue="individual"
              className="rounded border border-ui-border-base px-3 py-2 text-sm"
              data-testid="account-type-select"
            >
              <option value="individual">Individual Retail / 个人零售</option>
              <option value="enterprise">Enterprise Procurement / 企业采购</option>
            </select>
          </div>
          <Input
            label="Company name (required for enterprise)"
            name="company_name"
            autoComplete="organization"
            data-testid="company-name-input"
          />
          <div className="flex flex-col gap-y-1">
            <label htmlFor="register-sales-domain" className="text-xs text-ui-fg-subtle">
              Business / Product domain / 经营或关注领域
            </label>
            <select
              id="register-sales-domain"
              name="sales_domain"
              defaultValue=""
              className="rounded border border-ui-border-base px-3 py-2 text-sm"
              data-testid="sales-domain-select"
            >
              <option value="">Optional / 选填</option>
              <option value="umbrellas">Umbrellas & Rain Gear / 晴雨伞具</option>
              <option value="optoelectronics_lighting">Lighting & Optoelectronics / 光电照明</option>
              <option value="household">Household Essentials / 家庭生活用品</option>
              <option value="gifts">Corporate Gifts / 礼品定制</option>
              <option value="appliances">Small Appliances / 生活电器</option>
              <option value="multi_category">Multi-category / 综合品类</option>
            </select>
          </div>
          <div className="flex flex-col gap-y-1">
            <label htmlFor="register-purchase-purpose" className="text-xs text-ui-fg-subtle">
              Primary purchase purpose / 采购用途
            </label>
            <select
              id="register-purchase-purpose"
              name="purchase_purpose"
              defaultValue="personal_retail"
              className="rounded border border-ui-border-base px-3 py-2 text-sm"
              data-testid="purchase-purpose-select"
            >
              <option value="personal_retail">Personal retail / 个人自用</option>
              <option value="enterprise_procurement">Enterprise procurement / 企业集采</option>
              <option value="corporate_gifting">Corporate gifting / 企业礼品</option>
              <option value="distributor_resale">Distributor resale / 渠道经销</option>
            </select>
          </div>
          <label className="flex items-start gap-2 mt-2 text-xs text-ui-fg-subtle">
            <input
              type="checkbox"
              name="privacy_consent"
              required
              defaultChecked={false}
              data-testid="privacy-consent-checkbox"
            />
            <span>
              I consent to storing my profile information for account service and personalized sourcing. / 同意按隐私条款保存注册与采购画像资料。
            </span>
          </label>
        </div>
        <ErrorMessage error={message} data-testid="register-error" />
        <span className="text-center text-ui-fg-base text-small-regular mt-6">
          By creating an account, you agree to Medusa Store&apos;s{" "}
          <LocalizedClientLink
            href="/content/privacy-policy"
            className="underline"
          >
            Privacy Policy
          </LocalizedClientLink>{" "}
          and{" "}
          <LocalizedClientLink
            href="/content/terms-of-use"
            className="underline"
          >
            Terms of Use
          </LocalizedClientLink>
          .
        </span>
        <SubmitButton className="w-full mt-6" data-testid="register-button">
          Join
        </SubmitButton>
      </form>
      <span className="text-center text-ui-fg-base text-small-regular mt-6">
        Already a member?{" "}
        <button
          onClick={() => setCurrentView(LOGIN_VIEW.SIGN_IN)}
          className="underline"
        >
          Sign in
        </button>
        .
      </span>
    </div>
  )
}

export default Register
