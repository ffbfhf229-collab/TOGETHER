import { handler } from "@/server/api";
import { asSystem } from "@/server/db";
import { deleteAccountSchema } from "@/lib/validation";
import { verifyPassword, sha256 } from "@/server/crypto";
import { clearSessionCookie } from "@/server/auth";
import { cancelAllForDeletedAccount } from "@/server/billing";
import { deleteStored } from "@/server/storage";
import { audit } from "@/server/notify";
import { sendMail } from "@/server/mail";
import { badRequest } from "@/server/errors";
import { firebaseEnabled, withFirebase } from '@/server/firebase';
import { firebaseLogin } from '@/server/firebase-provider.mjs';
import { drainFirebaseDeletions } from '@/server/firebase-cleanup';

/**
 * GDPR Art. 17: deletes the account and personal data for good.
 * Kept (anonymised): payment records required for bookkeeping (§147 AO), and
 * clubs/communities others still use (ownership moves on or the club is paused).
 */
export const POST = handler({ auth: "user", body: deleteAccountSchema, limit: "passwordReset" }, async ({ user, body }) => {
  const [row] = await asSystem((tx) => tx<{ password_hash: string | null; firebase_uid: string | null }[]>`select password_hash, firebase_uid from public.users where id = ${user.id}`);
  const passwordOk = firebaseEnabled()
    ? (await withFirebase(() => firebaseLogin(user.email, body.password))).uid === row?.firebase_uid
    : await verifyPassword(body.password, row?.password_hash ?? null);
  if (!passwordOk) {
    throw badRequest("Your password is incorrect.", { password: "Incorrect password" });
  }
  await cancelAllForDeletedAccount(user.id);

  const keys = await retryOnDeadlock(() => asSystem(async (tx) => {
    // Deletions touch rows shared with friends (friendships, chats, likes): two friends deleting at
    // the same moment would lock them in opposite order. One deletion at a time avoids that.
    await tx`select pg_advisory_xact_lock(hashtext('together:account-delete'))`;
    const id = user.id;
    // Direct and group chats this account was in; any that end up with nobody left are removed below.
    const chats = await tx<{ id: string }[]>`
      select m.conversation_id as id from public.conversation_members m
        join public.conversations c on c.id = m.conversation_id
       where m.user_id = ${id} and c.kind in ('direct', 'group')`;
    // Messages stay in the other people's chats, but without content (and without earlier versions).
    await tx`delete from public.message_edits where message_id in (select id from public.messages where sender_id = ${id})`;
    await tx`update public.messages set body = '', media_id = null, shared_post_id = null, status = 'deleted' where sender_id = ${id}`;

    // Communities: hand over to the longest-serving moderator, else member; empty ones are deleted.
    const owned = await tx<{ id: string }[]>`select id from public.communities where owner_id = ${id}`;
    for (const c of owned) {
      const [next] = await tx<{ user_id: string }[]>`
        select user_id from public.community_members
         where community_id = ${c.id} and user_id <> ${id} and status = 'active'
         order by (role = 'moderator') desc, joined_at asc limit 1`;
      if (next) {
        await tx`update public.community_members set role = 'owner' where community_id = ${c.id} and user_id = ${next.user_id}`;
        await tx`update public.communities set owner_id = ${next.user_id} where id = ${c.id}`;
      } else {
        await tx`delete from public.communities where id = ${c.id}`;
      }
    }
    // Clubs are real organisations: pause them until a new owner is verified.
    await tx`update public.clubs set status = case when status = 'verified' then 'suspended' else 'rejected' end,
                                     status_reason = 'The owner deleted their account. A new owner needs to be verified.'
              where owner_id = ${id}`;

    const media = await tx<{ storage_key: string }[]>`delete from public.media where owner_id = ${id} returning storage_key`;
    await audit(tx, null, "account.deleted", { type: "user", id: sha256(id).slice(0, 16) }, { plan: user.plan });
    if (row.firebase_uid) await tx`insert into public.firebase_deletion_queue (uid) values (${row.firebase_uid}) on conflict do nothing`;
    await tx`delete from public.users where id = ${id}`;
    // A chat without members can never be opened again: drop it with its (already emptied) messages.
    if (chats.length) {
      await tx`delete from public.conversations c
                 where c.id = any(${chats.map((c) => c.id)}::uuid[])
                   and not exists (select 1 from public.conversation_members m where m.conversation_id = c.id)`;
    }
    return media.map((m) => m.storage_key);
  }));
  await deleteStored(keys);
  await clearSessionCookie();
  await drainFirebaseDeletions().catch(() => console.error('[auth] Provider cleanup queued for maintenance.'));
  if (!firebaseEnabled()) await sendMail({
    to: user.email,
    subject: "Your TOGETHER account was deleted",
    heading: "Account deleted",
    lines: [
      "Your account and personal data were deleted from TOGETHER.",
      "Payment records are kept without your name for as long as tax law requires.",
      "Thanks for being part of TOGETHER.",
    ],
  }).catch((e) => console.error("[mail]", e));
  return { ok: true };
});

/** Runs a transaction again (up to 3 times) when Postgres aborted it to break a deadlock. */
async function retryOnDeadlock<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (attempt >= 3 || (code !== "40P01" && code !== "40001")) throw e;
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
  }
}
