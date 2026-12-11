/** Countries (ISO 3166-1 alpha-2) and languages (ISO 639-1), names from Intl. */

const COUNTRY_CODES = (
  "AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ " +
  "CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM " +
  "FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE " +
  "KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN " +
  "MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS " +
  "RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV " +
  "TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW"
).split(" ");

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

export type Country = { code: string; name: string; flag: string };

const flag = (code: string) => String.fromCodePoint(...Array.from(code).map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

export const COUNTRIES: Country[] = COUNTRY_CODES.map((code) => ({
  code,
  name: code === "XK" ? "Kosovo" : (regionNames.of(code) ?? code),
  flag: flag(code),
})).sort((a, b) => a.name.localeCompare(b.name, "en"));

const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
export const COUNTRY_CODE_SET = new Set(COUNTRY_CODES);
export const getCountry = (code?: string | null) => (code ? (COUNTRY_BY_CODE.get(code) ?? null) : null);

const LANGUAGE_CODES = [
  "en", "de", "ru", "uk", "fr", "es", "it", "pt", "nl", "pl", "tr", "ar", "fa", "he", "hi", "ur", "bn",
  "zh", "ja", "ko", "vi", "th", "id", "ms", "tl", "sv", "no", "da", "fi", "cs", "sk", "hu", "ro", "bg",
  "el", "sr", "hr", "bs", "sl", "sq", "lt", "lv", "et", "ka", "hy", "az", "kk", "uz", "ku", "sw", "am",
];

export type Language = { code: string; name: string };
export const LANGUAGES: Language[] = LANGUAGE_CODES.map((code) => ({ code, name: languageNames.of(code) ?? code })).sort((a, b) =>
  a.name.localeCompare(b.name, "en"),
);
export const LANGUAGE_CODE_SET = new Set(LANGUAGE_CODES);
const LANGUAGE_BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));
export const languageName = (code: string) => LANGUAGE_BY_CODE.get(code)?.name ?? code;
