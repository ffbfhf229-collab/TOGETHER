import { ChannelScreen } from "./view";

export const metadata = { title: "Channel" };

export default async function ChannelPage({ params }: { params: Promise<{ slug: string; channelId: string }> }) {
  const { slug, channelId } = await params;
  return <ChannelScreen slug={slug} channelId={channelId} />;
}
