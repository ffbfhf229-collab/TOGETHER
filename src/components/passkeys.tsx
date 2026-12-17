"use client";

import { useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { KeyRound, Fingerprint, Trash2, Pencil } from "lucide-react";
import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { Badge, Button, Card, Input, Notice, SectionTitle, Skeleton } from "./ui/core";
import { Modal } from "./ui/overlay";
import { useToast } from "./ui/toast";
import { api, ApiError } from "@/lib/client";
import { timeAgo } from "@/lib/format";

type Passkey = { id: string; name: string; backedUp: boolean; createdAt: string; lastUsedAt: string | null };

/** A cancelled or timed-out device prompt is not an error worth shouting about. */
function cancelled(e: unknown) {
  return (e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError")) || (e instanceof WebAuthnError && e.code === "ERROR_CEREMONY_ABORTED");
}

const noSubscribe = () => () => {};
function useSupported(): boolean | null {
  return useSyncExternalStore(noSubscribe, browserSupportsWebAuthn, () => null);
}

/** Sign in with Face ID, Touch ID, Windows Hello, a phone or a security key. */
export function PasskeyLoginButton({ onDone }: { onDone: () => void }) {
  const supported = useSupported();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!supported) return null;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const { challengeId, options } = await api<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>("/api/auth/passkey-login", { body: { step: "options" } });
      const response = await startAuthentication({ optionsJSON: options });
      await api("/api/auth/passkey-login", { body: { step: "verify", challengeId, response } });
      onDone();
    } catch (e) {
      if (!cancelled(e)) setError(e instanceof ApiError ? e.message : "Your passkey couldn't be used. Sign in with your password instead.");
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <Button type="button" variant="secondary" size="lg" block loading={busy} onClick={go} data-testid="passkey-login">
        <Fingerprint className="size-5" /> Sign in with a passkey
      </Button>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}

/** Settings: list, add, rename and remove passkeys. Removing one asks for a fresh confirmation. */
export function PasskeysCard() {
  const supported = useSupported();
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ available: boolean; items: Passkey[] }>("/api/auth/passkeys");
  const [busy, setBusy] = useState(false);
  const [rename, setRename] = useState<Passkey | null>(null);
  const [remove, setRemove] = useState<Passkey | null>(null);

  const add = async () => {
    setBusy(true);
    try {
      const { challengeId, options } = await api<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>("/api/auth/passkeys", { body: { step: "options" } });
      const response = await startRegistration({ optionsJSON: options });
      await api("/api/auth/passkeys", { body: { step: "verify", challengeId, response } });
      toast.success("Passkey added. You can now sign in with it.");
      mutate();
    } catch (e) {
      if (e instanceof WebAuthnError && e.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") toast.error("This device already has a passkey for your account.");
      else if (!cancelled(e)) toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !data || supported === null) return <Skeleton className="h-40 rounded-card" />;
  return (
    <Card>
      <SectionTitle
        action={data.available && supported ? <Button size="sm" variant="accent" loading={busy} onClick={add} data-testid="passkey-add"><KeyRound className="size-4" /> Add a passkey</Button> : undefined}
      >
        Passkeys
      </SectionTitle>
      <p className="text-callout text-fg-2">
        Sign in with Face ID, Touch ID, Windows Hello, your phone or a security key. Your fingerprint or face never leaves your device: TOGETHER only keeps a public key. Your password keeps working as a backup.
      </p>
      {!data.available ? (
        <Notice className="mt-4">Passkeys aren&apos;t available on this server yet.</Notice>
      ) : !supported ? (
        <Notice className="mt-4">This browser doesn&apos;t support passkeys. Try a current version of Safari, Chrome, Edge or Firefox.</Notice>
      ) : null}
      {data.items.length > 0 && (
        <ul className="mt-4 divide-y divide-line">
          {data.items.map((p) => (
            <li key={p.id} className="flex items-center gap-3 py-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-accent-soft text-accent"><Fingerprint className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.name}{p.backedUp && <Badge className="ml-2">Synced</Badge>}</p>
                <p className="text-caption text-fg-3">Added {new Date(p.createdAt).toLocaleDateString("en-GB")}{p.lastUsedAt ? ` · last used ${timeAgo(p.lastUsedAt)}` : " · not used yet"}</p>
              </div>
              <Button size="sm" variant="ghost" aria-label={`Rename ${p.name}`} onClick={() => setRename(p)}><Pencil className="size-4" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => setRemove(p)}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
      )}
      {rename && <RenameModal p={rename} onClose={() => setRename(null)} onDone={() => { setRename(null); mutate(); }} />}
      {remove && <RemoveModal p={remove} onClose={() => setRemove(null)} onDone={() => { setRemove(null); mutate(); toast.success("Passkey removed"); }} />}
    </Card>
  );
}

function RenameModal({ p, onClose, onDone }: { p: Passkey; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(p.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/auth/passkeys/${p.id}`, { method: "PATCH", body: { name } });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't rename it.");
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Rename passkey" size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="accent" loading={busy} onClick={save}>Save</Button></>}>
      <Input label="Name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} error={error ?? undefined} />
    </Modal>
  );
}

/** Confirms it's you (password, or one of your passkeys), then removes the passkey. */
function RemoveModal({ p, onClose, onDone }: { p: Passkey; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (confirm: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await confirm();
      await api(`/api/auth/passkeys/${p.id}`, { method: "DELETE" });
      onDone();
    } catch (e) {
      if (!cancelled(e)) setError(e instanceof ApiError ? e.message : "Couldn't remove it. Try again.");
      setBusy(false);
    }
  };
  const withPasskey = async () => {
    const { challengeId, options } = await api<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>("/api/auth/reauth", { body: { step: "options" } });
    const response = await startAuthentication({ optionsJSON: options });
    await api("/api/auth/reauth", { body: { step: "verify", challengeId, response } });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Remove "${p.name}"?`}
      description="It will no longer sign in to your account. Confirm it's you first."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => run(withPasskey)} disabled={busy}><Fingerprint className="size-4" /> Use a passkey</Button>
          <Button variant="danger" loading={busy} disabled={!password} onClick={() => run(() => api("/api/auth/reauth", { body: { step: "password", password } }))}>Remove</Button>
        </>
      }
    >
      <form onSubmit={(e) => e.preventDefault()}>
        <Input label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error ?? undefined} />
      </form>
    </Modal>
  );
}
