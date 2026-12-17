// Starts everything the admin browser tests need and returns the teardown.
import { adminEnv, createFakeState, dropDatabase, seed, setupDatabase, startAdmin, startFakeProviders, stopAdmin, testKeys } from "../harness.mjs";

export const UI_PORT = 3195;

export default async function globalSetup() {
  const { db, sql, url } = await setupDatabase();
  let fake = null;
  let server = null;
  const teardown = async () => {
    await stopAdmin(server);
    await fake?.close();
    await sql.end({ timeout: 5 }).catch(() => {});
    if (!process.env.KEEP_ADMIN_TEST_DB) await dropDatabase().catch(() => {});
    if (db && !db.reused) await db.stop();
  };
  try {
    await seed(sql);
    fake = await startFakeProviders(createFakeState());
    const env = await adminEnv({ port: UI_PORT, dbUrl: url, fakeBase: fake.base, keys: testKeys() });
    server = await startAdmin({ port: UI_PORT, env, logName: "admin-ui-test-server.log" });
  } catch (e) {
    await teardown();
    throw e;
  }
  return teardown;
}
