import { AdminUser } from "./view";

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminUser id={id} />;
}
