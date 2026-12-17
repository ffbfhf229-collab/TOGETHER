"use client";
import Link from "next/link";
import { useState } from "react";
import { LoaderCircle, AlertTriangle, Check, CheckCircle2, Copy, Eye, EyeOff, KeyRound, ShieldAlert, ShieldCheck, Smartphone, UserRound, X } from "lucide-react";
import { ApiError, api, date, until, useApi } from "@/lib/client";
import type { SessionInfo } from "@/components/shell";
import { Badge, Card, ErrorState, Field, Modal, SkeletonRows, useToast } from "@/components/ui";
import { KV } from "@/components/page-tools";

type Info = SessionInfo & { csrf: string };

/** Mirrors passwordProblems() on the server, for live feedback only. The server decides. */
function checks(pw: string): [boolean, string][] {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(pw)).length;
  return [
    [pw.length >= 14, "At least 14 characters"],
    [classes >= 3, "Three of: lower case, upper case, digits, symbols"],
    [new Set(pw).size >= 8, "At least 8 different characters"],
    [!!pw && !/666666|123456|password|passwort|qwertz|qwerty|together|admin|letmein|welcome|iloveyou|000000|111111/i.test(pw), "No common words or the temporary password"],
  ];
}

function useForm<T extends Record<string, string>>(initial: T) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof T) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErrors({});
    setMessage("");
    try {
      await fn();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {});
        setMessage(err.message);
      } else setMessage("Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    setValues(initial);
    setErrors({});
    setMessage("");
  };
  return { values, set, errors, message, busy, run, reset };
}

const Msg = ({ text }: { text: string }) =>
  text ? (
    <div className="login-msg" role="alert">
      <AlertTriangle size={15} />
      {text}
    </div>
  ) : null;

