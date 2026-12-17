# TOGETHER premium redesign · 12 December 2026

## Inspection

The existing product is Next.js 16.5 / React 19, TypeScript, Tailwind 4, SWR and Motion 15. The member app uses server-validated HTTP-only sessions, Firebase identity verification when configured, PostgreSQL transactions and row-level security. Its API wrapper checks member/staff/admin roles. The separate `together-admin` Next.js app uses owner-only authentication, its own hashed sessions, CSRF, same-origin checks, MFA, expiration and an append-only audit trail. Main-app administrator membership must never confer owner access.

The source already contains broad functionality and a prior glass design. This iteration preserves routes, data models, all flows, preferences and existing uncommitted changes. Before editing, both source trees were copied to `_backup/premium-redesign-20261212` outside the app. No database or credentials are copied into the deliverable.

## Visual direction: Common ground

Warm ivory and ink canvases, crisp blue actions, a restrained mint secondary accent, editorial display type, generous spacing and subtle surface depth. Content is solid; overlays use limited blur. The member product is expressive and photographic. The console is a precise workspace with a branded sidebar, metric hierarchy, clear filters and consistent dense tables. Both retain light/dark themes and existing accessibility preferences.

## Implementation sequence

1. Establish reusable tokens, controls, cards, fields, page introductions, overlays and reduced-motion behavior.
2. Recompose landing and authentication, navigation, feed and composer. Apply the system to discovery, friends, activities, profiles, communities, clubs, events, dashboard, messages, notifications, settings and secondary flows.
3. Use the existing Motion dependency for consistent transitions; transform/opacity entrance, selected-navigation feedback, modal/menu/notification transitions, loading and subtle interaction feedback.
4. Redesign the separate admin shell, sign-in, overview, metric cards, charts, filters, tables, user details, activity and dialogs through its shared components. Preserve all actual data and missing-integration states.
5. Add an active-admin-only launcher with a second action that is authorized again on the server and audited. Use a configured, validated console URL. Keep the existing independent owner sign-in and MFA.
6. Verify types, lint, production builds, API permissions and existing feature tests; visually inspect both themes across desktop, laptop, tablet and phone. Document exact results and limitations.

## Acceptance

No fabricated production statistics, no removed flows, no schema migration, no Firebase/Neon credential changes, no authorization through UI visibility, no horizontal document overflow at 375/390/768/1024/1440 pixels. New navigation must work by keyboard and on touch. System reduced motion always takes precedence. Tests use local throwaway accounts/databases and test providers; real payments, emails and deployments are excluded.
