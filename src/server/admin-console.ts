import "server-only";
import { env } from "./env";
import { adminDestination } from "./admin-destination.mjs";

export const adminConsoleUrl = () => adminDestination(process.env.ADMIN_DASHBOARD_URL, {
  production: process.env.NODE_ENV === "production",
  appUrl: env.appUrl,
});
