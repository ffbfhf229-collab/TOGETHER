import { AdminClub } from "./view";

export default async function AdminClubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdminClub id={id} />;
}
