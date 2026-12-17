import Link from "next/link";
import { Compass } from "lucide-react";

export default function ConsoleNotFound() {
  return (
    <div className="card">
      <div className="empty">
        <Compass size={28} />
        <b>Not found</b>
        <p>This record does not exist, or the address is wrong.</p>
        <Link className="btn sm" href="/" style={{ marginTop: 6 }}>
          Go to Overview
        </Link>
      </div>
    </div>
  );
}
