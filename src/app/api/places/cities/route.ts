import { handler } from "@/server/api";
import { searchCities, placesAvailable } from "@/server/places";

/** ?country=DE&q=bam → up to 12 matching cities of that country. Never takes free text as a place. */
export const GET = handler({ auth: "user", limit: "search" }, async ({ db, query }) => {
  const country = (query.get("country") ?? "").toUpperCase();
  const q = (query.get("q") ?? "").slice(0, 80);
  return db(async (tx) => {
    const available = await placesAvailable(tx);
    return { available, items: available ? await searchCities(tx, country, q) : [], attribution: "Place data © GeoNames (geonames.org), CC BY 4.0" };
  });
});
