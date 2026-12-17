#!/usr/bin/env node
// Builds or loads the city list used by location selection.
//   node scripts/import-places.mjs --build <cities5000.txt> <admin1CodesASCII.txt>   rebuild db/places/cities.tsv.gz
//   node scripts/import-places.mjs                                                  load it into the database now
// `npm run db:migrate` (and every app start) loads it automatically when the table is out of date.
import postgres from "postgres";
import { loadEnv, adminDatabaseUrl } from "./lib/env.mjs";
import { buildPlaces, importPlacesIfNeeded, PLACES_FILE } from "./lib/places.mjs";

if (process.argv[2] === "--build") {
  const [, , , cities, admin1] = process.argv;
  if (!cities || !admin1) {
    console.error("usage: node scripts/import-places.mjs --build <cities5000.txt> <admin1CodesASCII.txt>");
    process.exit(1);
  }
  const n = buildPlaces(cities, admin1);
  console.log(`✓ ${n} cities → ${PLACES_FILE}`);
} else {
  loadEnv();
  const sql = postgres(adminDatabaseUrl(process.env), { max: 1, onnotice: () => {} });
  try {
    const n = await importPlacesIfNeeded(sql, console.log);
    console.log(n ? `✓ loaded ${n} cities` : "✓ city list already up to date");
  } finally {
    await sql.end({ timeout: 2 });
  }
}
