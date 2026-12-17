// Cities for structured location selection.
//
// Source: GeoNames (https://www.geonames.org), "cities5000" export: every populated place with
// 5,000+ residents, plus "admin1CodesASCII" for region names. License: CC BY 4.0
// (attribution: "GeoNames, geonames.org"). The processed copy lives in db/places/cities.tsv.gz,
// so deploys don't call GeoNames. Rebuild it with:
//   node scripts/import-places.mjs --build <cities5000.txt> <admin1CodesASCII.txt>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { APP_DIR } from "./env.mjs";

export const PLACES_FILE = path.join(APP_DIR, "db", "places", "cities.tsv.gz");
export const PLACES_SOURCE = "GeoNames cities5000 (geonames.org, CC BY 4.0)";

/** Lower-case, accent-free form used for search. Keeps other writing systems as they are. */
export function placeKey(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss").replace(/ł/g, "l").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/đ/g, "d").replace(/ı/g, "i")
    .replace(/[’'`´.]/g, "")
    .replace(/[\s\-_/,()]+/g, " ")
    .trim();
}

// Sections of cities, historical, abandoned and destroyed places are not places to live in.
const SKIP_FEATURES = new Set(["PPLX", "PPLH", "PPLQ", "PPLW", "PPLCH"]);

/** Turns the raw GeoNames files into the compact, sorted TSV the app ships with. */
export function buildPlaces(citiesTxt, admin1Txt) {
  const regions = new Map();
  for (const line of fs.readFileSync(admin1Txt, "utf8").split("\n")) {
    const [code, name] = line.split("\t");
    if (code && name) regions.set(code, name);
  }
  const out = [];
  for (const line of fs.readFileSync(citiesTxt, "utf8").split("\n")) {
    const f = line.split("\t");
    if (f.length < 19) continue;
    const [id, name, ascii, alternates, lat, lng, fclass, fcode, cc, , admin1, , , , population] = f;
    if (fclass !== "P" || SKIP_FEATURES.has(fcode) || !/^[A-Z]{2}$/.test(cc) || !/^\d+$/.test(id)) continue;
    const clean = (s) => s.replace(/[\t\n\r]/g, " ").trim();
    const keys = new Set([placeKey(name), placeKey(ascii)]);
    // Alternate names and transliterations (skip codes, links and airport identifiers): up to 30
    // in Latin script and up to 30 in other writing systems, so "Москва" finds Moscow too.
    let latin = 0, other = 0;
    for (const alt of (alternates || "").split(",")) {
      const a = alt.trim();
      if (!a || a.length > 60 || /^[A-Z0-9]{2,5}$/.test(a) || /https?:|\d{3,}/.test(a)) continue;
      const isLatin = /^[\p{Script=Latin}\p{M}\s\d.\x27’-]+$/u.test(a);
      if (isLatin ? latin++ >= 30 : other++ >= 30) continue;
      keys.add(placeKey(a));
    }
    keys.delete("");
    const search = [...keys].join("|").slice(0, 2500);
    out.push([id, clean(name), clean(ascii || name), cc, clean(regions.get(`${cc}.${admin1}`) || ""), Number(population) || 0, Number(lat).toFixed(4), Number(lng).toFixed(4), search].join("\t"));
  }
  out.sort((a, b) => Number(a.split("\t")[0]) - Number(b.split("\t")[0]));
  fs.mkdirSync(path.dirname(PLACES_FILE), { recursive: true });
  fs.writeFileSync(PLACES_FILE, zlib.gzipSync(out.join("\n") + "\n", { level: 9 }));
  return out.length;
}

function readPlaces() {
  if (!fs.existsSync(PLACES_FILE)) return null;
  const text = zlib.gunzipSync(fs.readFileSync(PLACES_FILE)).toString("utf8");
  return text.split("\n").filter(Boolean).map((line) => {
    const [id, name, ascii, cc, region, population, lat, lng, search] = line.split("\t");
    return { id: Number(id), name, ascii_name: ascii, country_code: cc, admin1: region || null, population: Number(population), lat: Number(lat), lng: Number(lng), search };
  });
}

/**
 * Loads the shipped city list when the table is empty or out of date (compared by a
 * checksum of the file). Upserts by GeoNames id, so references from profiles, clubs,
 * communities and events stay valid. Runs as the database owner during migrate.
 */
export async function importPlacesIfNeeded(sql, log = () => {}) {
  if (!fs.existsSync(PLACES_FILE)) {
    log("places: db/places/cities.tsv.gz not found, city selection stays unavailable");
    return 0;
  }
  const stat = fs.statSync(PLACES_FILE);
  const version = `${stat.size}`;
  const [meta] = await sql`select value from public.places_meta where key = 'version'`;
  const [{ n }] = await sql`select count(*)::int as n from public.places_cities`;
  if (meta?.value === version && n > 0) return 0;
  const rows = readPlaces();
  for (let i = 0; i < rows.length; i += 2000) {
    const chunk = rows.slice(i, i + 2000);
    await sql`
      insert into public.places_cities ${sql(chunk, "id", "name", "ascii_name", "country_code", "admin1", "population", "lat", "lng", "search")}
      on conflict (id) do update set name = excluded.name, ascii_name = excluded.ascii_name, country_code = excluded.country_code,
        admin1 = excluded.admin1, population = excluded.population, lat = excluded.lat, lng = excluded.lng, search = excluded.search`;
  }
  for (const [key, value] of [["version", version], ["source", PLACES_SOURCE], ["count", String(rows.length)]]) {
    await sql`insert into public.places_meta (key, value) values (${key}, ${value})
              on conflict (key) do update set value = excluded.value, updated_at = now()`;
  }
  log(`places: loaded ${rows.length} cities`);
  return rows.length;
}
