// The running build (next.config.ts), so open pages can offer a reload after a deploy.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ build: process.env.TOGETHER_BUILD ?? null }, { headers: { "Cache-Control": "no-store" } });
}
