import { ProfileView } from "./view";

export async function generateMetadata({ params }: { params: Promise<{ nickname: string }> }) {
  const { nickname } = await params;
  return { title: decodeURIComponent(nickname) };
}

export default async function ProfilePage({ params }: { params: Promise<{ nickname: string }> }) {
  const { nickname } = await params;
  return <ProfileView nickname={decodeURIComponent(nickname)} />;
}
