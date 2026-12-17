/**
 * Countries (ISO 3166-1 alpha-2) and languages (ISO 639-1) with their English names, sorted by name.
 * The names are written out on purpose: Intl.DisplayNames differs between Node and browsers
 * ("Cabo Verde" / "Cape Verde"), which changes the order and breaks hydration.
 */

const pairs = (list: string) => list.split("|").map((entry) => entry.split(":") as [string, string]);

const COUNTRY_NAMES = pairs(
  "AF:Afghanistan|AL:Albania|DZ:Algeria|AD:Andorra|AO:Angola|AG:Antigua & Barbuda|AR:Argentina|AM:Armenia|AU:Australia|" +
  "AT:Austria|AZ:Azerbaijan|BS:Bahamas|BH:Bahrain|BD:Bangladesh|BB:Barbados|BY:Belarus|BE:Belgium|BZ:Belize|BJ:Benin|" +
  "BT:Bhutan|BO:Bolivia|BA:Bosnia & Herzegovina|BW:Botswana|BR:Brazil|BN:Brunei|BG:Bulgaria|BF:Burkina Faso|BI:Burundi|" +
  "KH:Cambodia|CM:Cameroon|CA:Canada|CV:Cape Verde|CF:Central African Republic|TD:Chad|CL:Chile|CN:China|CO:Colombia|" +
  "KM:Comoros|CG:Congo - Brazzaville|CD:Congo - Kinshasa|CR:Costa Rica|CI:Côte d’Ivoire|HR:Croatia|CU:Cuba|CY:Cyprus|" +
  "CZ:Czechia|DK:Denmark|DJ:Djibouti|DM:Dominica|DO:Dominican Republic|EC:Ecuador|EG:Egypt|SV:El Salvador|" +
  "GQ:Equatorial Guinea|ER:Eritrea|EE:Estonia|SZ:Eswatini|ET:Ethiopia|FJ:Fiji|FI:Finland|FR:France|GA:Gabon|GM:Gambia|" +
  "GE:Georgia|DE:Germany|GH:Ghana|GR:Greece|GD:Grenada|GT:Guatemala|GN:Guinea|GW:Guinea-Bissau|GY:Guyana|HT:Haiti|" +
  "HN:Honduras|HK:Hong Kong SAR China|HU:Hungary|IS:Iceland|IN:India|ID:Indonesia|IR:Iran|IQ:Iraq|IE:Ireland|IL:Israel|" +
  "IT:Italy|JM:Jamaica|JP:Japan|JO:Jordan|KZ:Kazakhstan|KE:Kenya|KI:Kiribati|XK:Kosovo|KW:Kuwait|KG:Kyrgyzstan|LA:Laos|" +
  "LV:Latvia|LB:Lebanon|LS:Lesotho|LR:Liberia|LY:Libya|LI:Liechtenstein|LT:Lithuania|LU:Luxembourg|MG:Madagascar|MW:Malawi|" +
  "MY:Malaysia|MV:Maldives|ML:Mali|MT:Malta|MH:Marshall Islands|MR:Mauritania|MU:Mauritius|MX:Mexico|FM:Micronesia|" +
  "MD:Moldova|MC:Monaco|MN:Mongolia|ME:Montenegro|MA:Morocco|MZ:Mozambique|MM:Myanmar (Burma)|NA:Namibia|NR:Nauru|NP:Nepal|" +
  "NL:Netherlands|NZ:New Zealand|NI:Nicaragua|NE:Niger|NG:Nigeria|KP:North Korea|MK:North Macedonia|NO:Norway|OM:Oman|" +
  "PK:Pakistan|PW:Palau|PS:Palestinian Territories|PA:Panama|PG:Papua New Guinea|PY:Paraguay|PE:Peru|PH:Philippines|" +
  "PL:Poland|PT:Portugal|QA:Qatar|RO:Romania|RU:Russia|RW:Rwanda|WS:Samoa|SM:San Marino|ST:São Tomé & Príncipe|" +
  "SA:Saudi Arabia|SN:Senegal|RS:Serbia|SC:Seychelles|SL:Sierra Leone|SG:Singapore|SK:Slovakia|SI:Slovenia|" +
  "SB:Solomon Islands|SO:Somalia|ZA:South Africa|KR:South Korea|SS:South Sudan|ES:Spain|LK:Sri Lanka|KN:St. Kitts & Nevis|" +
  "LC:St. Lucia|VC:St. Vincent & Grenadines|SD:Sudan|SR:Suriname|SE:Sweden|CH:Switzerland|SY:Syria|TW:Taiwan|TJ:Tajikistan|" +
  "TZ:Tanzania|TH:Thailand|TL:Timor-Leste|TG:Togo|TO:Tonga|TT:Trinidad & Tobago|TN:Tunisia|TR:Türkiye|TM:Turkmenistan|" +
  "TV:Tuvalu|UG:Uganda|UA:Ukraine|AE:United Arab Emirates|GB:United Kingdom|US:United States|UY:Uruguay|UZ:Uzbekistan|" +
  "VU:Vanuatu|VA:Vatican City|VE:Venezuela|VN:Vietnam|YE:Yemen|ZM:Zambia|ZW:Zimbabwe",
);

export type Country = { code: string; name: string; flag: string };

const flag = (code: string) => String.fromCodePoint(...Array.from(code).map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

export const COUNTRIES: Country[] = COUNTRY_NAMES.map(([code, name]) => ({ code, name, flag: flag(code) }));

const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
export const COUNTRY_CODE_SET = new Set(COUNTRIES.map((c) => c.code));
export const getCountry = (code?: string | null) => (code ? (COUNTRY_BY_CODE.get(code) ?? null) : null);

const LANGUAGE_NAMES = pairs(
  "sq:Albanian|am:Amharic|ar:Arabic|hy:Armenian|az:Azerbaijani|bn:Bangla|bs:Bosnian|bg:Bulgarian|zh:Chinese|hr:Croatian|" +
  "cs:Czech|da:Danish|nl:Dutch|en:English|et:Estonian|tl:Filipino|fi:Finnish|fr:French|ka:Georgian|de:German|el:Greek|" +
  "he:Hebrew|hi:Hindi|hu:Hungarian|id:Indonesian|it:Italian|ja:Japanese|kk:Kazakh|ko:Korean|ku:Kurdish|lv:Latvian|" +
  "lt:Lithuanian|ms:Malay|no:Norwegian|fa:Persian|pl:Polish|pt:Portuguese|ro:Romanian|ru:Russian|sr:Serbian|sk:Slovak|" +
  "sl:Slovenian|es:Spanish|sw:Swahili|sv:Swedish|th:Thai|tr:Turkish|uk:Ukrainian|ur:Urdu|uz:Uzbek|vi:Vietnamese",
);

export type Language = { code: string; name: string };
export const LANGUAGES: Language[] = LANGUAGE_NAMES.map(([code, name]) => ({ code, name }));
export const LANGUAGE_CODE_SET = new Set(LANGUAGES.map((l) => l.code));
const LANGUAGE_BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));
export const languageName = (code: string) => LANGUAGE_BY_CODE.get(code)?.name ?? code;
