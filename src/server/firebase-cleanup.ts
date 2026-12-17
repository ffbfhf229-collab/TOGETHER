import 'server-only';
import { asSystem } from './db';
import { firebaseEnabled } from './firebase';
import { firebaseAuth } from './firebase-provider.mjs';

export async function drainFirebaseDeletions() {
  if (!firebaseEnabled()) return;
  const rows = await asSystem(tx => tx<{ uid: string }[]>`select uid from public.firebase_deletion_queue order by created_at limit 10`);
  for (const { uid } of rows) {
    let removed = false;
    try { await firebaseAuth().deleteUser(uid); removed = true; }
    catch (e) { removed = (e as { code?: string }).code === 'auth/user-not-found'; }
    await asSystem(async tx => {
      if (removed) await tx`delete from public.firebase_deletion_queue where uid = ${uid}`;
      else await tx`update public.firebase_deletion_queue set attempts = attempts + 1, last_attempt_at = now() where uid = ${uid}`;
    });
    if (!removed) console.error('[auth] Provider account deletion remains queued for retry.');
  }
}
