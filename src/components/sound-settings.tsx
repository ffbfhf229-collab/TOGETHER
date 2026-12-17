"use client";
import { useEffect } from "react";
import { Volume2 } from "lucide-react";
import { Button, Card, Switch } from "./ui/core";
import { playSound, subscribeSound, unlockSound, useSoundPreferences } from "@/lib/sound";
import type { SoundCategory, SoundEvent } from "@/lib/sound-policy.mjs";
import { soundAllowed } from "@/lib/sound-policy.mjs";
const CATEGORIES: { key: SoundCategory; title: string; hint: string; sample: SoundEvent }[] = [
  { key: "notifications", title: "Notification sounds", hint: "Incoming alerts, invitations and messages.", sample: "notification" },
  { key: "interactions", title: "Interaction sounds", hint: "Messages you send, reactions and action feedback.", sample: "interaction" },
  { key: "messages", title: "Messages", hint: "A quiet note when a message arrives or is sent.", sample: "receive" },
  { key: "discovery", title: "Discovery & matches", hint: "Starting a search and finding someone new.", sample: "match" },
  { key: "friends", title: "Friendships", hint: "New requests and accepted connections.", sample: "friend" },
  { key: "communities", title: "Communities & invitations", hint: "Membership news and invitations to join in.", sample: "community" },
  { key: "feedback", title: "Success & errors", hint: "Short confirmations when you complete an action.", sample: "success" },
  { key: "calls", title: "Call ringtones", hint: "Incoming calls and outgoing ringback.", sample: "call" },
];
export function SoundLifecycle() {
  useEffect(() => {
    const unsubscribe = subscribeSound(() => {});
    const unlock = (e: Event) => { if (e.isTrusted) unlockSound(); };
    document.addEventListener("pointerdown", unlock, { capture: true }); document.addEventListener("keydown", unlock, { capture: true });
    return () => { unsubscribe(); document.removeEventListener("pointerdown", unlock, { capture: true }); document.removeEventListener("keydown", unlock, { capture: true }); };
  }, []);
  return null;
}
export function SoundSettings() {
  const { preferences: p, set } = useSoundPreferences();
  return <>
    <Card className="space-y-5">
      <div className="flex items-center gap-3"><Volume2 className="text-accent size-5" /><div><h2 className="font-semibold">A little sound. A little connection.</h2><p className="text-caption text-fg-2 mt-1">Subtle cues, at your volume. Saved on this device.</p></div></div>
      <Switch checked={p.enabled} onChange={enabled => set({ ...p, enabled })} label="Enable sounds" description="Turn off every interface sound, including ringtones." />
      <label className="block text-callout font-medium">Volume <span className="float-right text-fg-3">{Math.round(p.volume * 100)}%</span><input aria-label="Sound volume" className="sound-slider mt-3" type="range" min="0" max="100" value={Math.round(p.volume * 100)} disabled={!p.enabled} onChange={e => set({ ...p, volume: Number(e.target.value) / 100 })} /></label>
      <Button variant="secondary" disabled={!soundAllowed("notification", p, true)} onClick={() => { unlockSound(); playSound("notification", true); }}>Preview sound <Volume2 className="size-4" /></Button>
    </Card>
    <Card className="divide-y divide-line">{CATEGORIES.map(c => <div key={c.key} className="py-4 flex items-center gap-3"><div className="flex-1"><Switch checked={p.categories[c.key]} disabled={!p.enabled} onChange={v => set({ ...p, categories: { ...p.categories, [c.key]: v } })} label={c.title} description={c.hint} /></div><button type="button" className="press rounded-full p-2 text-fg-2 disabled:opacity-30" disabled={!p.categories[c.key] || !soundAllowed(c.sample, p, true)} aria-label={`Preview ${c.title.toLowerCase()}`} onClick={() => { unlockSound(); playSound(c.sample, true); }}><Volume2 className="size-4" /></button></div>)}</Card>
    <p className="text-caption text-fg-3">Sounds begin only after you interact with TOGETHER. Your browser may keep background audio silent. Notification delivery is managed separately in Notifications. Samples by Kenney · CC0.</p>
  </>;
}
