"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Headphones, Mic, MicOff, PhoneOff, ShieldCheck, Volume2 } from "lucide-react";
import { Avatar, Button, Empty, Notice, Spinner } from "./ui/core";
import { useUser } from "./providers";
import { useToast } from "./ui/toast";
import { api } from "@/lib/client";
import { useRealtime, useTopicStream } from "@/lib/realtime";
import { cn } from "@/lib/cn";

type Participant = { id: string; nickname: string; avatarUrl: string | null; muted: boolean };
type Signal = { type: "offer" | "answer" | "candidate"; sdp?: string; candidate?: RTCIceCandidateInit };


/**
 * Peer-to-peer voice room (up to 8 people). Signalling goes through the
 * server; audio flows directly between browsers and is never recorded.
 * To avoid offer collisions, the member with the smaller id always calls.
 */
export function VoiceRoom({ channelId, name, member }: { channelId: string; name: string; member: boolean }) {
  const me = useUser();
  const toast = useToast();
  const key = `/api/voice/${channelId}`;
  const { data, error, isLoading, mutate } = useSWR<{ participants: Participant[] }>(member ? key : null, { refreshInterval: 20_000 });
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [muted, setMuted] = useState(false);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [states, setStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const local = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const queued = useRef(new Map<string, RTCIceCandidateInit[]>());
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const active = useRef(false);
  // STUN/TURN servers from the server (TURN credentials are short-lived).
  const ice = useRef<RTCIceServer[]>([]);

  const send = useCallback((to: string, payload: Signal) => api(`/api/voice/${channelId}/signal`, { body: { to, payload } }).catch(() => null), [channelId]);

  const drop = useCallback((id: string) => {
    peers.current.get(id)?.close();
    peers.current.delete(id);
    queued.current.delete(id);
    setStreams((s) => {
      if (!s[id]) return s;
      const n = { ...s };
      delete n[id];
      return n;
    });
  }, []);

  const peer = useCallback((id: string) => {
    const existing = peers.current.get(id);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: ice.current });
    local.current?.getTracks().forEach((t) => pc.addTrack(t, local.current!));
    pc.onicecandidate = (e) => {
      if (e.candidate) void send(id, { type: "candidate", candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => setStreams((s) => ({ ...s, [id]: e.streams[0] ?? new MediaStream([e.track]) }));
    pc.onconnectionstatechange = () => {
      setStates((s) => ({ ...s, [id]: pc.connectionState }));
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        if (peers.current.get(id) === pc) drop(id);
      }
    };
    peers.current.set(id, pc);
    return pc;
  }, [drop, send]);

  const flush = async (id: string, pc: RTCPeerConnection) => {
    const list = queued.current.get(id) ?? [];
    queued.current.delete(id);
    for (const c of list) await pc.addIceCandidate(c).catch(() => null);
  };

  const call = useCallback(async (id: string) => {
    if (!active.current || id === me.id) return;
    drop(id);
    const pc = peer(id);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await send(id, { type: "offer", sdp: offer.sdp });
  }, [drop, me.id, peer, send]);

  const handle = async (d: { from: string; channelId: string; payload?: Signal; signalId?: string }) => {
    if (d.channelId !== channelId || !active.current) return;
    let payload = d.payload ?? null;
    if (!payload && d.signalId) payload = (await api<{ payload: Signal | null }>(`/api/voice/${channelId}/signal?id=${d.signalId}`).catch(() => ({ payload: null }))).payload;
    if (!payload) return;
    if (payload.type === "offer" && payload.sdp) {
      drop(d.from);
      const pc = peer(d.from);
      await pc.setRemoteDescription({ type: "offer", sdp: payload.sdp });
      await flush(d.from, pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await send(d.from, { type: "answer", sdp: answer.sdp });
    } else if (payload.type === "answer" && payload.sdp) {
      const pc = peers.current.get(d.from);
      if (pc && pc.signalingState === "have-local-offer") {
        await pc.setRemoteDescription({ type: "answer", sdp: payload.sdp });
        await flush(d.from, pc);
      }
    } else if (payload.type === "candidate" && payload.candidate) {
      const pc = peers.current.get(d.from);
      if (pc?.remoteDescription) await pc.addIceCandidate(payload.candidate).catch(() => null);
      else queued.current.set(d.from, [...(queued.current.get(d.from) ?? []), payload.candidate]);
    }
  };

  // Signals are handled one at a time, in order.
  useRealtime("voice_signal", (d) => {
    chain.current = chain.current.then(() => handle(d)).catch(() => null);
  });

  useTopicStream(member ? `voice=${channelId}` : null, {
    voice_join: (d: { userId: string }) => {
      void mutate();
      if (active.current && d.userId !== me.id && me.id < d.userId) chain.current = chain.current.then(() => call(d.userId)).catch(() => null);
    },
    voice_leave: (d: { userId: string }) => {
      void mutate();
      drop(d.userId);
    },
    voice_state: () => void mutate(),
    __reconnect: () => void mutate(),
  });

  const stop = useCallback((notify: boolean) => {
    const was = active.current;
    active.current = false;
    peers.current.forEach((pc) => pc.close());
    peers.current.clear();
    queued.current.clear();
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    if (was && notify) {
      void fetch(`/api/voice/${channelId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "leave" }), keepalive: true, credentials: "same-origin" }).catch(() => null);
    }
  }, [channelId]);

  // Leave when the page closes or the component unmounts.
  useEffect(() => {
    const onHide = () => stop(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      stop(true);
    };
  }, [stop]);

  // Keep our seat while connected.
  useEffect(() => {
    if (!joined) return;
    const t = setInterval(() => {
      api<{ participants: Participant[] }>(key, { body: { action: "heartbeat" } })
        .then((r) => mutate(r, { revalidate: false }))
        .catch(() => null);
    }, 15_000);
    return () => clearInterval(t);
  }, [joined, key, mutate]);

  const join = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error("Voice needs a secure connection (https) and a browser with microphone support.");
      return;
    }
    setJoining(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      ice.current = (await api<{ iceServers: RTCIceServer[] }>("/api/calls/ice").catch(() => ({ iceServers: [] as RTCIceServer[] }))).iceServers;
      local.current = stream;
      setLocalStream(stream);
      active.current = true;
      const r = await api<{ participants: Participant[] }>(key, { body: { action: "join" } });
      await mutate(r, { revalidate: false });
      setJoined(true);
      setMuted(false);
      for (const p of r.participants) {
        if (p.id !== me.id && me.id < p.id) chain.current = chain.current.then(() => call(p.id)).catch(() => null);
      }
    } catch (e) {
      stop(false);
      setLocalStream(null);
      const err = e as Error;
      toast.error(err.name === "NotAllowedError" ? "Allow microphone access in your browser to join voice." : err.name === "NotFoundError" ? "No microphone found." : e);
    } finally {
      setJoining(false);
    }
  };

  const leave = async () => {
    stop(false);
    setJoined(false);
    setLocalStream(null);
    setStreams({});
    setStates({});
    const r = await api<{ participants: Participant[] }>(key, { body: { action: "leave" } }).catch(() => null);
    if (r) void mutate(r, { revalidate: false });
  };

  const toggleMute = async () => {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
    const r = await api<{ participants: Participant[] }>(key, { body: { action: next ? "mute" : "unmute" } }).catch(() => null);
    if (r) void mutate(r, { revalidate: false });
  };

  if (!member) return <Empty icon={<Volume2 />} title="Members only" text="Join the community to use its voice rooms." className="flex-1 justify-center" />;
  if (isLoading) return <div className="flex flex-1 items-center justify-center"><Spinner /></div>;
  if (error) return <div className="p-6"><Notice tone="warning">{error.message}</Notice></div>;
  const list = data?.participants ?? [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl">
          <div className="mb-6 text-center">
            <span className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Headphones className="size-7" /></span>
            <h2 className="text-xl font-semibold">{name}</h2>
            <p className="text-callout text-fg-3">{list.length ? `${list.length} of 8 in the room` : "Nobody is here yet"}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {list.map((p) => {
              const self = p.id === me.id;
              const state = states[p.id];
              return (
                <Tile
                  key={p.id}
                  p={p}
                  self={self}
                  stream={self ? (joined ? localStream : null) : streams[p.id] ?? null}
                  status={self || !joined ? null : state === "connected" ? null : state === "failed" ? "Can't connect" : "Connecting…"}
                />
              );
            })}
          </div>
          <p className="mx-auto mt-8 flex max-w-md items-start gap-2 text-micro text-fg-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            Audio goes directly between members and is never recorded. Moderators can mute or remove people, and you can report anyone from their profile.
          </p>
        </div>
      </div>
      {Object.entries(streams).map(([id, s]) => <RemoteAudio key={id} stream={s} />)}
      <div className="flex shrink-0 items-center justify-center gap-3 border-t border-line p-4 pb-safe">
        {joined ? (
          <>
            <Button variant={muted ? "danger" : "secondary"} size="lg" onClick={toggleMute} aria-pressed={muted}>{muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}{muted ? "Unmute" : "Mute"}</Button>
            <Button variant="danger" size="lg" onClick={leave}><PhoneOff className="size-5" /> Leave</Button>
          </>
        ) : (
          <Button size="lg" loading={joining} onClick={join} disabled={list.length >= 8}><Mic className="size-5" /> {list.length >= 8 ? "Room is full" : "Join voice"}</Button>
        )}
      </div>
    </div>
  );
}

function RemoteAudio({ stream }: { stream: MediaStream }) {
  return (
    <audio
      autoPlay
      ref={(el) => {
        if (el && el.srcObject !== stream) {
          el.srcObject = stream;
          void el.play().catch(() => null);
        }
      }}
    />
  );
}

function Tile({ p, self, stream, status }: { p: Participant; self: boolean; stream: MediaStream | null; status: string | null }) {
  const speaking = useSpeaking(stream, p.muted);
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-line bg-surface p-4 text-center shadow-card">
      <span className={cn("rounded-full p-1 transition-shadow duration-150", speaking ? "shadow-[0_0_0_3px_var(--success)]" : "shadow-[0_0_0_3px_transparent]")}>
        <Avatar src={p.avatarUrl} name={p.nickname} size={64} />
      </span>
      <span className="flex max-w-full items-center gap-1 truncate text-callout font-semibold">
        {p.nickname}{self && <span className="font-normal text-fg-3"> (you)</span>}
        {p.muted && <MicOff className="size-3.5 shrink-0 text-danger" aria-label="Muted" />}
      </span>
      {status && <span className="text-[11px] text-fg-3">{status}</span>}
    </div>
  );
}

/** Rough voice activity from an audio stream. */
function useSpeaking(stream: MediaStream | null, muted: boolean) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!stream || muted || typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    const t = setInterval(() => {
      an.getByteFrequencyData(buf);
      let sum = 0;
      for (const v of buf) sum += v;
      setSpeaking(sum / buf.length > 18);
    }, 150);
    return () => {
      clearInterval(t);
      setSpeaking(false);
      void ctx.close().catch(() => null);
    };
  }, [stream, muted]);
  return speaking && !muted;
}
