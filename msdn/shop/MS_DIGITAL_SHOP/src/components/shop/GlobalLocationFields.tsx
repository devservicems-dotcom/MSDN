import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type GlobalLocation = { country: string; region: string; city: string; zone: string };

type Country = { code: string; name: string; englishName: string };
type Region = { code: string; name: string; type: string };
type Geography = { countries: Country[]; regions: Record<string, Region[]> };

// Le catalogue (≈300 Ko) n'est chargé que lorsqu'un formulaire d'adresse est affiché.
let geographyPromise: Promise<Geography> | null = null;
function loadGeography(): Promise<Geography> {
  geographyPromise ??= import("@/lib/global-geography.json").then((m) => (m.default ?? m) as Geography);
  return geographyPromise;
}

const normalize = (value: string): string =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").replace(/[’ʼ']/gu, "'").trim().toLowerCase();

export function GlobalLocationFields({
  idPrefix,
  value,
  onChange,
  compact = false,
}: {
  idPrefix: string;
  value: GlobalLocation;
  onChange: (patch: Partial<GlobalLocation>) => void;
  compact?: boolean;
}): ReactElement {
  const [geo, setGeo] = useState<Geography | null>(null);
  const [cities, setCities] = useState<string[]>([]);
  const requestRef = useRef(0);

  useEffect(() => {
    let alive = true;
    void loadGeography().then((data) => {
      if (alive) setGeo(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  const country = useMemo(() => {
    const key = normalize(value.country || "Niger");
    return geo?.countries.find((c) => normalize(c.name) === key || normalize(c.englishName) === key);
  }, [geo, value.country]);
  const regions = country ? (geo?.regions[country.code] ?? []) : [];

  // Suggestions de villes à la demande (Open-Meteo, sans clé). La saisie libre reste toujours possible.
  useEffect(() => {
    const query = value.city.trim();
    if (!country || query.length < 2) {
      setCities([]);
      return;
    }
    const request = ++requestRef.current;
    const timer = window.setTimeout(() => {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=10&language=fr&countryCode=${country.code}`;
      fetch(url)
        .then((response) => (response.ok ? response.json() : { results: [] }))
        .then((data: { results?: Array<{ name?: string }> }) => {
          if (request !== requestRef.current) return;
          setCities([...new Set((data.results ?? []).map((r) => r.name ?? "").filter(Boolean))]);
        })
        .catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [country, value.city]);

  const labelClass = compact ? "text-xs text-muted-foreground" : "";
  const selectClass =
    "flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base md:text-sm";

  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${idPrefix}-country`} className={labelClass}>Pays</Label>
        <select
          id={`${idPrefix}-country`}
          className={selectClass}
          value={country?.name ?? value.country}
          onChange={(event) => onChange({ country: event.target.value, region: "", city: "" })}
        >
          {geo === null && <option value={value.country}>{value.country || "Chargement…"}</option>}
          {geo?.countries.map((c) => (
            <option key={c.code} value={c.name}>{c.name}</option>
          ))}
        </select>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${idPrefix}-region`} className={labelClass}>Région / province</Label>
        <Input
          id={`${idPrefix}-region`}
          list={`${idPrefix}-regions`}
          value={value.region}
          maxLength={100}
          placeholder="Choisir ou saisir"
          onChange={(event) => onChange({ region: event.target.value })}
        />
        <datalist id={`${idPrefix}-regions`}>
          {regions.map((r) => (
            <option key={r.code} value={r.name} />
          ))}
        </datalist>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${idPrefix}-city`} className={labelClass}>Ville / commune</Label>
        <Input
          id={`${idPrefix}-city`}
          list={`${idPrefix}-cities`}
          value={value.city}
          maxLength={80}
          placeholder="Saisis au moins 2 lettres"
          onChange={(event) => onChange({ city: event.target.value })}
        />
        <datalist id={`${idPrefix}-cities`}>
          {cities.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${idPrefix}-zone`} className={labelClass}>Quartier / secteur exact</Label>
        <Input
          id={`${idPrefix}-zone`}
          value={value.zone}
          maxLength={120}
          placeholder="Nom exact du quartier"
          onChange={(event) => onChange({ zone: event.target.value })}
        />
      </div>
    </div>
  );
}
