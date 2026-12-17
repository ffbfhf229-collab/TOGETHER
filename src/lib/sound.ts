"use client";
import { useMemo, useSyncExternalStore } from "react";
import { normalizeSound, soundAllowed, type SoundEvent, type SoundPreferences } from "./sound-policy.mjs";
const KEY = "tg-sound-v1";
const CHANGE = "tg-sound-change";
let unlocked = false;
let last = 0;
const playing = new Set<HTMLAudioElement>();
export function unlockSound() { unlocked = true; }
function raw() { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } }
function parse(value: string) { try { return normalizeSound(JSON.parse(value)); } catch { return normalizeSound(); } }
function stop() { playing.forEach(a => { a.pause(); a.currentTime = 0; }); playing.clear(); }
export function subscribeSound(cb: () => void) {
  const change = (event: Event) => {
    if (event instanceof StorageEvent && event.key !== KEY && event.key !== null) return;
    stop(); cb();
  };
  window.addEventListener(CHANGE, change); window.addEventListener("storage", change);
  return () => { window.removeEventListener(CHANGE, change); window.removeEventListener("storage", change); };
}
export function useSoundPreferences() {
  const value = useSyncExternalStore(subscribeSound, raw, () => "");
  const preferences = useMemo(() => parse(value), [value]);
  const set = (next: SoundPreferences) => {
    try { localStorage.setItem(KEY, JSON.stringify(normalizeSound(next))); } catch { /* Device storage may be restricted. */ }
    window.dispatchEvent(new Event(CHANGE));
  };
  return { preferences, set };
}
/** Local, licensed samples. Never plays before a trusted interaction, never blocks an action. */
export function playSound(event: SoundEvent, preview = false) {
  if (typeof window === "undefined") return;
  const prefs = parse(raw());
  if (!soundAllowed(event, prefs, unlocked) || (!preview && Date.now() - last < 240)) return;
  last = Date.now();
  const audio = new Audio(`/sounds/${event}.wav`);
  audio.volume = prefs.volume * .55;
  playing.add(audio);
  audio.onended = audio.onerror = () => { playing.delete(audio); };
  void audio.play().catch(() => { playing.delete(audio); });
}
