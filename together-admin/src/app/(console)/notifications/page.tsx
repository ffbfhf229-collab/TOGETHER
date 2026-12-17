import type { Metadata } from "next";
import { NotificationCenter } from "./view";
export const metadata: Metadata = { title: "Notification center" };
export default function NotificationsPage() { return <NotificationCenter />; }
