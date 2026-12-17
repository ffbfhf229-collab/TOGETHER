import { ShieldX } from "lucide-react";

export function Denied() {
  return (
    <main className="login-page">
      <div className="login-card" role="alert">
        <div className="brand-mark">
          <ShieldX size={17} />
        </div>
        <h1>Access denied</h1>
        <p className="lead">This admin can only be opened from approved networks.</p>
      </div>
    </main>
  );
}
