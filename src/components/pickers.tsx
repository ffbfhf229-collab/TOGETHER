"use client";

import { useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { Camera, Check, ImagePlus, Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { uploadFile, type Uploaded } from "@/lib/client";
import { COUNTRIES, LANGUAGES, languageName } from "@/lib/geo";
import { UPLOAD_LIMITS } from "@/lib/constants";
import type { Interest } from "@/lib/types";
import { Avatar, Chip, InterestPill, Select, Skeleton } from "./ui/core";
import { useToast } from "./ui/toast";

export function useInterests() {
  const { data } = useSWR<{ items: Interest[] }>("/api/interests", { revalidateOnFocus: false });
  return data?.items ?? null;
}

export function CountrySelect({ value, onChange, label = "Country", error, allowEmpty }: { value: string; onChange: (v: string) => void; label?: string; error?: string; allowEmpty?: string }) {
  return (
    <Select label={label} value={value} onChange={(e) => onChange(e.target.value)} error={error}>
      <option value="">{allowEmpty ?? "Choose a country"}</option>
      {COUNTRIES.map((c) => (
        <option key={c.code} value={c.code}>
          {c.flag} {c.name}
        </option>
      ))}
    </Select>
  );
}

export function LanguagePicker({ value, onChange, max = 10 }: { value: string[]; onChange: (v: string[]) => void; max?: number }) {
  const [q, setQ] = useState("");
  const popular = ["de", "en", "fr", "es", "it", "pl", "tr", "ru", "uk", "ar", "pt", "nl"];
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return LANGUAGES.filter((l) => popular.includes(l.code) || value.includes(l.code));
    return LANGUAGES.filter((l) => l.name.toLowerCase().includes(s) || l.code === s).slice(0, 24);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, value]);
  const toggle = (code: string) => onChange(value.includes(code) ? value.filter((c) => c !== code) : value.length >= max ? value : [...value, code]);
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-fg-3" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search languages"
          className="h-11 w-full rounded-field border border-line bg-surface-2/60 pr-4 pl-11 text-body outline-none focus:border-accent"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {list.map((l) => (
          <Chip key={l.code} selected={value.includes(l.code)} onClick={() => toggle(l.code)}>
            {value.includes(l.code) && <Check className="size-4 text-accent" />}
            {l.name}
          </Chip>
        ))}
      </div>
      {value.length > 0 && <p className="text-caption text-fg-3">Selected: {value.map(languageName).join(", ")}</p>}
    </div>
  );
}

export function InterestPicker({ value, onChange, max = 20, min = 0 }: { value: string[]; onChange: (v: string[]) => void; max?: number; min?: number }) {
  const interests = useInterests();
  if (!interests) {
    return (
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 14 }).map((_, i) => <Skeleton key={i} className="h-10 w-28 rounded-full" />)}
      </div>
    );
  }
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : value.length >= max ? value : [...value, id]);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {interests.map((i) => <InterestPill key={i.id} interest={i} selected={value.includes(i.id)} onClick={() => toggle(i.id)} />)}
      </div>
      <p className="mt-3 text-caption text-fg-3">
        {value.length} selected{min ? ` · at least ${min}` : ""} · up to {max}
      </p>
    </div>
  );
}

function checkFile(file: File, kinds: ("image" | "video" | "document")[]): string | null {
  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  const isPdf = file.type === "application/pdf";
  if (isImage && kinds.includes("image")) return file.size > UPLOAD_LIMITS.image ? "Images can be up to 10 MB." : null;
  if (isVideo && kinds.includes("video")) return file.size > UPLOAD_LIMITS.video ? "Videos can be up to 50 MB." : null;
  if (isPdf && kinds.includes("document")) return file.size > UPLOAD_LIMITS.document ? "Documents can be up to 10 MB." : null;
  return "This file type isn't supported here.";
}

export function useUploader(purpose: string, kinds: ("image" | "video" | "document")[] = ["image"]) {
  const toast = useToast();
  const [progress, setProgress] = useState<number | null>(null);
  const upload = async (file: File): Promise<Uploaded | null> => {
    const err = checkFile(file, kinds);
    if (err) {
      toast.error(err);
      return null;
    }
    setProgress(0);
    try {
      return await uploadFile(file, purpose, setProgress);
    } catch (e) {
      toast.error(e);
      return null;
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress, busy: progress !== null };
}

export function AvatarUpload({ name, url, onUploaded, purpose = "avatar", size = 104 }: { name: string; url: string | null; onUploaded: (m: Uploaded) => void; purpose?: string; size?: number }) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, busy } = useUploader(purpose);
  return (
    <button type="button" onClick={() => input.current?.click()} className="group relative shrink-0 rounded-full" aria-label="Upload picture">
      <Avatar src={url} name={name || "?"} size={size} />
      <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition group-hover:opacity-100">
        {busy ? <Loader2 className="size-6 animate-spin" /> : <Camera className="size-6" />}
      </span>
      <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border-2 border-surface bg-accent text-white">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
      </span>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) {
            const m = await upload(f);
            if (m) onUploaded(m);
          }
        }}
      />
    </button>
  );
}

/** A wide image drop zone (club logos, covers, event covers, community avatars). */
export function ImageDrop({ purpose, url, onUploaded, onClear, label = "Add image", aspect = "aspect-[3/1]", className }: { purpose: string; url: string | null; onUploaded: (m: Uploaded) => void; onClear?: () => void; label?: string; aspect?: string; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, progress } = useUploader(purpose);
  return (
    <div className={cn("relative overflow-hidden rounded-[16px] border border-dashed border-line-strong bg-surface-2/60", aspect, className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
      ) : null}
      <button type="button" onClick={() => input.current?.click()} className={cn("absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm font-semibold text-fg-2 transition", url ? "bg-black/0 text-transparent hover:bg-black/40 hover:text-white" : "hover:bg-surface-2")}>
        {progress !== null ? <Loader2 className="size-6 animate-spin" /> : <ImagePlus className="size-6" />}
        {progress !== null ? `${Math.round(progress * 100)}%` : url ? "Change" : label}
      </button>
      {url && onClear && (
        <button type="button" onClick={onClear} aria-label="Remove image" className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-black/60 text-white">
          <X className="size-4" />
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) {
            const m = await upload(f);
            if (m) onUploaded(m);
          }
        }}
      />
    </div>
  );
}

/** For verification documents: accepts images and PDFs, shows the file name only. */
export function DocumentUpload({ label, hint, value, onUploaded }: { label: string; hint?: string; value: { id: string; name: string } | null; onUploaded: (v: { id: string; name: string }) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, progress } = useUploader("verification", ["image", "document"]);
  return (
    <div>
      <p className="mb-1.5 text-caption font-semibold text-fg-2">{label}</p>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className={cn("flex w-full items-center gap-3 rounded-field border px-4 py-3 text-left transition", value ? "border-success/40 bg-success-soft" : "border-dashed border-line-strong bg-surface-2/60 hover:bg-surface-2")}
      >
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", value ? "bg-success text-white" : "bg-surface-3 text-fg-2")}>
          {progress !== null ? <Loader2 className="size-5 animate-spin" /> : value ? <Check className="size-5" /> : <ImagePlus className="size-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium">{value ? value.name : progress !== null ? `Uploading ${Math.round(progress * 100)}%` : "Choose a photo or PDF"}</span>
          {hint && <span className="block text-caption text-fg-3">{hint}</span>}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) {
            const m = await upload(f);
            if (m) onUploaded({ id: m.id, name: f.name });
          }
        }}
      />
    </div>
  );
}