export function SettingsView() {
  const { data, error, mutate } = useApi<Info>("/api/auth/session");
  if (error && !data) return <ErrorState error={error} retry={() => mutate()} />;
  if (!data?.owner)
    return (
      <div className="card">
        <SkeletonRows rows={8} />
      </div>
    );
  return (
    <div className="stack" style={{ gap: 18 }} data-testid="settings">
      {data.warnings.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          {data.warnings.map((w) => (
            <div className="banner" role="status" key={w.code}>
              <ShieldAlert size={16} />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-2">
        <PasswordCard changedAt={data.owner.passwordChangedAt} onDone={() => mutate()} />
        <TwoFactorCard enabled={data.owner.twoFactor} production={data.production} onDone={() => mutate()} />
      </div>
      <div className="grid grid-2">
        <ProfileCard name={data.owner.displayName} onDone={() => mutate()} />
        <Card title="This session" actions={<Link className="btn ghost sm" href="/security">All sessions</Link>}>
          <KV
            rows={[
              ["Owner ID", <span className="mono" key="id">{data.owner.adminId}</span>],
              ["Signs out after", data.idleExpiresAt ? `${until(data.idleExpiresAt)} without activity` : "—"],
              ["Session ends", `${date(data.expiresAt, true)} at the latest`],
              ["Mode", data.production ? <Badge tone="info" key="m">Production rules</Badge> : <Badge key="m">Development</Badge>],
            ]}
          />
          <p className="faint" style={{ fontSize: 12, marginTop: 12 }}>
            There is exactly one owner account. It cannot be duplicated, invited or created from this console; the server checks it on every request.
          </p>
        </Card>
      </div>
    </div>
  );
}

function PasswordCard({ changedAt, onDone }: { changedAt: string | null; onDone: () => void }) {
  const f = useForm({ current: "", next: "", confirm: "" });
  const [show, setShow] = useState(false);
  const toast = useToast();
  const list = checks(f.values.next);
  return (
    <Card title="Password" sub={changedAt ? `Last changed ${date(changedAt, true)}` : "Still the temporary development password. Replace it before production."}>
      <form
        className="stack"
        style={{ gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          f.run(async () => {
            const res = await api<{ otherSessionsEnded: number }>("/api/settings/password", { method: "POST", body: f.values });
            f.reset();
            toast("good", `Password changed.${res.otherSessionsEnded ? ` ${res.otherSessionsEnded} other session(s) signed out.` : ""}`);
            onDone();
          });
        }}
      >
        <Field label="Current password" htmlFor="pw-current" error={f.errors.current}>
          <input id="pw-current" className="input" type="password" autoComplete="current-password" value={f.values.current} onChange={f.set("current")} required data-testid="pw-current" />
        </Field>
        <Field label="New password" htmlFor="pw-next" error={f.errors.next}>
          <div className="pw-field">
            <input id="pw-next" className="input" type={show ? "text" : "password"} autoComplete="new-password" value={f.values.next} onChange={f.set("next")} required data-testid="pw-next" />
            <button type="button" className="btn ghost sm" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </Field>
        <ul className="stack" style={{ gap: 4, margin: 0, padding: 0, listStyle: "none", fontSize: 12.5 }} aria-label="Password rules">
          {list.map(([ok, label]) => (
            <li key={label} className={ok ? "status-ok" : "faint"}>
              {ok ? <Check size={12} style={{ verticalAlign: -1 }} /> : <X size={12} style={{ verticalAlign: -1 }} />} {label}
            </li>
          ))}
        </ul>
        <Field label="Repeat new password" htmlFor="pw-confirm" error={f.errors.confirm}>
          <input id="pw-confirm" className="input" type={show ? "text" : "password"} autoComplete="new-password" value={f.values.confirm} onChange={f.set("confirm")} required data-testid="pw-confirm" />
        </Field>
        <Msg text={f.message} />
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="faint" style={{ fontSize: 12 }}>
            Other sessions are signed out.
          </span>
          <button type="submit" className="btn primary" disabled={f.busy} data-testid="pw-submit">
            {f.busy && <LoaderCircle size={16} className="icon-loading" />}
            <KeyRound size={14} /> Change password
          </button>
        </div>
      </form>
    </Card>
  );
}

function TwoFactorCard({ enabled, production, onDone }: { enabled: boolean; production: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<"setup" | "disable" | null>(null);
  return (
    <Card title="Two-factor authentication" sub="A 6-digit code from an authenticator app (TOTP) is asked after the password.">
      <div className="health">
        {enabled ? <ShieldCheck size={16} className="status-ok" aria-hidden /> : <ShieldAlert size={16} className="status-warn" aria-hidden />}
        <span className="name">Status</span>
        <span className="detail">{enabled ? <Badge tone="good">On</Badge> : <Badge tone="warning">Off</Badge>}</span>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        {enabled
          ? "Signing in needs your password and a code from your authenticator app."
          : production
            ? "Production rules require two-factor authentication. Set it up now."
            : "Anyone who knows the password can sign in. Turn this on before going to production."}
      </p>
      <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
        {enabled && (
          <button className="btn ghost" onClick={() => setMode("disable")} data-testid="2fa-disable">
            Turn off
          </button>
        )}
        <button className="btn primary" onClick={() => setMode("setup")} data-testid="2fa-setup">
          <Smartphone size={14} /> {enabled ? "Move to a new device" : "Set up"}
        </button>
      </div>
      <SetupModal open={mode === "setup"} replacing={enabled} onClose={() => setMode(null)} onDone={onDone} />
      <DisableModal open={mode === "disable"} production={production} onClose={() => setMode(null)} onDone={onDone} />
    </Card>
  );
}

function SetupModal({ open, replacing, onClose, onDone }: { open: boolean; replacing: boolean; onClose: () => void; onDone: () => void }) {
  const f = useForm({ password: "", code: "", confirmCode: "" });
  const [secret, setSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const toast = useToast();
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      f.reset();
      setSecret(null);
    }
  }
  const copy = (v: string, what: string) => navigator.clipboard?.writeText(v).then(() => toast("info", `${what} copied.`));
  return (
    <Modal open={open} onClose={() => !f.busy && onClose()} title={replacing ? "Move two-factor to a new device" : "Set up two-factor authentication"} description={secret ? "Add the key to your authenticator app, then enter the code it shows." : "Confirm your password to create a new key."} testId="modal-2fa">
      {!secret ? (
        <form
          className="stack"
          style={{ gap: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            f.run(async () => {
              const res = await api<{ secret: string; uri: string }>("/api/settings/2fa", { method: "POST", body: { password: f.values.password, ...(replacing ? { code: f.values.code } : {}) } });
              setSecret(res);
            });
          }}
        >
          <Field label="Your password" htmlFor="tf-pw" error={f.errors.password}>
            <input id="tf-pw" className="input" type="password" autoComplete="current-password" value={f.values.password} onChange={f.set("password")} required data-testid="2fa-password" />
          </Field>
          {replacing && (
            <Field label="Current code from your existing device" htmlFor="tf-code" error={f.errors.code}>
              <input id="tf-code" className="input mono" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={f.values.code} onChange={f.set("code")} required />
            </Field>
          )}
          <Msg text={f.message} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={onClose} disabled={f.busy}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={f.busy} data-testid="2fa-continue">
              {f.busy && <LoaderCircle size={16} className="icon-loading" />}
              Continue
            </button>
          </div>
        </form>
      ) : (
        <form
          className="stack"
          style={{ gap: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            f.run(async () => {
              const res = await api<{ otherSessionsEnded: number }>("/api/settings/2fa/confirm", { method: "POST", body: { code: f.values.confirmCode } });
              toast("good", `Two-factor authentication is on.${res.otherSessionsEnded ? ` ${res.otherSessionsEnded} other session(s) signed out.` : ""}`);
              onClose();
              onDone();
            });
          }}
        >
          <ol className="stack" style={{ gap: 6, margin: 0, paddingLeft: 18, fontSize: 13 }}>
            <li>Open an authenticator app (1Password, Bitwarden, Google Authenticator, Authy…).</li>
            <li>Add an account by entering the setup key below (time-based, 6 digits). On this device you can also open the setup link.</li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          <div className="label">Setup key</div>
          <div className="row" style={{ gap: 8 }}>
            <div className="code-box" style={{ flex: 1, letterSpacing: 1 }} data-testid="2fa-secret">
              {secret.secret.replace(/(.{4})/g, "$1 ").trim()}
            </div>
            <button type="button" className="btn sm" onClick={() => copy(secret.secret, "Setup key")} aria-label="Copy setup key">
              <Copy size={14} />
            </button>
          </div>
          <a href={secret.uri} className="faint" style={{ fontSize: 12 }}>
            Open setup link in an authenticator app
          </a>
          <p className="faint" style={{ fontSize: 12, margin: 0 }}>
            The key is shown only now. It is stored encrypted on the server and is never shown again.
          </p>
          <Field label="6-digit code" htmlFor="tf-confirm" error={f.errors.code}>
            <input id="tf-confirm" className="input mono otp" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={f.values.confirmCode} onChange={f.set("confirmCode")} required autoFocus data-testid="2fa-code" />
          </Field>
          <Msg text={f.message} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={onClose} disabled={f.busy}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={f.busy} data-testid="2fa-confirm">
              {f.busy && <LoaderCircle size={16} className="icon-loading" />}
              <CheckCircle2 size={14} /> Turn on
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function DisableModal({ open, production, onClose, onDone }: { open: boolean; production: boolean; onClose: () => void; onDone: () => void }) {
  const f = useForm({ password: "", code: "" });
  const [wasOpen, setWasOpen] = useState(open);
  const toast = useToast();
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) f.reset();
  }
  return (
    <Modal open={open} onClose={() => !f.busy && onClose()} title="Turn off two-factor authentication?" description="Signing in will need only the password." testId="modal-2fa-disable">
      {production ? (
        <div className="stack" style={{ gap: 14 }}>
          <div className="banner" role="status">
            <ShieldAlert size={16} />
            <span>
              Production rules require two-factor authentication, so it cannot be turned off here. To replace a lost device, run <code>npm run admin:owner -- disable-2fa</code> on the server.
            </span>
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          style={{ gap: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            f.run(async () => {
              await api("/api/settings/2fa/disable", { method: "POST", body: f.values });
              toast("good", "Two-factor authentication is off.");
              onClose();
              onDone();
            });
          }}
        >
          <Field label="Your password" htmlFor="td-pw" error={f.errors.password}>
            <input id="td-pw" className="input" type="password" autoComplete="current-password" value={f.values.password} onChange={f.set("password")} required />
          </Field>
          <Field label="Current 6-digit code" htmlFor="td-code" error={f.errors.code}>
            <input id="td-code" className="input mono" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={f.values.code} onChange={f.set("code")} required />
          </Field>
          <Msg text={f.message} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={onClose} disabled={f.busy}>
              Cancel
            </button>
            <button type="submit" className="btn danger" disabled={f.busy}>
              {f.busy && <LoaderCircle size={16} className="icon-loading" />}
              Turn off
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ProfileCard({ name, onDone }: { name: string; onDone: () => void }) {
  const f = useForm({ displayName: name });
  const toast = useToast();
  return (
    <Card title="Profile">
      <form
        className="stack"
        style={{ gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          f.run(async () => {
            await api("/api/settings/profile", { method: "PATCH", body: { displayName: f.values.displayName } });
            toast("good", "Display name saved. It updates in the sidebar on the next page load.");
            onDone();
          });
        }}
      >
        <Field label="Display name" htmlFor="pf-name" hint="Shown in the sidebar. Not used for signing in." error={f.errors.displayName}>
          <input id="pf-name" className="input" value={f.values.displayName} onChange={f.set("displayName")} maxLength={60} required data-testid="profile-name" />
        </Field>
        <Msg text={f.message} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="submit" className="btn" disabled={f.busy || f.values.displayName.trim() === name}>
            {f.busy && <LoaderCircle size={16} className="icon-loading" />}
            <UserRound size={14} /> Save
          </button>
        </div>
      </form>
    </Card>
  );
}
