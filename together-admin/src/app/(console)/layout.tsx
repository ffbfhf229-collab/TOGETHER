import { requirePageSession, ipDenied } from "@/server/page-auth";
import { Denied } from "@/components/denied";
import { Shell } from "@/components/shell";

/** Every console page is authorized here, on the server, before anything is rendered. */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  if (await ipDenied()) return <Denied />;
  const { info, csrf } = await requirePageSession();
  return (
    <Shell csrf={csrf} session={JSON.parse(JSON.stringify(info))}>
      {children}
    </Shell>
  );
}
