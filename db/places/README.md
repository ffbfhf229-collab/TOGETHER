# Cities

`cities.tsv.gz` is a processed copy of the GeoNames `cities5000` export (every populated place with
5,000 or more residents) with region names from `admin1CodesASCII.txt`, downloaded from
https://download.geonames.org/export/dump/ on 2026-12-16.

License: Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/).
Attribution: "Place data © GeoNames (geonames.org), CC BY 4.0". TOGETHER shows it under the city picker.

Changes made: historical, abandoned and destroyed places and city sections are left out; names are
kept as published; a lower-case, accent-free search field is added from the name, ASCII name and up
to 60 alternate names and transliterations.

`npm run db:migrate` loads the file into `public.places_cities` when it changed. Rebuild:
`node scripts/import-places.mjs --build <cities5000.txt> <admin1CodesASCII.txt>`.
