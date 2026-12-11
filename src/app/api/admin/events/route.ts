import { handler } from "@/server/api";

export const GET = handler({ auth: "staff" }, async ({ db, query }) => {
  const status = query.get("status") ?? "venue_queue";
  const rows = await db((tx) => tx<{
    id: string; title: string; starts_at: Date; venue_name: string; address: string | null; venue_status: string; city: string; status: string;
    club_name: string | null; club_slug: string | null; club_address: string | null; community_name: string | null; creator: string | null; participant_count: number;
  }[]>`
    select e.id, e.title, e.starts_at, e.venue_name, e.address, e.venue_status, e.city, e.status, e.participant_count,
           cl.name as club_name, cl.slug as club_slug, cl.venue_address as club_address, co.name as community_name, cp.nickname as creator
      from public.events e
      left join public.clubs cl on cl.id = e.club_id
      left join public.communities co on co.id = e.community_id
      left join public.profiles cp on cp.user_id = e.creator_id
     where ${status === "venue_queue" ? tx`e.venue_status = 'pending' and e.status = 'scheduled'` : status === "removed" ? tx`e.status = 'removed'` : tx`true`}
     order by e.starts_at asc
     limit 100`);
  return {
    items: rows.map((r) => ({
      id: r.id, title: r.title, startsAt: r.starts_at.toISOString(), venueName: r.venue_name, address: r.address, venueStatus: r.venue_status,
      city: r.city, status: r.status, participants: r.participant_count, creator: r.creator,
      club: r.club_name ? { name: r.club_name, slug: r.club_slug, officialAddress: r.club_address } : null, community: r.community_name,
    })),
  };
});
