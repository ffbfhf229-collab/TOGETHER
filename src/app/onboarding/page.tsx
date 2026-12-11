import { headers } from "next/headers";
import { COUNTRIES, LANGUAGES } from "@/lib/geo";
import { OnboardingFlow } from "./flow";

/** Pre-fills country and languages from the browser's Accept-Language header. */
export default async function OnboardingPage() {
  const accept = (await headers()).get("accept-language") ?? "";
  const tags = accept.split(",").map((t) => t.split(";")[0].trim()).filter(Boolean).slice(0, 8);
  const languages = Array.from(new Set(tags.map((t) => t.split("-")[0].toLowerCase()))).filter((c) => LANGUAGES.some((l) => l.code === c)).slice(0, 3);
  const countryCode = tags.map((t) => t.split("-")[1]?.toUpperCase()).find((r) => r && COUNTRIES.some((c) => c.code === r)) ?? "";
  return <OnboardingFlow defaults={{ countryCode, languages }} />;
}
