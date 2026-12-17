"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, AlertTriangle, ArrowLeft, Check, Eye, EyeOff, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { api, ApiError } from "@/lib/client";

type Msg = { text: string; tone: "critical" | "warn" };

/** Builds the message for a failed step. It never contains or hints at the right password. */
function messageFor(err: unknown): Msg {
  if (!(err instanceof ApiError)) return { text: "Something went wrong. Try again.", tone: "critical" };
  const left = typeof err.extra.attemptsLeft === "number" ? err.extra.attemptsLeft : null;
  switch (err.code) {
    case "invalid_password":
    case "invalid_code":
      return { text: left !== null && left <= 3 ? `${err.message} ${left === 0 ? "Sign-in is now paused for a while." : `${left} attempt${left === 1 ? "" : "s"} left before a temporary lock.`}` : err.message, tone: "critical" };
    case "locked":
    case "rate_limited":
      return { text: err.message, tone: "warn" };
    case "weak_password":
    case "mfa_setup_required":
    case "not_configured":
      return { text: err.message, tone: "warn" };
    case "network":
      return { text: "The admin server could not be reached. Check that it is running.", tone: "critical" };
    default:
      return { text: err.message, tone: "critical" };
  }
}

export function LoginForm({ note }: { note?: string }) {
  const [step, setStep] = useState<"password" | "mfa" | "done">("password");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [shake, setShake] = useState(0);
  const pwRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (step === "password" ? pwRef : codeRef).current?.focus();
  }, [step]);

  const fail = (err: unknown) => {
    setMsg(messageFor(err));
    setShake((n) => n + 1);
    if (err instanceof ApiError && err.code === "mfa_expired") {
      setStep("password");
      setCode("");
    }
  };

  const finish = () => {
    setStep("done");
    setMsg(null);
    setPassword("");
    setCode("");
    // A full navigation, so the console is rendered (and authorized) by the server.
    setTimeout(() => window.location.replace("/"), 650);
  };

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!password) {
      setMsg({ text: "Enter the password.", tone: "critical" });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ next: "mfa" | "done" }>("/api/auth/login", { body: { password } });
      if (r.next === "mfa") {
        setPassword("");
        setShow(false);
        setStep("mfa");
      } else finish();
    } catch (err) {
      setPassword("");
      fail(err);
      pwRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (value = code) => {
    if (busy) return;
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 6) {
      setMsg({ text: "Enter the 6-digit code.", tone: "critical" });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/auth/mfa", { body: { code: digits } });
      finish();
    } catch (err) {
      setCode("");
      fail(err);
      codeRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div key={shake} className={`login-card${shake ? " shake" : ""}${step === "done" ? " done" : ""}`} data-testid="login-card">
      {step === "done" ? (
        <div className="stack" style={{ alignItems: "center", padding: "18px 0", gap: 12 }} role="status">
          <div className="success-mark">
            <Check size={22} />
          </div>
          <b>Signed in</b>
          <span className="muted" style={{ fontSize: 13 }}>
            Opening the console…
          </span>
        </div>
      ) : (
        <>
          <div className="brand" style={{ padding: 0 }}>
            <div className="brand-mark">{step === "mfa" ? <Smartphone size={16} /> : <Lock size={16} />}</div>
            <span>
              TOGETHER ADMIN
              <small>Private owner console</small>
            </span>
          </div>

          {step === "password" ? (
            <form onSubmit={submitPassword} noValidate>
              <h1>Sign in</h1>
              <p className="lead">{note ?? "Enter the owner password. Every new session asks for it again."}</p>
              <label htmlFor="password" className="sr-only">
                Owner password
              </label>
              <div className="pw-field">
                <input
                  ref={pwRef}
                  id="password"
                  name="password"
                  className="input"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={msg?.tone === "critical"}
                  aria-describedby={msg ? "login-msg" : undefined}
                  disabled={busy}
                  maxLength={256}
                />
                <button type="button" className="toggle" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} title={show ? "Hide password" : "Show password"}>
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              <button type="submit" className="btn primary block login-submit" disabled={busy} data-testid="login-submit">
                {busy ? <LoaderCircle size={16} className="icon-loading" /> : null}
                {busy ? "Checking…" : "Sign in"}
              </button>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitCode();
              }}
              noValidate
            >
              <h1>Two-factor check</h1>
              <p className="lead">Enter the 6-digit code from your authenticator app.</p>
              <label htmlFor="code" className="sr-only">
                Authentication code
              </label>
              <input
                ref={codeRef}
                id="code"
                name="code"
                className="input otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="000000"
                value={code}
                disabled={busy}
                aria-describedby={msg ? "login-msg" : undefined}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(v);
                  if (v.length === 6) submitCode(v);
                }}
              />
              <button type="submit" className="btn primary block login-submit" disabled={busy}>
                {busy ? <LoaderCircle size={16} className="icon-loading" /> : null}
                {busy ? "Verifying…" : "Verify"}
              </button>
              <button
                type="button"
                className="btn ghost block"
                style={{ marginTop: 8 }}
                onClick={() => {
                  setStep("password");
                  setMsg(null);
                  setCode("");
                }}
              >
                <ArrowLeft size={14} /> Back to password
              </button>
            </form>
          )}

          {msg && (
            <div id="login-msg" className={`login-msg${msg.tone === "warn" ? " warn" : ""}`} role="alert" data-testid="login-error">
              <AlertTriangle size={15} />
              <span>{msg.text}</span>
            </div>
          )}

          <div className="login-foot">
            <ShieldCheck size={14} />
            Owner access only. Every attempt is logged.
          </div>
        </>
      )}
    </div>
  );
}
