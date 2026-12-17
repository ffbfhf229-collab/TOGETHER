import assert from 'node:assert/strict';

export async function collectionTests({ step, sql, owner, client, users, expectStatus }) {
  const route = '/api/collections';
  await step('collections: owner-only reads, parameter validation and CSRF enforcement', async () => {
    expectStatus(await client().get(route + '?kind=communities'), 401);
    expectStatus(await owner.get(route + '?kind=users'), 400);
    expectStatus(await owner.get(route + '?kind=clubs&page=-1'), 400);
    expectStatus(await owner.patch(route, {}, { csrf: false }), 403);
    for (const kind of ['clubs', 'communities', 'promotions']) {
      const r = await owner.get(route + '?kind=' + kind); expectStatus(r, 200);
      assert.equal(r.data.pageSize, 25); assert.ok(Array.isArray(r.data.items));
    }
  });
  await step('collections: community moderation, stale-write refusal, notifications and immutable audit', async () => {
    const [row] = await sql`insert into public.communities (slug, name, owner_id) values ('ecosystem-test', 'Ecosystem community', ${users.alice}) returning id`;
    try {
      const body = { kind: 'communities', id: row.id, action: 'suspend', expectedStatus: 'active', reason: 'Automated moderation test' };
      expectStatus(await owner.patch(route, body), 200);
      expectStatus(await owner.patch(route, body), 409);
      const [c] = await sql`select status from public.communities where id=${row.id}`; assert.equal(c.status, 'suspended');
      const [n] = await sql`select count(*)::int as n from public.notifications where entity_id=${row.id}`; assert.equal(n.n, 1);
      expectStatus(await owner.patch(route, { ...body, action: 'reinstate', expectedStatus: 'suspended' }), 200);
      const [a] = await sql`select count(*)::int as n from owner_admin.audit_log where target_id=${row.id}`; assert.equal(a.n, 2);
      const found = await owner.get(route + '?kind=communities&q=Ecosystem'); assert.equal(found.data.total, 1);
      const none = await owner.get(route + '?kind=communities&q=%25'); assert.equal(none.data.total, 0);
    } finally { await sql`delete from public.communities where id=${row.id}`; }
  });
  await step('collections: club status changes cannot bypass verification or alter billing', async () => {
    const [c] = await sql`insert into public.clubs (slug,name,owner_id,organization_name,organization_type,city,country_code,venue_name,venue_address,contact_email) values ('ecosystem-club','Ecosystem club',${users.alice},'Test organisation','other','Berlin','DE','Test venue','Test street','club@e2e.together.test') returning id`;
    try {
      const body = { kind:'clubs', id:c.id, action:'suspend', expectedStatus:'pending', reason:'Automated club moderation' };
      expectStatus(await owner.patch(route, body), 200);
      expectStatus(await owner.patch(route, {...body, action:'reinstate', expectedStatus:'suspended'}), 409);
      const [r] = await sql`select status, plan_active from public.clubs where id=${c.id}`;
      assert.equal(r.status, 'suspended'); assert.equal(r.plan_active, false);
    } finally { await sql`delete from public.clubs where id=${c.id}`; }
  });
  await step('collections: stopping delivery preserves payment records and cannot activate unpaid promotions', async () => {
    const [community] = await sql`insert into public.communities (slug,name,owner_id) values ('ecosystem-promo','Promotion test',${users.alice}) returning id`;
    const [p] = await sql`insert into public.promotions (target_type,target_id,user_id,days,status,amount_cents,starts_at,ends_at) values ('community',${community.id},${users.alice},1,'active',199,now(),now()+interval '1 day') returning id`;
    try {
      const body = {kind:'promotions', id:p.id, action:'cancel', expectedStatus:'active', reason:'Automated delivery stop'};
      expectStatus(await owner.patch(route, {...body, action:'reinstate'}),409);
      expectStatus(await owner.patch(route, body),200);
      const [r] = await sql`select status,amount_cents,ends_at<=now() as ended from public.promotions where id=${p.id}`;
      assert.equal(r.status,'cancelled'); assert.equal(r.amount_cents,199); assert.equal(r.ended,true);
    } finally { await sql`delete from public.promotions where id=${p.id}`; await sql`delete from public.communities where id=${community.id}`; }
  });
}
