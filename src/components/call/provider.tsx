"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Minimize2, Maximize2 } from "lucide-react";
import { Avatar } from "../ui/core";
import { useToast } from "../ui/toast";
import { useUser } from "../providers";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { useRealtime } from "@/lib/realtime";

type CallKind = "audio" | "video";
type CallStatus = "ringing" | "active" | "ended" | "declined" | "missed" | "failed";
type CallInfo = {
  id: string;
  conversationId: string;
  kind: CallKind;
  status: CallStatus;
  callerId: string;
  calleeId: string;
  createdAt: string;
  answeredAt: string | null;
  peer: { id: string; nickname: string; avatarUrl: string | null };
};
type Signal = { type: "offer" | "answer" | "candidate"; sdp?: string; candidate?: RTCIceCandidateInit };
type Phase = "outgoing" | "incoming" | "connecting" | "live" | "ended";
type State = { call: CallInfo; outgoing: boolean; phase: Phase; note?: string } | null;

const Ctx = createContext<{ start: (conversationId: string, kind: CallKind) => Promise<void>; inCall: boolean }>({
  start: async () => {},
  inCall: false,
});
export const useCall = () => useContext(Ctx);

const ENDED: Record<string, string> = { declined: "Call declined", missed: "No answer", ended: "Call ended", failed: "Call couldn't connect" };

/** Simple two-tone ring (incoming) or ringback (outgoing) using Web Audio. */
function useTone(kind: "ring" | "ringback" | null) {
  useEffect(() => {
    if (!kind) return;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    const ac = ctx;
    const beep = () => {
      if (ac.state === "suspended") void ac.resume().catch(() => {});
      const g = ac.createGain();
      g.connect(ac.destination);
      g.gain.value = 0;
      const t = ac.currentTime;
      const freqs = kind === "ring" ? [880, 660] : [440];
      freqs.forEach((f, i) => {
        const o = ac.createOscillator();
        o.type = "sine";
        o.frequency.value = f;
        o.connect(g);
        o.start(t + i * 0.22);
        o.stop(t + i * 0.22 + 0.2);
      });
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(kind === "ring" ? 0.12 : 0.06, t + 0.02);
      g.gain.setValueAtTime(kind === "ring" ? 0.12 : 0.06, t + 0.4);
      g.gain.linearRampToValueAtTime(0, t + 0.45);
    };
    beep();
    const iv = setInterval(beep, kind === "ring" ? 1600 : 3000);
    return () => {
      clearInterval(iv);
      void ac.close().catch(() => {});
    };
  }, [kind]);
}

