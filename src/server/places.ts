import "server-only";
import type { Tx } from "./db";
import { badRequest } from "./errors";
import { getCountry } from "@/lib/geo";

/**
 * Structured places. Cities come from GeoNames (see db/places/README.md) and are
 * referenced by their GeoNames id; members can't create cities by typing.
 */

export type City = { id: number; name: string; region: string | null; countryCode: string };

/** Same normalisation as scripts/lib/places.mjs, so "Köln", "koln" and "Cologne" match. */
export function placeKey(text: string) {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss").replace(/ł/g, "l").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/đ/g, "d").replace(/ı/g, "i")
    .replace(/[’'`´.]/g, "")
    .replace(/[\s\-_/,()]+/g, " ")
    .trim();
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Cities of one country matching what was typed, biggest and best matches first. */
export async function searchCities(tx: Tx, countryCode: string, q: string, limit = 12): Promise<City[]> {
  if (!/^[A-Z]{2}$/.test(countryCode)) return [];
  const key = escapeLike(placeKey(q).slice(0, 60));
  const rows = key
    ? await tx<{ id: number; name: string; admin1: string | null; country_code: string }[]>`
        select id, name, admin1, country_code from public.places_cities
         where country_code = ${countryCode} and search like ${`%${key}%`}
         order by (search like ${`${key}%`} or search like ${`%|${key}%`}) desc, population desc
         limit ${limit}`
    : await tx<{ id: number; name: string; admin1: string | null; country_code: string }[]>`
        select id, name, admin1, country_code from public.places_cities
         where country_code = ${countryCode} order by population desc limit ${limit}`;
  return rows.map((r) => ({ id: r.id, name: r.name, region: r.admin1, countryCode: r.country_code }));
}

export async function cityById(tx: Tx, id: number): Promise<City | null> {
  const [r] = await tx<{ id: number; name: string; admin1: string | null; country_code: string }[]>`
    select id, name, admin1, country_code from public.places_cities where id = ${id}`;
  return r ? { id: r.id, name: r.name, region: r.admin1, countryCode: r.country_code } : null;
}

/** Whether the city list is loaded (city selection is unavailable otherwise). */
export async function placesAvailable(tx: Tx) {
  const [r] = await tx<{ ok: boolean }[]>`select exists (select 1 from public.places_cities) as ok`;
  return r.ok;
}

/**
 * Resolves a city id sent by the browser. It must exist and belong to the chosen
 * country; returns the canonical name to store next to the id for display.
 */
export async function resolveCity(tx: Tx, cityId: number, countryCode: string | null, field = "cityId"): Promise<City> {
  const city = await cityById(tx, cityId);
  if (!city) throw badRequest("Choose a city from the list.", { [field]: "Choose a city from the list" });
  if (countryCode && city.countryCode !== countryCode) {
    throw badRequest(`${city.name} isn't in ${getCountry(countryCode)?.name ?? countryCode}.`, { [field]: "City and country don't match" });
  }
  return city;
}

export type PlaceInput = { cityId?: number | null; city?: string | null; countryCode?: string | null };
export type ResolvedPlace = { cityId: number | null; city: string; region: string | null; countryCode: string };

/**
 * Turns what a form sent into a canonical place. A city id from the picker is checked
 * against the country; a typed name (older apps, API clients) must match a known city
 * of that country exactly (name, ASCII name or an alternate name), otherwise it is refused.
 * Only when no city list is loaded at all is the typed name kept as it was.
 */
export async function resolvePlace(tx: Tx, input: PlaceInput, field = "city"): Promise<ResolvedPlace> {
  const cc = input.countryCode ?? null;
  if (!cc) throw badRequest("Choose a country first.", { countryCode: "Choose a country" });
  if (input.cityId) {
    const c = await resolveCity(tx, input.cityId, cc, field);
    return { cityId: c.id, city: c.name, region: c.region, countryCode: c.countryCode };
  }
  const typed = (input.city ?? "").trim();
  if (!typed) throw badRequest("Choose a city from the list.", { [field]: "Choose a city from the list" });
  if (!(await placesAvailable(tx))) return { cityId: null, city: typed, region: null, countryCode: cc };
  const key = escapeLike(placeKey(typed));
  const [r] = await tx<{ id: number; name: string; admin1: string | null }[]>`
    select id, name, admin1 from public.places_cities
     where country_code = ${cc} and ('|' || search || '|') like ${`%|${key}|%`}
     order by population desc limit 1`;
  if (!r) {
    throw badRequest(`We couldn't find "${typed.slice(0, 40)}" in ${getCountry(cc)?.name ?? cc}. Choose a city from the list.`, { [field]: "Choose a city from the list" });
  }
  return { cityId: r.id, city: r.name, region: r.admin1, countryCode: cc };
}
