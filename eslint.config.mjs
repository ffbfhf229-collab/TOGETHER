import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "together-admin/.next/**", "together-admin/test-results/**", "dashboard-admin/**", "out/**", "build/**", "next-env.d.ts", "test-results/**", "desktop/**", "public/downloads/**", "tools/**", "data/**", "release-out/**", "android/**/build/**", "android/.gradle/**"]),
]);
