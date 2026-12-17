import assert from 'node:assert/strict';

// Owner review of identity-provider results: only the owner can decide, only in valid states, always audited.
export async function verificationTests({ step, sql, owner, client, users, expectStatus }) {
  const route = '/api/verification';
  const user = users.alice;
  const reset = async () => {
    await sql`delete from public.verification_events where user_id=${user}`;
    await sql`delete from public.participant_verifications where user_id=${user}`;
  };
  await step('verification: owner-only queue, CSRF and input validation', async () => {
    expectStatus(await client().get(route + '?view=pending'), 401);
    expectStatus(await client().post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' }), 401);
    expectStatus(await owner.post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' }, { csrf: false }), 403);
    expectStatus(await owner.post(`${route}/not-a-uuid`, { decision: 'approve', reason: 'Automated test' }), 400);
    expectStatus(await owner.post(`${route}/${user}`, { decision: 'make-verified', reason: 'Automated test' }), 400);
  });
  await step('verification: approve only provider-verified results; reject, revoke and audit', async () => {
    await reset();
    try {
      // No provider result at all: nothing to approve.
      let r = await owner.post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' });
      assert.ok(r.status === 404 || r.status === 409, `approve without a result: ${r.status}`);
      // A failed provider check can't be approved either.
      await sql`insert into public.participant_verifications (user_id, status, provider, review_status) values (${user}, 'rejected', 'e2e', 'pending')`;
      expectStatus(await owner.post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' }), 409);
      // An expired provider result can't be approved.
      await sql`update public.participant_verifications set status='verified', age_band='adult', verified_at=now()-interval '2 years', expires_at=now()-interval '1 day' where user_id=${user}`;
      expectStatus(await owner.post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' }), 409);
      // A current provider result waits in the queue, then the owner approves it once.
      await sql`update public.participant_verifications set verified_at=now(), expires_at=now()+interval '1 year' where user_id=${user}`;
      const q = await owner.get(route + '?view=pending'); expectStatus(q, 200);
      assert.ok(JSON.stringify(q.data).includes(user), 'provider-verified member missing from the review queue');
      assert.ok(!/document|passport|selfie|face/i.test(JSON.stringify(q.data)), 'queue exposes document or biometric fields');
      r = await owner.post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' }); expectStatus(r, 200);
      assert.equal(r.data.reviewStatus, 'approved');
      expectStatus(await owner.post(`${route}/${user}`, { decision: 'approve', reason: 'Automated test' }), 409);
      expectStatus(await owner.post(`${route}/${user}`, { decision: 'reject', reason: 'Automated test' }), 409);
      r = await owner.post(`${route}/${user}`, { decision: 'revoke', reason: 'Automated test' }); expectStatus(r, 200);
      const [v] = await sql`select review_status from public.participant_verifications where user_id=${user}`;
      assert.equal(v.review_status, 'revoked');
      const [e] = await sql`select count(*)::int as n from public.verification_events where user_id=${user}`; assert.equal(e.n, 2);
      const [a] = await sql`select count(*)::int as n from owner_admin.audit_log where target_id=${user} and action like 'verification.%'`; assert.ok(a.n >= 2, 'owner decisions not audited');
      const [n] = await sql`select count(*)::int as n from public.notifications where user_id=${user} and type='account_status' and created_at > now() - interval '5 minutes'`; assert.ok(n.n >= 2, 'member not told');
    } finally { await reset(); }
  });
}
