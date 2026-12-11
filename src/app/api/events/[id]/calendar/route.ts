import { handler } from "@/server/api";
import { eventSelect, eventVisible, toEvent, type EventRow } from "@/server/groups";
import { env } from "@/server/env";
import { notFound } from "@/server/errors";

/** iCalendar text escaping (RFC 5545 §3.3.11). */
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Folds lines longer than 75 octets (continuation lines start with a space). */
function fold(line: string) {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/**
 * "Add to calendar": the event as an .ics file with a reminder an hour before,
 * so the member's own calendar app reminds them too. Same visibility rules as
 * the event page; the address is only included once the venue is approved.
 */
export const GET = handler({ auth: "member" }, async ({ params, user, db }) => {
  const r = await db(async (tx) => {
    const [row] = await tx<EventRow[]>`${eventSelect(tx, user.id)} where e.id = ${params.id} and ${eventVisible(tx, user)}`;
    return row;
  });
  if (!r) throw notFound("Event not found.");
  const e = toEvent(r, user);
  const start = new Date(e.startsAt);
  const end = e.endsAt ? new Date(e.endsAt) : new Date(start.getTime() + 2 * 3600_000);
  const url = `${env.appUrl}/events/${e.id}`;
  const where = e.online ? e.onlineUrl ?? "Online" : [e.venueName, e.address, e.city].filter(Boolean).join(", ");
  const organiser = e.club?.name ?? e.community?.name ?? "TOGETHER";
  const description = [e.description.slice(0, 1500), `Organised by ${organiser}`, url].filter(Boolean).join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TOGETHER//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${e.id}@together`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(e.title)}`,
    `DESCRIPTION:${esc(description)}`,
    `LOCATION:${esc(where)}`,
    `URL:${url}`,
    e.status === "scheduled" ? "STATUS:CONFIRMED" : "STATUS:CANCELLED",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(e.title)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const slug = e.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "event";
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}.ics"`,
      "Cache-Control": "no-store",
    },
  });
});
