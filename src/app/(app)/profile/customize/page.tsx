import type { Metadata } from "next";
import { CustomizeView } from "./view";

export const metadata: Metadata = { title: "Customize profile" };

export default function CustomizePage() {
  return <CustomizeView />;
}
