import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <main className="login-page">
      <div className="login-card" style={{ textAlign: "center" }}>
        <div className="empty" style={{ padding: "8px 0 0" }}>
          <Compass size={28} />
          <b>Page not found</b>
          <p>This address does not exist in TOGETHER Admin.</p>
          <Link className="btn primary" href="/" style={{ marginTop: 8 }}>
            Go to Overview
          </Link>
        </div>
      </div>
    </main>
  );
}
