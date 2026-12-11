"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Pause, Play, Send, Trash2 } from "lucide-react";
import { useToast } from "../ui/toast";
import { uploadFile, type Uploaded } from "@/lib/client";
import { cn } from "@/lib/cn";
import { VOICE_MAX_MS } from "@/lib/constants";

const fmt = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/**
 * Records a voice message in the browser (MediaRecorder), then uploads it.
 * Starts recording as soon as it is shown; up to five minutes.
 */
export function VoiceRecorder({ onCancel, onRecorded }: { onCancel: () => void; onRecorded: (m: Uploaded) => Promise<void> }) {
  const toast = useToast();
  const [elapsed, setElapsed] = useState(0);
  const [phase, setPhase] = useState<"starting" | "recording" | "sending">("starting");
  const [level, setLevel] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const cancelled = useRef(false);
  const stream = useRef<MediaStream | null>(null);

  useEffect(() => {
    let alive = true;
    let tick: ReturnType<typeof setInterval> | null = null;
    let ctx: AudioContext | null = null;
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Voice messages aren't supported in this browser.");
      onCancel();
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.current = s;
        const r = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : { audioBitsPerSecond: 48_000 });
        rec.current = r;
        r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
        r.start(250);
        started.current = Date.now();
        setPhase("recording");
        // Input level meter.
        try {
          ctx = new AudioContext();
          const an = ctx.createAnalyser();
          an.fftSize = 256;
          ctx.createMediaStreamSource(s).connect(an);
          const buf = new Uint8Array(an.frequencyBinCount);
          tick = setInterval(() => {
            an.getByteTimeDomainData(buf);
            let peak = 0;
            for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
            setLevel(peak / 128);
            const ms = Date.now() - started.current;
            setElapsed(ms);
            if (ms >= VOICE_MAX_MS && r.state === "recording") document.getElementById("tg-voice-send")?.click();
          }, 120);
        } catch {
          tick = setInterval(() => setElapsed(Date.now() - started.current), 250);
        }
      })
      .catch(() => {
        toast.error("Allow microphone access to record a voice message.");
        onCancel();
      });
    return () => {
      alive = false;
      if (tick) clearInterval(tick);
      void ctx?.close().catch(() => {});
      if (rec.current && rec.current.state !== "inactive") {
        cancelled.current = true;
        rec.current.stop();
      }
      stream.current?.getTracks().forEach((t) => t.stop());
    };
    // Start once when shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = () => {
    const r = rec.current;
    if (!r || r.state === "inactive") return;
    const duration = Date.now() - started.current;
    if (duration < 700) {
      toast.info("Hold on a little longer — that was too short.");
      return;
    }
    setPhase("sending");
    r.onstop = async () => {
      stream.current?.getTracks().forEach((t) => t.stop());
      if (cancelled.current) return;
      const type = (r.mimeType || "audio/webm").split(";")[0];
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const file = new File(chunks.current, `voice.${ext}`, { type });
      try {
        const m = await uploadFile(file, "voice", undefined, { durationMs: String(duration) });
        await onRecorded(m);
      } catch (e) {
        toast.error(e);
        onCancel();
      }
    };
    r.stop();
  };

  return (
    <div className="flex flex-1 items-center gap-2" aria-live="polite">
      <button type="button" aria-label="Delete recording" onClick={onCancel} disabled={phase === "sending"} className="flex size-10 shrink-0 items-center justify-center rounded-full text-danger hover:bg-danger-soft disabled:opacity-40">
        <Trash2 className="size-5" />
      </button>
      <div className="flex h-11 flex-1 items-center gap-3 rounded-[22px] border border-line bg-surface-2/60 px-4">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-danger opacity-60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-danger" />
        </span>
        <span className="text-callout font-semibold tabular-nums">{fmt(elapsed)}</span>
        <div className="flex h-6 flex-1 items-center gap-[3px] overflow-hidden" aria-hidden>
          {Array.from({ length: 28 }, (_, i) => (
            <span key={i} className="w-[3px] rounded-full bg-accent/70 transition-[height] duration-100" style={{ height: `${Math.max(12, Math.min(100, level * 260 * (0.5 + Math.abs(Math.sin(i * 1.7 + elapsed / 160)))))}%` }} />
          ))}
        </div>
        <span className="hidden text-micro text-fg-3 sm:inline">{phase === "starting" ? "Starting…" : `max ${fmt(VOICE_MAX_MS)}`}</span>
      </div>
      <button
        id="tg-voice-send"
        type="button"
        aria-label="Send voice message"
        onClick={finish}
        disabled={phase !== "recording"}
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-gradient text-white transition active:scale-90 disabled:opacity-40"
      >
        {phase === "sending" ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-[18px]" />}
      </button>
    </div>
  );
}

export function MicButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label="Record a voice message" onClick={onClick} disabled={disabled} className="mb-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-gradient text-white transition active:scale-90 disabled:opacity-40">
      <Mic className="size-5" />
    </button>
  );
}

/** Plays a voice message with a progress bar. */
export function VoicePlayer({ src, durationMs, mine }: { src: string; durationMs: number | null | undefined; mine: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState((durationMs ?? 0) / 1000);
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      document.querySelectorAll("audio[data-tg-voice]").forEach((o) => o !== a && (o as HTMLAudioElement).pause());
      void a.play().catch(() => {});
    } else a.pause();
  };
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  return (
    <div className="flex w-60 max-w-full items-center gap-3 px-3 py-2.5">
      <button type="button" onClick={toggle} aria-label={playing ? "Pause voice message" : "Play voice message"} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", mine ? "bg-white/20 text-white" : "bg-accent text-white")}>
        {playing ? <Pause className="size-4" fill="currentColor" /> : <Play className="ml-0.5 size-4" fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          className={cn("relative h-1.5 cursor-pointer rounded-full", mine ? "bg-white/25" : "bg-line-strong")}
          onClick={(e) => {
            const a = audio.current;
            if (!a || !dur) return;
            const r = e.currentTarget.getBoundingClientRect();
            a.currentTime = ((e.clientX - r.left) / r.width) * dur;
          }}
        >
          <div className={cn("absolute inset-y-0 left-0 rounded-full", mine ? "bg-white" : "bg-accent")} style={{ width: `${pct}%` }} />
        </div>
        <p className={cn("mt-1 text-micro tabular-nums", mine ? "text-white/80" : "text-fg-3")}>{fmt((playing || pos ? pos : dur) * 1000)}</p>
      </div>
      <audio
        ref={audio}
        data-tg-voice=""
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPos(0);
        }}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 && setDur(e.currentTarget.duration)}
      />
    </div>
  );
}
