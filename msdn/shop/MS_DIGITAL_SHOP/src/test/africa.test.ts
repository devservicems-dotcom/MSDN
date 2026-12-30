import { describe, expect, it } from "vitest";
import { AFRICAN_COUNTRIES, countryFromSlug, countrySlug, findCountry } from "@/lib/africa";

describe("couverture Afrique", () => {
  it("couvre les 54 pays africains, pas seulement le Niger", () => {
    expect(AFRICAN_COUNTRIES).toHaveLength(54);
    expect(new Set(AFRICAN_COUNTRIES.map((c) => c.code)).size).toBe(54);
    expect(findCountry("Niger")?.dial).toBe("+227");
  });

  it("reconnaît un pays écrit à la main par une boutique", () => {
    expect(findCountry("cote d'ivoire")?.code).toBe("CI");
    expect(findCountry("  BÉNIN ")?.code).toBe("BJ");
    expect(findCountry("Niamey, Niger")?.code).toBe("NE");
    expect(findCountry("")).toBeNull();
  });

  it("donne à chaque pays une adresse de page stable", () => {
    for (const c of AFRICAN_COUNTRIES) {
      expect(countryFromSlug(countrySlug(c))?.code).toBe(c.code);
    }
    expect(countrySlug(findCountry("Côte d’Ivoire")!)).toBe("cote-d-ivoire");
  });
});