/**
 * One-to-one voice and video calls (WebRTC). Media goes directly between the
 * two browsers, encrypted; the server only relays call state and signalling.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const me = useUser();
  const toast = useToast();
  const [state, setState] = useState<State>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [mini, setMini] = useState(false);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [liveSince, setLiveSince] = useState<number | null>(null);

  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const callRef = useRef<CallInfo | null>(null);
  const pending = useRef<RTCIceCandidateInit[]>([]);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cleanup = useCallback(() => {
    if (ringTimer.current) clearTimeout(ringTimer.current);
    ringTimer.current = null;
    pc.current?.close();
    pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    pending.current = [];
    chain.current = Promise.resolve();
    setLocalStream(null);
    setRemoteStream(null);
    setLiveSince(null);
    setMuted(false);
    setCameraOff(false);
    setMini(false);
  }, []);

  const finish = useCallback(
    (status: string) => {
      const c = callRef.current;
      callRef.current = null;
      cleanup();
      if (!c) return;
      setState({ call: c, outgoing: false, phase: "ended", note: ENDED[status] ?? "Call ended" });
      setTimeout(() => setState((s) => (s?.phase === "ended" && s.call.id === c.id ? null : s)), 2200);
    },
    [cleanup],
  );

  const send = useCallback(async (payload: Signal) => {
    const c = callRef.current;
    if (!c) return;
    await api(`/api/calls/${c.id}/signal`, { body: { payload } }).catch(() => null);
  }, []);

  const getMedia = async (kind: CallKind) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't make calls. Use an up-to-date browser over HTTPS.");
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: kind === "video" ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false,
      });
    } catch {
      throw new Error(kind === "video" ? "Allow camera and microphone access to make video calls." : "Allow microphone access to make calls.");
    }
  };

  const createPeer = useCallback(async (stream: MediaStream) => {
    const { iceServers } = await api<{ iceServers: RTCIceServer[] }>("/api/calls/ice").catch(() => ({ iceServers: [] as RTCIceServer[] }));
    const conn = new RTCPeerConnection({ iceServers });
    stream.getTracks().forEach((t) => conn.addTrack(t, stream));
    conn.onicecandidate = (e) => {
      if (e.candidate) void send({ type: "candidate", candidate: e.candidate.toJSON() });
    };
    conn.ontrack = (e) => setRemoteStream(e.streams[0] ?? new MediaStream([e.track]));
    conn.onconnectionstatechange = () => {
      const s = conn.connectionState;
      if (s === "connected") {
        setState((x) => (x ? { ...x, phase: "live" } : x));
        setLiveSince((t) => t ?? Date.now());
      } else if (s === "failed") {
        const c = callRef.current;
        if (c) void api(`/api/calls/${c.id}`, { method: "PATCH", body: { action: "fail" } }).catch(() => null);
        finish("failed");
      }
    };
    pc.current = conn;
    return conn;
  }, [finish, send]);

  const flushCandidates = async (conn: RTCPeerConnection) => {
    for (const c of pending.current.splice(0)) await conn.addIceCandidate(c).catch(() => {});
  };

  const handleSignal = useCallback(async (s: Signal) => {
    const conn = pc.current;
    if (!conn) return;
    if (s.type === "offer" && s.sdp) {
      await conn.setRemoteDescription({ type: "offer", sdp: s.sdp });
      await flushCandidates(conn);
      const answer = await conn.createAnswer();
      await conn.setLocalDescription(answer);
      await send({ type: "answer", sdp: answer.sdp });
    } else if (s.type === "answer" && s.sdp) {
      await conn.setRemoteDescription({ type: "answer", sdp: s.sdp });
      await flushCandidates(conn);
    } else if (s.type === "candidate" && s.candidate) {
      if (conn.remoteDescription) await conn.addIceCandidate(s.candidate).catch(() => {});
      else pending.current.push(s.candidate);
    }
  }, [send]);

  // ─── Realtime events ─────────────────────────────────────────────────────
  useRealtime("call_incoming", (d: { call?: CallInfo }) => {
    if (!d.call) return;
    if (callRef.current) {
      // Already in a call: let the caller know we're busy.
      void api(`/api/calls/${d.call.id}`, { method: "PATCH", body: { action: "decline" } }).catch(() => null);
      return;
    }
    callRef.current = d.call;
    setState({ call: d.call, outgoing: false, phase: "incoming" });
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(`${d.call.peer.nickname} is calling`, { body: d.call.kind === "video" ? "Video call" : "Voice call", tag: `call-${d.call.id}` });
      } catch {
        /* notifications unavailable */
      }
    }
  });

  useRealtime("call_state", (d: { callId?: string; status?: CallStatus }) => {
    const c = callRef.current;
    if (!c || d.callId !== c.id || !d.status) return;
    if (d.status === "active") {
      if (ringTimer.current) clearTimeout(ringTimer.current);
      setState((x) => (x ? { ...x, phase: x.phase === "live" ? "live" : "connecting" } : x));
      // The caller makes the offer once the other side picked up.
      if (c.callerId === me.id) {
        chain.current = chain.current.then(async () => {
          const conn = pc.current;
          if (!conn || conn.localDescription) return;
          const offer = await conn.createOffer();
          await conn.setLocalDescription(offer);
          await send({ type: "offer", sdp: offer.sdp });
        }).catch(() => {});
      }
    } else {
      finish(d.status);
    }
  });

  useRealtime("call_signal", (d: { callId?: string; payload?: Signal; signalId?: string }) => {
    const c = callRef.current;
    if (!c || d.callId !== c.id) return;
    chain.current = chain.current
      .then(async () => {
        let s = d.payload ?? null;
        if (!s && d.signalId) s = (await api<{ payload: Signal | null }>(`/api/calls/${c.id}/signal?id=${d.signalId}`)).payload;
        if (s) await handleSignal(s);
      })
      .catch(() => {});
  });

  // A call that was ringing for us before a reload.
  useEffect(() => {
    let cancelled = false;
    api<{ call: CallInfo | null }>("/api/calls")
      .then(({ call }) => {
        if (cancelled || !call || callRef.current) return;
        if (call.status === "ringing" && call.calleeId === me.id) {
          callRef.current = call;
          setState({ call, outgoing: false, phase: "incoming" });
        } else if (call.status === "active" || call.status === "ringing") {
          // Media can't survive a reload: close the stale call.
          void api(`/api/calls/${call.id}`, { method: "PATCH", body: { action: "end" } }).catch(() => null);
        }
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [me.id]);

  useEffect(() => () => cleanup(), [cleanup]);

  // ─── Actions ─────────────────────────────────────────────────────────────
  const start = useCallback(async (conversationId: string, kind: CallKind) => {
    if (callRef.current) return toast.error("You're already in a call.");
    let stream: MediaStream;
    try {
      stream = await getMedia(kind);
    } catch (e) {
      return toast.error(e);
    }
    local.current = stream;
    setLocalStream(stream);
    try {
      // The connection exists before the call rings, so a quick answer finds it ready.
      await createPeer(stream);
      const { call } = await api<{ call: CallInfo }>("/api/calls", { body: { conversationId, kind } });
      callRef.current = call;
      setState({ call, outgoing: true, phase: "outgoing" });
      ringTimer.current = setTimeout(() => {
        const c = callRef.current;
        if (c && c.id === call.id) {
          void api(`/api/calls/${c.id}`, { method: "PATCH", body: { action: "cancel" } }).catch(() => null);
          finish("missed");
        }
      }, 45_000);
    } catch (e) {
      callRef.current = null;
      cleanup();
      toast.error(e);
    }
  }, [cleanup, createPeer, finish, toast]);

  const accept = async () => {
    const c = callRef.current;
    if (!c) return;
    try {
      const stream = await getMedia(c.kind);
      local.current = stream;
      setLocalStream(stream);
      await createPeer(stream);
      setState((x) => (x ? { ...x, phase: "connecting" } : x));
      await api(`/api/calls/${c.id}`, { method: "PATCH", body: { action: "accept" } });
    } catch (e) {
      toast.error(e);
      void api(`/api/calls/${c.id}`, { method: "PATCH", body: { action: "decline" } }).catch(() => null);
      finish("ended");
    }
  };

  const hangUp = async () => {
    const c = callRef.current;
    if (!c) return setState(null);
    const action = state?.phase === "incoming" ? "decline" : state?.phase === "outgoing" ? "cancel" : "end";
    finish(action === "decline" ? "declined" : action === "cancel" ? "missed" : "ended");
    await api(`/api/calls/${c.id}`, { method: "PATCH", body: { action } }).catch(() => null);
  };

  const toggleMute = () => {
    const t = local.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMuted(!t.enabled);
  };
  const toggleCamera = () => {
    const t = local.current?.getVideoTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setCameraOff(!t.enabled);
  };

  useTone(state?.phase === "incoming" ? "ring" : state?.phase === "outgoing" ? "ringback" : null);

  return (
    <Ctx.Provider value={{ start, inCall: !!state && state.phase !== "ended" }}>
      {children}
      <AnimatePresence>
        {state && (
          <CallScreen
            key={state.call.id}
            state={state}
            mini={mini}
            onMini={() => setMini((m) => !m)}
            local={localStream}
            remote={remoteStream}
            liveSince={liveSince}
            muted={muted}
            cameraOff={cameraOff}
            onAccept={accept}
            onHangUp={hangUp}
            onMute={toggleMute}
            onCamera={toggleCamera}
          />
        )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}

function useClock(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return null;
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function MediaView({ stream, muted, mirror, className }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={cn("object-cover", mirror && "-scale-x-100", className)} />;
}

function CallScreen({
  state, mini, onMini, local, remote, liveSince, muted, cameraOff, onAccept, onHangUp, onMute, onCamera,
}: {
  state: NonNullable<State>; mini: boolean; onMini: () => void; local: MediaStream | null; remote: MediaStream | null; liveSince: number | null;
  muted: boolean; cameraOff: boolean; onAccept: () => void; onHangUp: () => void; onMute: () => void; onCamera: () => void;
}) {
  const { call, phase } = state;
  const clock = useClock(phase === "live" ? liveSince : null);
  const video = call.kind === "video";
  const remoteHasVideo = !!remote?.getVideoTracks().length;
  const status =
    phase === "incoming" ? (video ? "Incoming video call" : "Incoming voice call")
      : phase === "outgoing" ? "Ringing…"
        : phase === "connecting" ? "Connecting…"
          : phase === "live" ? clock ?? "Connected"
            : state.note ?? "Call ended";

  return (
    <motion.div
      role="dialog"
      aria-label={`Call with ${call.peer.nickname}`}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      className={cn(
        "dark fixed z-[80] overflow-hidden text-fg shadow-pop",
        mini ? "right-4 bottom-24 w-[280px] rounded-[24px] lg:bottom-6" : "inset-0 sm:inset-auto sm:right-6 sm:bottom-6 sm:h-[min(640px,calc(100dvh-48px))] sm:w-[400px] sm:rounded-[28px]",
        "border border-white/10 bg-[#05060a]",
      )}
    >
      {/* Remote video (or the peer's avatar) */}
      {video && remoteHasVideo && !mini ? (
        <MediaView stream={remote} className="absolute inset-0 h-full w-full" />
      ) : (
        <>
          {/* Voice calls play the remote audio through a hidden element. */}
          <MediaView stream={remote} className="hidden" />
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_50%_30%,color-mix(in_srgb,var(--accent)_35%,transparent),transparent_70%)]" />
        </>
      )}
      <div className={cn("relative flex h-full flex-col", mini ? "p-4" : "p-6 pt-[max(env(safe-area-inset-top),24px)]")}>
        <div className="flex items-start justify-between">
          {phase !== "incoming" && phase !== "ended" && (
            <button type="button" onClick={onMini} aria-label={mini ? "Expand call" : "Minimise call"} className="flex size-9 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur hover:bg-white/20">
              {mini ? <Maximize2 className="size-4" /> : <Minimize2 className="size-4" />}
            </button>
          )}
        </div>
        <div className={cn("flex flex-col items-center text-center", mini ? "flex-row gap-3 text-left" : "mt-10 flex-1")}>
          {!(video && remoteHasVideo && !mini) && (
            <span className={cn("relative", phase === "incoming" || phase === "outgoing" ? "animate-pulse" : "")}>
              <Avatar src={call.peer.avatarUrl} name={call.peer.nickname} size={mini ? 44 : 112} />
            </span>
          )}
          <div className={cn(mini ? "min-w-0" : "mt-5")}>
            <p className={cn("truncate font-semibold text-white drop-shadow", mini ? "text-body" : "text-2xl")}>{call.peer.nickname}</p>
            <p className={cn("text-white/70 tabular-nums drop-shadow", mini ? "text-caption" : "mt-1 text-body")} aria-live="polite">{status}</p>
          </div>
        </div>
        {video && local && !cameraOff && !mini && phase !== "ended" && (
          <MediaView stream={local} muted mirror className="absolute right-4 bottom-32 h-40 w-28 rounded-2xl border border-white/20 shadow-pop" />
        )}
        {phase !== "ended" && (
          <div className={cn("flex items-center justify-center gap-4", mini ? "mt-3 gap-2" : "mt-auto pb-[max(env(safe-area-inset-bottom),8px)]")}>
            {phase === "incoming" ? (
              <>
                <RoundButton label="Decline" tone="danger" onClick={onHangUp} big={!mini}><PhoneOff /></RoundButton>
                <RoundButton label="Accept" tone="success" onClick={onAccept} big={!mini}>{video ? <Video /> : <Phone />}</RoundButton>
              </>
            ) : (
              <>
                <RoundButton label={muted ? "Unmute" : "Mute"} active={muted} onClick={onMute} big={!mini}>{muted ? <MicOff /> : <Mic />}</RoundButton>
                {video && <RoundButton label={cameraOff ? "Turn camera on" : "Turn camera off"} active={cameraOff} onClick={onCamera} big={!mini}>{cameraOff ? <VideoOff /> : <Video />}</RoundButton>}
                <RoundButton label="End call" tone="danger" onClick={onHangUp} big={!mini}><PhoneOff /></RoundButton>
              </>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function RoundButton({ label, onClick, children, tone, active, big }: { label: string; onClick: () => void; children: ReactNode; tone?: "danger" | "success"; active?: boolean; big?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "flex items-center justify-center rounded-full text-white transition active:scale-90",
        big ? "size-16 [&_svg]:size-7" : "size-11 [&_svg]:size-5",
        tone === "danger" ? "bg-danger hover:brightness-110" : tone === "success" ? "bg-success hover:brightness-110" : active ? "bg-white text-black" : "bg-white/15 backdrop-blur hover:bg-white/25",
      )}
    >
      {children}
    </button>
  );
}
