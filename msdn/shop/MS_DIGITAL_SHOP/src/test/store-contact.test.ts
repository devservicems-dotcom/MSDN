import { describe, expect, it } from "vitest";
import { telLink, whatsappLink } from "@/lib/store-contact";

describe("store contact links", () => {
  it("builds a wa.me link from a phone typed with spaces and +", () => {
    expect(whatsappLink("+227 90 00 00 00")).toBe("https://wa.me/22790000000");
  });

  it("adds the Niger country code to a local 8-digit number", () => {
    expect(whatsappLink("78 94 83 69")).toBe("https://wa.me/22778948369");
    expect(whatsappLink("0022790000000")).toBe("https://wa.me/22790000000");
  });

  it("returns an empty link when there is no number", () => {
    expect(whatsappLink("")).toBe("");
    expect(telLink("")).toBe("");
  });

  it("keeps the + in tel links", () => {
    expect(telLink("+227 90 00 00 00")).toBe("tel:+22790000000");
  });
});
