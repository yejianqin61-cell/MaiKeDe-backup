/**
 * R-12 (用户画像与标签) deterministic customer tag rule engine checks.
 */
import { deriveCustomerTags } from "../customer-tags"

describe("deriveCustomerTags", () => {
  it("assigns enterprise_buyer when account_type is enterprise", () => {
    const tags = deriveCustomerTags({
      metadata: { account_type: "enterprise" },
    })
    expect(tags).toEqual(["enterprise_buyer"])
  })

  it("assigns enterprise_buyer when company_name is a non-empty string", () => {
    expect(
      deriveCustomerTags({
        metadata: { company_name: "Acme Medical Co." },
      })
    ).toEqual(["enterprise_buyer"])

    expect(
      deriveCustomerTags({
        metadata: { company_name: "  MedTech  " },
      })
    ).toEqual(["enterprise_buyer"])
  })

  it("assigns individual_buyer when neither account_type=enterprise nor non-empty company_name is present", () => {
    expect(deriveCustomerTags()).toEqual(["individual_buyer"])
    expect(deriveCustomerTags({})).toEqual(["individual_buyer"])
    expect(
      deriveCustomerTags({
        metadata: { account_type: "individual", company_name: "   " },
      })
    ).toEqual(["individual_buyer"])
    expect(
      deriveCustomerTags({
        metadata: { company_name: 12345 },
      })
    ).toEqual(["individual_buyer"])
  })

  it("adds normalized lowercase region:<code> tag when country_code is a non-empty string", () => {
    expect(
      deriveCustomerTags({
        metadata: { account_type: "enterprise", country_code: "US" },
      })
    ).toEqual(["enterprise_buyer", "region:us"])

    expect(
      deriveCustomerTags({
        metadata: { country_code: "  DE  " },
      })
    ).toEqual(["individual_buyer", "region:de"])
  })

  it("ignores empty, whitespace-only, or non-string country_code values", () => {
    expect(
      deriveCustomerTags({
        metadata: { country_code: "" },
      })
    ).toEqual(["individual_buyer"])

    expect(
      deriveCustomerTags({
        metadata: { country_code: "   " },
      })
    ).toEqual(["individual_buyer"])

    expect(
      deriveCustomerTags({
        metadata: { country_code: null },
      })
    ).toEqual(["individual_buyer"])
  })

  it("deduplicates derived and existing tags and returns a sorted list", () => {
    const tags = deriveCustomerTags({
      existingTags: [
        "vip",
        "enterprise_buyer",
        "region:us",
        "vip",
        "newsletter",
      ],
      metadata: {
        account_type: "enterprise",
        company_name: "Acme Corp",
        country_code: "US",
      },
    })

    expect(tags).toEqual([
      "enterprise_buyer",
      "newsletter",
      "region:us",
      "vip",
    ])
  })
})
