import { notFound } from "next/navigation";
import { getSessionUser, isStaff } from "@/server/auth";

export const metadata = { title: "Admin" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!isStaff(user)) notFound();
  return children;
}
