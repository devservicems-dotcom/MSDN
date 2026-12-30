// The 54 African countries MS CHOP serves, with the dialling code used for phone hints.
export interface AfricanCountry {
  code: string;
  name: string;
  dial: string;
  region: "Ouest" | "Centre" | "Est" | "Nord" | "Australe";
}

export const AFRICAN_COUNTRIES: ReadonlyArray<AfricanCountry> = [
  { code: "DZ", name: "Algérie", dial: "+213", region: "Nord" },
  { code: "AO", name: "Angola", dial: "+244", region: "Australe" },
  { code: "BJ", name: "Bénin", dial: "+229", region: "Ouest" },
  { code: "BW", name: "Botswana", dial: "+267", region: "Australe" },
  { code: "BF", name: "Burkina Faso", dial: "+226", region: "Ouest" },
  { code: "BI", name: "Burundi", dial: "+257", region: "Est" },
  { code: "CV", name: "Cap-Vert", dial: "+238", region: "Ouest" },
  { code: "CM", name: "Cameroun", dial: "+237", region: "Centre" },
  { code: "CF", name: "Centrafrique", dial: "+236", region: "Centre" },
  { code: "KM", name: "Comores", dial: "+269", region: "Est" },
  { code: "CG", name: "Congo", dial: "+242", region: "Centre" },
  { code: "CD", name: "RD Congo", dial: "+243", region: "Centre" },
  { code: "CI", name: "Côte d’Ivoire", dial: "+225", region: "Ouest" },
  { code: "DJ", name: "Djibouti", dial: "+253", region: "Est" },
  { code: "EG", name: "Égypte", dial: "+20", region: "Nord" },
  { code: "ER", name: "Érythrée", dial: "+291", region: "Est" },
  { code: "SZ", name: "Eswatini", dial: "+268", region: "Australe" },
  { code: "ET", name: "Éthiopie", dial: "+251", region: "Est" },
  { code: "GA", name: "Gabon", dial: "+241", region: "Centre" },
  { code: "GM", name: "Gambie", dial: "+220", region: "Ouest" },
  { code: "GH", name: "Ghana", dial: "+233", region: "Ouest" },
  { code: "GN", name: "Guinée", dial: "+224", region: "Ouest" },
  { code: "GW", name: "Guinée-Bissau", dial: "+245", region: "Ouest" },
  { code: "GQ", name: "Guinée équatoriale", dial: "+240", region: "Centre" },
  { code: "KE", name: "Kenya", dial: "+254", region: "Est" },
  { code: "LS", name: "Lesotho", dial: "+266", region: "Australe" },
  { code: "LR", name: "Liberia", dial: "+231", region: "Ouest" },
  { code: "LY", name: "Libye", dial: "+218", region: "Nord" },
  { code: "MG", name: "Madagascar", dial: "+261", region: "Est" },
  { code: "MW", name: "Malawi", dial: "+265", region: "Australe" },
  { code: "ML", name: "Mali", dial: "+223", region: "Ouest" },
  { code: "MA", name: "Maroc", dial: "+212", region: "Nord" },
  { code: "MU", name: "Maurice", dial: "+230", region: "Est" },
  { code: "MR", name: "Mauritanie", dial: "+222", region: "Ouest" },
  { code: "MZ", name: "Mozambique", dial: "+258", region: "Australe" },
  { code: "NA", name: "Namibie", dial: "+264", region: "Australe" },
  { code: "NE", name: "Niger", dial: "+227", region: "Ouest" },
  { code: "NG", name: "Nigeria", dial: "+234", region: "Ouest" },
  { code: "UG", name: "Ouganda", dial: "+256", region: "Est" },
  { code: "RW", name: "Rwanda", dial: "+250", region: "Est" },
  { code: "ST", name: "Sao Tomé-et-Principe", dial: "+239", region: "Centre" },
  { code: "SN", name: "Sénégal", dial: "+221", region: "Ouest" },
  { code: "SC", name: "Seychelles", dial: "+248", region: "Est" },
  { code: "SL", name: "Sierra Leone", dial: "+232", region: "Ouest" },
  { code: "SO", name: "Somalie", dial: "+252", region: "Est" },
  { code: "ZA", name: "Afrique du Sud", dial: "+27", region: "Australe" },
  { code: "SS", name: "Soudan du Sud", dial: "+211", region: "Est" },
  { code: "SD", name: "Soudan", dial: "+249", region: "Nord" },
  { code: "TZ", name: "Tanzanie", dial: "+255", region: "Est" },
  { code: "TD", name: "Tchad", dial: "+235", region: "Centre" },
  { code: "TG", name: "Togo", dial: "+228", region: "Ouest" },
  { code: "TN", name: "Tunisie", dial: "+216", region: "Nord" },
  { code: "ZM", name: "Zambie", dial: "+260", region: "Australe" },
  { code: "ZW", name: "Zimbabwe", dial: "+263", region: "Australe" },
];

function plain(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/gu, "")
    .replaceAll("’", "'")
    .toLowerCase()
    .trim();
}

/** The country a free-text value names (stores wrote their country by hand), or null. */
export function findCountry(value: string | null | undefined): AfricanCountry | null {
  if (value === null || value === undefined || value.trim() === "") {
    return null;
  }
  const wanted = plain(value);
  return (
    AFRICAN_COUNTRIES.find((c) => plain(c.name) === wanted || c.code.toLowerCase() === wanted) ??
    AFRICAN_COUNTRIES.find((c) => wanted.includes(plain(c.name))) ??
    null
  );
}

/** Flag emoji of a two-letter country code. */
export function flagOf(code: string): string {
  return [...code.toUpperCase()].map((ch) => String.fromCodePoint(0x1f1a5 + ch.charCodeAt(0))).join("");
}

/** URL slug of a country name: "Côte d’Ivoire" → "cote-d-ivoire". */
export function countrySlug(country: AfricanCountry): string {
  return plain(country.name).replaceAll(/[^a-z0-9]+/gu, "-").replaceAll(/^-|-$/gu, "");
}

export function countryFromSlug(slug: string): AfricanCountry | null {
  return AFRICAN_COUNTRIES.find((c) => countrySlug(c) === slug.toLowerCase()) ?? null;
}
