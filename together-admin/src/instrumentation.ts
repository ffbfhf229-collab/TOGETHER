/**
 * The admin has no startup work. This file must exist: turbopack.root is the
 * parent folder (04_APP, for its node_modules), and without an instrumentation
 * file of its own Turbopack would load the main app's src/instrumentation.ts,
 * which starts the main app's background jobs and can't build here.
 */
export function register() {}
