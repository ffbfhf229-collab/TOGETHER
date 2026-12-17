"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import {
  Volume2, AppWindow, Ban, BellRing, ChevronRight, CreditCard, Download, FileText, Globe2, HelpCircle, KeyRound, LifeBuoy, Link2, Lock, LogOut, Mail, Monitor, Palette, Pencil, Send, ShieldCheck, Smartphone, Trash2, UserRound, Bell, EyeOff, SlidersHorizontal,
} from "lucide-react";
import { SoundSettings } from "@/components/sound-settings";
import { PasskeysCard } from "@/components/passkeys";
import { PageBody, PageHeader } from "@/components/shell";
import { FeedSettings } from "@/components/feed-settings";
import { DownloadAppLink } from "@/components/install";
import { Avatar, Badge, Button, ButtonLink, Card, Empty, Input, Notice, PlanBadge, Select, SectionTitle, Skeleton, Switch, Textarea } from "@/components/ui/core";
import { Confirm, Modal } from "@/components/ui/overlay";
import { AccentPicker, ThemeGallery, ThemeSwitcher, useAppearance } from "@/components/theme";
import { useMe, useUser } from "@/components/providers";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/client";
import { cn } from "@/lib/cn";
import { PRIVACY_OPTIONS, SUPPORT_CATEGORIES, formatMoney, hasProfileExtras, isLegacyPlan, planName, type Plan, type SubscriptionPlan } from "@/lib/constants";
import { timeAgo } from "@/lib/format";
import { APP_ICONS, NOTIFY_PREFS, NOTIFY_PREF_KEYS, type DensityPref, type GlassPref, type MotionPref, type NotifyPref, type Preferences } from "@/lib/preferences";
import type { Interest } from "@/lib/types";

const TABS = [
  { id: "profile", label: "Profile", icon: <UserRound /> },
  { id: "account", label: "Account", icon: <KeyRound /> },
  { id: "feed", label: "Feed preferences", icon: <SlidersHorizontal /> },
  { id: "privacy", label: "Privacy & safety", icon: <Lock /> },
  { id: "notifications", label: "Notifications", icon: <Bell /> },
  { id: "sounds", label: "Sounds", icon: <Volume2 /> },
  { id: "appearance", label: "Appearance", icon: <Palette /> },
  { id: "icon", label: "App icon", icon: <AppWindow /> },
  { id: "subscription", label: "Subscription", icon: <CreditCard /> },
  { id: "sessions", label: "Sign-in & devices", icon: <Monitor /> },
  { id: "blocked", label: "Blocked people", icon: <Ban /> },
  { id: "data", label: "Your data", icon: <FileText /> },
  { id: "help", label: "Help", icon: <LifeBuoy /> },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function SettingsView({ initialTab, supportEmail }: { initialTab: string; supportEmail: string | null }) {
  const [tab, setTab] = useState<TabId>(TABS.some((t) => t.id === initialTab) ? (initialTab as TabId) : "profile");
  const router = useRouter();
  const sections = useRef<HTMLElement>(null);
  // On phones the sections scroll sideways: keep the open one in sight.
  useEffect(() => {
    const nav = sections.current;
    const open = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (nav && open && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: open.offsetLeft - (nav.clientWidth - open.offsetWidth) / 2 });
  }, [tab]);
  const pick = (t: TabId) => {
    setTab(t);
    router.replace(`/settings?tab=${t}`, { scroll: false });
  };
  return (
    <>
      <PageHeader width="lg" title="Settings" />
      <PageBody width="lg">
        <div className="grid gap-6 md:grid-cols-[220px_1fr]">
          <nav ref={sections} aria-label="Settings sections" className="-mx-4 flex gap-1 overflow-x-auto px-4 scrollbar-none md:sticky md:rounded-[var(--radius-card)] md:border md:border-[var(--card-edge)] md:[background:var(--card-sheen),var(--card-fill)] md:shadow-[inset_0_1px_0_var(--card-hi),var(--shadow-card)] md:top-[calc(var(--top)+16px)] md:mx-0 md:flex-col md:self-start md:overflow-visible md:p-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={tab === t.id ? "page" : undefined}
                onClick={() => pick(t.id)}
                className={cn(
                  "press flex shrink-0 items-center gap-3 rounded-full px-3.5 py-2.5 text-callout font-medium whitespace-nowrap transition md:rounded-[14px] [&_svg]:size-[18px]",
                  tab === t.id ? "bg-[color-mix(in_srgb,var(--fg)_10%,transparent)] text-fg shadow-[inset_0_0_0_1px_var(--line),inset_0_1px_0_var(--card-hi)]" : "text-fg-2 hover:bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] max-md:shadow-[inset_0_0_0_1px_var(--line)]",
                )}
              >
                <span className={tab === t.id ? "text-accent" : "text-fg-3"}>{t.icon}</span>
                {t.label}
              </button>
            ))}
          </nav>
          <div key={tab} className="settings-surface reveal min-w-0 space-y-5">
            {tab === "profile" && <ProfileTab />}
            {tab === "account" && <AccountTab pick={pick} />}
            {tab === "feed" && <FeedSettings />}
            {tab === "privacy" && <PrivacyTab />}
            {tab === "notifications" && <NotificationsTab />}
            {tab === "sounds" && <SoundSettings />}
            {tab === "appearance" && <AppearanceTab />}
            {tab === "icon" && <AppIconTab />}
            {tab === "subscription" && <SubscriptionTab />}
            {tab === "sessions" && <div className="space-y-6"><PasskeysCard /><SessionsTab /></div>}
            {tab === "blocked" && <BlockedTab />}
            {tab === "data" && <DataTab />}
            {tab === "help" && <HelpTab supportEmail={supportEmail} />}
          </div>
        </div>
      </PageBody>
    </>
  );
}

// ─── C. Profile ────────────────────────────────────────────────────────────

type MyProfile = { displayName: string | null; bio: string; city: string | null; languages: string[]; interests: Interest[] };

function ProfileTab() {
  const me = useUser();
  const { data, isLoading } = useSWR<{ profile: MyProfile }>("/api/profile/me");
  const p = data?.profile;
  return (
    <>
      <Card>
        <div className="flex items-center gap-4">
          <Avatar src={me.avatarUrl} name={me.nickname} size={64} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate text-lg font-semibold">{p?.displayName || me.nickname}<PlanBadge plan={me.plan} /></p>
            <p className="text-callout text-fg-2">@{me.nickname}{p?.city ? ` · ${p.city}` : ""}</p>
          </div>
        </div>
        {isLoading ? <Skeleton className="mt-4 h-12" /> : p && (
          <>
            {p.bio ? <p className="mt-4 line-clamp-3 text-callout break-words whitespace-pre-wrap text-fg-2">{p.bio}</p> : <p className="mt-4 text-callout text-fg-3">No bio yet. A few words help people find things in common with you.</p>}
            {p.interests.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {p.interests.slice(0, 12).map((i) => <span key={i.id} className="rounded-full bg-surface-2 px-2.5 py-1 text-micro font-medium text-fg-2">{i.name}</span>)}
                {p.interests.length > 12 && <span className="px-1 py-1 text-micro text-fg-3">+{p.interests.length - 12}</span>}
              </div>
            )}
          </>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          <ButtonLink href="/profile/edit"><Pencil className="size-4" /> Edit profile</ButtonLink>
          <ButtonLink href={`/u/${me.nickname}`} variant="secondary"><UserRound className="size-4" /> View my profile</ButtonLink>
        </div>
      </Card>
      <Card className="text-callout">
        <SectionTitle>In Edit profile you can change</SectionTitle>
        <ul className="grid gap-x-6 gap-y-2 text-fg-2 sm:grid-cols-2">
          <li>Display name and @nickname</li>
          <li>Profile photo{hasProfileExtras(me.plan) ? ", cover and accent" : ""}</li>
          <li>Bio, city and country</li>
          <li>Interests, languages and goals</li>
          <li>When you&apos;re usually free (for Planet)</li>
          <li>Rounded location for distance search</li>
          <li>Pinned post{hasProfileExtras(me.plan) ? "" : " (Premium)"}</li>
        </ul>
        <p className="mt-3 text-caption text-fg-3">Who sees your profile, age and city is set in <strong className="font-semibold">Privacy &amp; safety</strong>.</p>
      </Card>
    </>
  );
}

// ─── F. Account ────────────────────────────────────────────────────────────

function AccountTab({ pick }: { pick: (t: TabId) => void }) {
  const me = useUser();
  const router = useRouter();
  const toast = useToast();
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", repeat: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const change = async () => {
    const e: Record<string, string> = {};
    if (!pw.currentPassword) e.currentPassword = "Required";
    if (pw.newPassword.length < 10) e.newPassword = "At least 10 characters";
    if (pw.newPassword !== pw.repeat) e.repeat = "Passwords don't match";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api("/api/auth/change-password", { body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
      setPw({ currentPassword: "", newPassword: "", repeat: "" });
      toast.success("Password changed. Other devices were signed out.");
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Card>
        <div className="flex items-center gap-4">
          <Avatar src={me.avatarUrl} name={me.nickname} size={56} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-lg font-semibold">{me.nickname}<PlanBadge plan={me.plan} /></p>
            <p className="truncate text-callout text-fg-2">{me.email}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-callout">
          <Mail className="size-4 text-fg-3" />
          {me.emailVerified ? (
            <span className="flex items-center gap-1.5 text-success"><ShieldCheck className="size-4" /> E-mail confirmed</span>
          ) : (
            <>
              <span className="text-warning">E-mail not verified</span>
              <ButtonLink size="sm" variant="soft" href="/verify-email">Verify now</ButtonLink>
            </>
          )}
        </div>
        {me.isMinor && <p className="mt-3 text-caption text-fg-3">Teen account (13–17): you only meet other teens, and adults can&apos;t find or message you.</p>}
      </Card>
      <Card className="space-y-4">
        <SectionTitle><span className="flex items-center gap-2"><KeyRound className="size-5 text-accent" /> Change password</span></SectionTitle>
        <Input label="Current password" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} error={errors.currentPassword} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="New password" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} error={errors.newPassword} hint="10+ characters" />
          <Input label="Repeat new password" type="password" autoComplete="new-password" value={pw.repeat} onChange={(e) => setPw({ ...pw, repeat: e.target.value })} error={errors.repeat} />
        </div>
        <Button loading={busy} onClick={change}>Change password</Button>
      </Card>
      <Card className="text-callout">
        <SectionTitle><span className="flex items-center gap-2"><Link2 className="size-5 text-accent" /> Connected accounts</span></SectionTitle>
        <p className="text-fg-2">You sign in with your e-mail address and password. TOGETHER doesn&apos;t offer Google, Apple or Facebook sign-in, so no other accounts are connected and none of them receive data from TOGETHER.</p>
      </Card>
      <Card className="divide-y divide-line">
        <button type="button" onClick={() => pick("subscription")} className="row-hover flex w-full items-center gap-3 py-4 text-left text-body">
          <CreditCard className="size-5 text-fg-3" />
          <span className="flex-1">Subscription <span className="text-fg-3">· {planName(me.plan)}</span></span>
          <ChevronRight className="size-4 text-fg-3" />
        </button>
        <button type="button" onClick={() => pick("data")} className="flex w-full items-center gap-3 p-4 text-left text-body hover:bg-surface-2/60">
          <Download className="size-5 text-fg-3" />
          <span className="flex-1">Download your data</span>
          <ChevronRight className="size-4 text-fg-3" />
        </button>
        <button type="button" onClick={() => pick("data")} className="flex w-full items-center gap-3 p-4 text-left text-body text-danger hover:bg-danger-soft">
          <Trash2 className="size-5" />
          <span className="flex-1">Delete account</span>
          <ChevronRight className="size-4" />
        </button>
      </Card>
      <Card>
        <Button
          variant="secondary"
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST" }).catch(() => null);
            router.replace("/login");
            router.refresh();
          }}
        >
          <LogOut className="size-4" /> Sign out
        </Button>
      </Card>
    </>
  );
}

// ─── D. Privacy ────────────────────────────────────────────────────────────

type Privacy = {
  invisible: boolean;
  friend_requests_from: keyof typeof PRIVACY_OPTIONS.friend_requests_from;
  profile_visibility: keyof typeof PRIVACY_OPTIONS.profile_visibility;
  posts_visibility: keyof typeof PRIVACY_OPTIONS.posts_visibility;
  clubs_visibility: keyof typeof PRIVACY_OPTIONS.clubs_visibility;
  events_visibility: keyof typeof PRIVACY_OPTIONS.events_visibility;
  messages_from: keyof typeof PRIVACY_OPTIONS.messages_from;
  show_city: boolean;
  show_age: boolean;
  show_online: boolean;
  email_notifications: boolean;
};

function usePrivacy() {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ settings: Privacy }>("/api/settings/privacy");
  const update = async (patch: Partial<Privacy>) => {
    if (!data) return;
    const prev = data;
    await mutate({ settings: { ...data.settings, ...patch } }, { revalidate: false });
    try {
      await api("/api/settings/privacy", { method: "PATCH", body: patch });
    } catch (e) {
      await mutate(prev, { revalidate: false });
      toast.error(e);
    }
  };
  return { s: data?.settings ?? null, isLoading, update };
}

function PrivacyTab() {
  const me = useUser();
  const { s, update } = usePrivacy();
  if (!s) return <Skeleton className="h-96 rounded-card" />;
  const planetOff = s.invisible || s.friend_requests_from !== "everyone";
  return (
    <>
      <Link href="/safety" className="flex items-center gap-3 rounded-card bg-accent-soft p-4 text-callout transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_18%,transparent)]">
        <ShieldCheck className="size-5 shrink-0 text-accent" aria-hidden />
        <span className="flex-1"><strong className="font-semibold">Trust & Safety</strong><span className="block text-caption text-fg-2">Privacy check, decisions about your account, appeals, reports and verification.</span></span>
        <ChevronRight className="size-4 text-fg-3" aria-hidden />
      </Link>
      <Card className="space-y-5">
        <SectionTitle>Who can find and reach you</SectionTitle>
        <Switch checked={s.invisible} onChange={(v) => update({ invisible: v })} label={<span className="flex items-center gap-2"><EyeOff className="size-4" /> Invisible mode</span>} description="You won't appear in Find Friends or Planet. Friends and people you write to still see you." />
        <Select label="Friend requests from" value={s.friend_requests_from} onChange={(e) => update({ friend_requests_from: e.target.value as Privacy["friend_requests_from"] })}>
          {Object.entries(PRIVACY_OPTIONS.friend_requests_from).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select label="Direct messages from" value={s.messages_from} onChange={(e) => update({ messages_from: e.target.value as Privacy["messages_from"] })} hint="Strangers can never write to you without a friend request first.">
          {Object.entries(PRIVACY_OPTIONS.messages_from).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <div className={cn("flex items-start gap-3 rounded-2xl p-3.5 text-callout", planetOff ? "bg-warning-soft" : "bg-surface-2/60")}>
          <Globe2 className={cn("mt-0.5 size-5 shrink-0", planetOff ? "text-warning" : "text-accent")} />
          <p className="text-fg-2">
            <strong className="font-semibold text-fg">Planet (Find a Friend): {planetOff ? "off" : "on"}.</strong>{" "}
            {planetOff
              ? "Planet only matches people who accept friend requests from everyone and aren't invisible. Change the two settings above to use it."
              : "You can be matched with people of your own age group who share your interests. Your exact location is never shared."}
          </p>
        </div>
      </Card>
      <Card className="space-y-5">
        <SectionTitle>Your profile</SectionTitle>
        <Select label="Who can see your profile" value={s.profile_visibility} onChange={(e) => update({ profile_visibility: e.target.value as Privacy["profile_visibility"] })}>
          {Object.entries(PRIVACY_OPTIONS.profile_visibility).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select label="Default audience for new posts" value={s.posts_visibility} onChange={(e) => update({ posts_visibility: e.target.value as Privacy["posts_visibility"] })}>
          {Object.entries(PRIVACY_OPTIONS.posts_visibility).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select label="Who can see your clubs" value={s.clubs_visibility} onChange={(e) => update({ clubs_visibility: e.target.value as Privacy["clubs_visibility"] })}>
          {Object.entries(PRIVACY_OPTIONS.clubs_visibility).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select
          label="Who can see the events you're going to"
          hint="Shows where you'll be and when. Teens and adults never see each other's clubs or events."
          value={s.events_visibility}
          onChange={(e) => update({ events_visibility: e.target.value as Privacy["events_visibility"] })}
        >
          {Object.entries(PRIVACY_OPTIONS.events_visibility).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Switch checked={s.show_city} onChange={(v) => update({ show_city: v })} label="Show my city" />
        <Switch checked={s.show_age} onChange={(v) => update({ show_age: v })} label="Show my age" />
        <Switch checked={s.show_online} onChange={(v) => update({ show_online: v })} label="Show when I'm online" description="When this is off, nobody sees your online status or when you were last active, and you don't see theirs." />
      </Card>
      <Card className="text-callout text-fg-2">
        <SectionTitle>Safety</SectionTitle>
        <ul className="space-y-2">
          <li>TOGETHER never shows your exact location. Distance search uses a rounded area you can remove in <Link href="/profile/edit" className="font-semibold text-accent">Edit profile</Link>.</li>
          <li>{me.isMinor ? "Your account is a teen account: adults can't see you in search, message you, call you or be matched with you on Planet." : "Adults and teens are kept apart: you won't see under-18s in search, teams or Planet."}</li>
          <li>Block or report anyone from their profile, a post, a chat or a Planet match. Reports are anonymous.</li>
        </ul>
        <Link href="/legal/guidelines" className="mt-3 inline-flex items-center gap-1 font-semibold text-accent">Community guidelines <ChevronRight className="size-4" /></Link>
      </Card>
    </>
  );
}

// ─── E. Notifications ──────────────────────────────────────────────────────

const PERMISSION_EVENT = "tg-notification-permission";
type AlertPermission = NotificationPermission | "unsupported";

function subscribePermission(cb: () => void) {
  window.addEventListener(PERMISSION_EVENT, cb);
  window.addEventListener("focus", cb);
  return () => {
    window.removeEventListener(PERMISSION_EVENT, cb);
    window.removeEventListener("focus", cb);
  };
}
const readPermission = (): AlertPermission => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

function NotificationsTab() {
  const toast = useToast();
  const { s, update } = usePrivacy();
  const consent = useSWR<{ marketingOptIn: boolean }>("/api/account/consent");
  const prefs = useSWR<{ preferences: Preferences }>("/api/settings/preferences");
  const permission = useSyncExternalStore<AlertPermission>(subscribePermission, readPermission, () => "unsupported");
  const setPref = async (k: NotifyPref, v: boolean) => {
    const cur = prefs.data;
    if (!cur) return;
    await prefs.mutate({ preferences: { ...cur.preferences, notify: { ...cur.preferences.notify, [k]: v } } }, { revalidate: false });
    try {
      await api("/api/settings/preferences", { method: "PATCH", body: { notify: { [k]: v } } });
    } catch (e) {
      toast.error(e);
      void prefs.mutate(cur, { revalidate: false });
    }
  };
  if (!s || !consent.data || !prefs.data) return <Skeleton className="h-96 rounded-card" />;
  const n = prefs.data.preferences.notify;
  return (
    <>
      <Card className="space-y-5">
        <SectionTitle>In the app</SectionTitle>
        {NOTIFY_PREF_KEYS.map((k) => (
          <Switch key={k} checked={n[k]} onChange={(v) => void setPref(k, v)} label={NOTIFY_PREFS[k].label} description={NOTIFY_PREFS[k].hint} />
        ))}
        <p className="text-caption text-fg-3">Safety, account and payment notices are always delivered. Messages always arrive in your chats; this only controls alerts.</p>
      </Card>
      <Card>
        <SectionTitle><span className="flex items-center gap-2"><BellRing className="size-5 text-accent" /> Desktop and phone alerts</span></SectionTitle>
        <p className="text-callout text-fg-2">Pop-up alerts for new messages while TOGETHER is open in another tab or in the background.</p>
        <div className="mt-4">
          {permission === "granted" ? (
            <p className="flex items-center gap-2 text-callout font-semibold text-success"><ShieldCheck className="size-4" /> Alerts are allowed in this browser{n.messages ? "" : ", but message alerts are switched off above"}.</p>
          ) : permission === "denied" ? (
            <Notice tone="warning">Alerts are blocked for this site. Allow notifications for TOGETHER in your browser&apos;s site settings, then come back.</Notice>
          ) : permission === "unsupported" ? (
            <p className="text-callout text-fg-3">This browser doesn&apos;t support alerts. On iPhone, add TOGETHER to your home screen first.</p>
          ) : (
            <Button
              variant="soft"
              onClick={async () => {
                const r = await Notification.requestPermission().catch(() => "denied" as const);
                window.dispatchEvent(new Event(PERMISSION_EVENT));
                if (r === "granted") toast.success("Alerts are on for this browser.");
              }}
            >
              <BellRing className="size-4" /> Allow alerts in this browser
            </Button>
          )}
        </div>
      </Card>
      <Card className="space-y-5">
        <SectionTitle>E-mail</SectionTitle>
        <Switch checked={s.email_notifications} onChange={(v) => update({ email_notifications: v })} label="Activity e-mails" description="Friend requests, team applications, event changes and club decisions. Security e-mails are always sent." />
        <Switch
          checked={consent.data.marketingOptIn}
          onChange={async (v) => {
            await consent.mutate({ ...consent.data!, marketingOptIn: v }, { revalidate: false });
            try {
              await api("/api/account/consent", { method: "PATCH", body: { marketingOptIn: v } });
            } catch (e) {
              toast.error(e);
              void consent.mutate();
            }
          }}
          label="News and tips"
          description="Occasional product news. You can unsubscribe at any time."
        />
      </Card>
    </>
  );
}

// ─── A. Appearance ─────────────────────────────────────────────────────────

const MOTION_OPTIONS: { v: MotionPref; label: string; hint: string }[] = [
  { v: "system", label: "Like my device", hint: "Follows your device's reduce-motion setting." },
  { v: "full", label: "Full motion", hint: "All animations, including the spinning planet." },
  { v: "reduced", label: "Reduced motion", hint: "Minimal animation, nothing moves on its own." },
];

const GLASS_OPTIONS: { v: GlassPref; label: string; hint: string }[] = [
  { v: "system", label: "Like my device", hint: "Turns solid if your device asks for reduced transparency or more contrast." },
  { v: "full", label: "Translucent", hint: "Frosted glass on navigation, menus and dialogs." },
  { v: "reduced", label: "Solid", hint: "No transparency. Highest contrast and easiest to read." },
];

const DENSITY_OPTIONS: { v: DensityPref; label: string; hint: string }[] = [
  { v: "comfortable", label: "Comfortable", hint: "Roomy spacing. The default." },
  { v: "compact", label: "Compact", hint: "Tighter spacing, more on screen. Touch screens stay comfortable." },
];

function AppearanceTab() {
  const { motion, glass, density, set } = useAppearance();
  return (
    <>
      <Card hero>
        <SectionTitle>Theme</SectionTitle>
        <p className="mb-4 text-callout text-fg-2">The ground, its light and every surface change together. Saved on this device.</p>
        <ThemeGallery />
      </Card>
      <Card>
        <SectionTitle>Light or dark</SectionTitle>
        <p className="mb-4 text-callout text-fg-2">Dark is the TOGETHER default. Light keeps your theme&apos;s light on a bright ground.</p>
        <ThemeSwitcher className="w-full max-w-md" labels />
      </Card>
      <Card>
        <SectionTitle>Accent colour</SectionTitle>
        <p className="mb-4 text-callout text-fg-2">Used for buttons, links and highlights. Saved to your account, so your other devices follow.</p>
        <AccentPicker />
      </Card>
      <Card>
        <SectionTitle>Motion</SectionTitle>
        <div role="radiogroup" aria-label="Motion" className="grid gap-2 sm:grid-cols-3">
          {MOTION_OPTIONS.map((o) => (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={motion === o.v}
              onClick={() => void set({ motion: o.v })}
              className={cn("flex flex-col rounded-field p-3.5 text-left transition-[background-color,box-shadow]", motion === o.v ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent),var(--glow-accent)]" : "bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] shadow-[inset_0_0_0_1px_var(--line)] hover:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]")}
            >
              <span className="block text-body font-semibold">{o.label}</span>
              <span className="mt-0.5 block text-caption text-fg-2">{o.hint}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card>
        <SectionTitle>Transparency</SectionTitle>
        <p className="mb-4 text-callout text-fg-2">How see-through the navigation, menus and dialogs are.</p>
        <div role="radiogroup" aria-label="Transparency" className="grid gap-2 sm:grid-cols-3">
          {GLASS_OPTIONS.map((o) => (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={glass === o.v}
              onClick={() => void set({ glass: o.v })}
              className={cn("flex flex-col rounded-field p-3.5 text-left transition-[background-color,box-shadow]", glass === o.v ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent),var(--glow-accent)]" : "bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] shadow-[inset_0_0_0_1px_var(--line)] hover:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]")}
            >
              <span className="block text-body font-semibold">{o.label}</span>
              <span className="mt-0.5 block text-caption text-fg-2">{o.hint}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card>
        <SectionTitle>Density</SectionTitle>
        <p className="mb-4 text-callout text-fg-2">How much space there is between things. Text size stays the same.</p>
        <div role="radiogroup" aria-label="Density" className="grid gap-2 sm:grid-cols-2">
          {DENSITY_OPTIONS.map((o) => (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={density === o.v}
              onClick={() => void set({ density: o.v })}
              className={cn("flex flex-col rounded-field p-3.5 text-left transition-[background-color,box-shadow]", density === o.v ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent),var(--glow-accent)]" : "bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] shadow-[inset_0_0_0_1px_var(--line)] hover:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]")}
            >
              <span className="block text-body font-semibold">{o.label}</span>
              <span className="mt-0.5 block text-caption text-fg-2">{o.hint}</span>
            </button>
          ))}
        </div>
      </Card>
    </>
  );
}

// ─── B. App icon ───────────────────────────────────────────────────────────

function subscribeDisplayMode(cb: () => void) {
  const mq = window.matchMedia("(display-mode: standalone)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const readStandalone = () => window.matchMedia("(display-mode: standalone)").matches;

function AppIconTab() {
  const { appIcon, set } = useAppearance();
  const installed = useSyncExternalStore(subscribeDisplayMode, readStandalone, () => false);
  return (
    <>
      <Card>
        <SectionTitle>App icon</SectionTitle>
        <div role="radiogroup" aria-label="App icon" className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {APP_ICONS.map((i) => (
            <button
              key={i.v}
              type="button"
              role="radio"
              aria-checked={appIcon === i.v}
              onClick={() => void set({ appIcon: i.v })}
              className={cn("flex flex-col items-center gap-2 rounded-field p-3 transition-[background-color,box-shadow]", appIcon === i.v ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent),var(--glow-accent)]" : "bg-[color-mix(in_srgb,var(--fg)_5%,transparent)] shadow-[inset_0_0_0_1px_var(--line)] hover:bg-[color-mix(in_srgb,var(--fg)_9%,transparent)]")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/icons/app-${i.v}.svg`} alt="" className="size-14 rounded-[22%]" />
              <span className="text-caption font-semibold">{i.label}</span>
            </button>
          ))}
        </div>
      </Card>
      <Card className="space-y-3 text-callout text-fg-2">
        <SectionTitle className="mb-1">How the icon changes</SectionTitle>
        <p><strong className="font-semibold text-fg">Browser tab:</strong> changes right away, on every device where you&apos;re signed in.</p>
        <p><strong className="font-semibold text-fg">Installed app:</strong> TOGETHER is a web app. When you install it (Chrome or Edge: menu → <em>Install TOGETHER</em>; iPhone Safari: Share → <em>Add to Home Screen</em>), it uses the icon chosen here.</p>
        <p><strong className="font-semibold text-fg">Already installed?</strong> Browsers and phone systems don&apos;t let a website replace the icon of an app that is already installed. Remove TOGETHER from your home screen or app list and install it again to get the new icon.</p>
        {installed && <Notice tone="accent">You&apos;re using the installed app right now. Your new icon appears after you reinstall it.</Notice>}
      </Card>
      <DownloadAppLink />
    </>
  );
}

// ─── Subscription, devices, blocked people, data ───────────────────────────

type Billing = {
  configured: boolean;
  plan: Plan;
  canPay: boolean;
  payBlocker: string | null;
  subscriptions: { id: string; plan: SubscriptionPlan; club: { id: string; name: string; slug: string } | null; source: string; status: string; interval: "month" | "year" | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean }[];
  payments: { id: string; kind: string; plan: string | null; amountCents: number; refundedCents?: number; currency: string; status: string; description: string; createdAt: string }[];
  clubs: { id: string; slug: string; name: string; status: string; planActive: boolean }[];
};

function SubscriptionTab() {
  const me = useUser();
  const { refresh } = useMe();
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<Billing>("/api/billing");
  const [busy, setBusy] = useState<string | null>(null);
  const [cancel, setCancel] = useState<Billing["subscriptions"][number] | null>(null);
  if (isLoading || !data) return <Skeleton className="h-64 rounded-card" />;
  const live = data.subscriptions.filter((s) => ["active", "trialing", "past_due"].includes(s.status));
  const portal = async () => {
    setBusy("portal");
    try {
      const r = await api<{ url: string }>("/api/billing/portal", { method: "POST" });
      window.location.assign(r.url);
    } catch (e) {
      toast.error(e);
      setBusy(null);
    }
  };
  const setCancelState = async (id: string, action: "cancel" | "resume") => {
    setBusy(id);
    try {
      await api(`/api/billing/subscriptions/${id}`, { method: "PATCH", body: { action } });
      toast.success(action === "cancel" ? "Cancelled. You keep your plan until the end of the period." : "Your plan continues.");
      setCancel(null);
      await mutate();
      refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-caption text-fg-3">Your plan</p>
            <p className="flex items-center gap-2 text-2xl font-semibold">{planName(me.plan)}{isLegacyPlan(me.plan) && <span className="text-callout font-normal text-fg-3">(earlier plan)</span>}<PlanBadge plan={me.plan} /></p>
          </div>
          <ButtonLink href="/premium" variant={me.plan === "free" ? "primary" : "secondary"}>{me.plan === "free" ? "Upgrade" : "Compare plans"}</ButtonLink>
        </div>
        {!data.configured && <Notice tone="warning" className="mt-4">Online payments aren&apos;t set up on this server yet.</Notice>}
      </Card>

      <Card>
        <SectionTitle action={live.some((s) => s.source === "stripe") && data.configured ? <Button size="sm" variant="secondary" loading={busy === "portal"} onClick={portal}>Payment methods & invoices</Button> : undefined}>Subscriptions</SectionTitle>
        {!live.length ? (
          <p className="text-callout text-fg-2">No active subscriptions.</p>
        ) : (
          <ul className="divide-y divide-line">
            {live.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{planName(s.plan)}{s.club && <> · <Link href={`/clubs/${s.club.slug}`} className="text-accent">{s.club.name}</Link></>}</p>
                  <p className="text-caption text-fg-3">
                    {s.interval === "year" ? "Billed yearly" : "Billed monthly"} ·{" "}
                    {s.status === "past_due" ? <span className="text-danger">Payment failed, please update your card</span> : s.cancelAtPeriodEnd ? `Ends ${s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString("en-GB") : "soon"}` : s.currentPeriodEnd ? `Renews ${new Date(s.currentPeriodEnd).toLocaleDateString("en-GB")}` : "Active"}
                    {s.source !== "stripe" && " · granted by TOGETHER"}
                  </p>
                </div>
                {s.source === "stripe" && (s.cancelAtPeriodEnd ? (
                  <Button size="sm" variant="soft" loading={busy === s.id} onClick={() => setCancelState(s.id, "resume")}>Keep plan</Button>
                ) : (
                  <Button size="sm" variant="ghost" className="text-danger" onClick={() => setCancel(s)}>Cancel</Button>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {data.clubs.length > 0 && (
        <Card>
          <SectionTitle>Your clubs</SectionTitle>
          <ul className="divide-y divide-line">
            {data.clubs.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2.5">
                <span className="flex-1 font-semibold">{c.name}</span>
                <Badge tone={c.planActive ? "success" : "neutral"}>{c.planActive ? "TOGETHER CLUB active" : c.status.replace("_", " ")}</Badge>
                <ButtonLink href={`/clubs/${c.slug}/manage`} size="sm" variant="ghost">Manage</ButtonLink>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <SectionTitle>Payment history</SectionTitle>
        {!data.payments.length ? <p className="text-callout text-fg-2">No payments yet.</p> : (
          <ul className="divide-y divide-line text-callout">
            {data.payments.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <span className="w-24 shrink-0 text-fg-3">{new Date(p.createdAt).toLocaleDateString("en-GB")}</span>
                <span className="min-w-0 flex-1 truncate">{p.description}</span>
                <span className={cn("font-semibold tabular-nums", p.status !== "succeeded" && p.status !== "paid" && "text-fg-3 line-through")}>{formatMoney(p.amountCents, p.currency)}</span>
                {(p.refundedCents ?? 0) > 0 && p.status !== "refunded" && <span className="text-caption text-fg-3">{formatMoney(p.refundedCents!, p.currency)} refunded</span>}
                {p.status === "failed" && <span className="text-caption text-danger">Failed</span>}
                {p.status === "refunded" && <span className="text-caption text-fg-3">Refunded</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-micro text-fg-3">Payments are processed by Stripe. Prices include VAT where applicable. Invoices are available through &quot;Payment methods & invoices&quot;.</p>
      </Card>

      <Confirm
        open={!!cancel}
        onClose={() => setCancel(null)}
        title={`Cancel ${cancel ? planName(cancel.plan) : ""}?`}
        text={cancel?.plan === "club" ? "Your club stays public until the end of the paid period, then it's hidden until you reactivate TOGETHER CLUB." : "You keep all features until the end of the paid period. No further payments are taken."}
        confirmLabel="Cancel subscription"
        danger
        loading={!!cancel && busy === cancel.id}
        onConfirm={() => cancel && setCancelState(cancel.id, "cancel")}
      />
    </>
  );
}

function SessionsTab() {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ items: { id: string; device: string; createdAt: string; lastSeenAt: string; current: boolean }[] }>("/api/account/sessions");
  const revoke = async (body: { id?: string; others?: boolean }) => {
    try {
      await api("/api/account/sessions", { method: "DELETE", body });
      toast.success(body.others ? "Signed out everywhere else" : "Device signed out");
      mutate();
    } catch (e) {
      toast.error(e);
    }
  };
  if (isLoading || !data) return <Skeleton className="h-40 rounded-card" />;
  return (
    <Card>
      <SectionTitle action={data.items.length > 1 ? <Button size="sm" variant="secondary" onClick={() => revoke({ others: true })}>Sign out all others</Button> : undefined}>Signed-in devices</SectionTitle>
      <ul className="divide-y divide-line">
        {data.items.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-3">
            <span className="flex size-10 items-center justify-center text-fg-2">{/Android|iOS/.test(s.device) ? <Smartphone className="size-5" /> : <Monitor className="size-5" />}</span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{s.device}{s.current && <Badge tone="success" className="ml-2">This device</Badge>}</p>
              <p className="text-caption text-fg-3">Active {timeAgo(s.lastSeenAt)} · signed in {new Date(s.createdAt).toLocaleDateString("en-GB")}</p>
            </div>
            {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke({ id: s.id })}>Sign out</Button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function BlockedTab() {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR<{ items: { id: string; nickname: string; avatarUrl: string | null; blockedAt: string }[] }>("/api/blocks");
  if (isLoading || !data) return <Skeleton className="h-40 rounded-card" />;
  if (!data.items.length) return <Card><Empty icon={<Ban />} title="You haven't blocked anyone" text="Blocked people can't see your profile, posts or message you." /></Card>;
  return (
    <Card className="divide-y divide-line">
      {data.items.map((b) => (
        <div key={b.id} className="flex items-center gap-3 py-3">
          <Avatar src={b.avatarUrl} name={b.nickname} size={40} />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{b.nickname}</p>
            <p className="text-caption text-fg-3">Blocked {timeAgo(b.blockedAt)}</p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              try {
                await api(`/api/members/${b.id}/block`, { method: "DELETE" });
                mutate();
              } catch (e) {
                toast.error(e);
              }
            }}
          >
            Unblock
          </Button>
        </div>
      ))}
    </Card>
  );
}

function DataTab() {
  const router = useRouter();
  const toast = useToast();
  const consent = useSWR<{ termsAcceptedAt: string; policyVersion: string; currentPolicyVersion: string; needsReconsent: boolean }>("/api/account/consent");
  const [del, setDel] = useState(false);
  const [f, setF] = useState({ password: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Card>
        <SectionTitle>Download your data</SectionTitle>
        <p className="text-callout text-fg-2">Get a copy of everything TOGETHER stores about you (profile, posts, messages, friends, payments and more) as a JSON file.</p>
        <a href="/api/account/export" download className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-surface-2 px-4 text-callout font-semibold transition hover:bg-surface-3"><Download className="size-4" /> Download my data</a>
      </Card>
      <Card>
        <SectionTitle>Agreements</SectionTitle>
        {consent.data ? (
          <>
            <p className="text-callout text-fg-2">You accepted the Terms and Privacy Policy (version {consent.data.policyVersion}) on {new Date(consent.data.termsAcceptedAt).toLocaleDateString("en-GB")}.</p>
            {consent.data.needsReconsent && (
              <Notice tone="warning" className="mt-3">
                We updated our policies (version {consent.data.currentPolicyVersion}).{" "}
                <button
                  type="button"
                  className="font-semibold text-accent"
                  onClick={async () => {
                    await api("/api/account/consent", { method: "PATCH", body: { acceptPolicies: true } }).catch((e) => toast.error(e));
                    consent.mutate();
                  }}
                >
                  Accept the new version
                </button>
              </Notice>
            )}
          </>
        ) : <Skeleton className="h-10" />}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-callout font-semibold text-accent">
          <Link href="/legal/privacy">Privacy policy</Link>
          <Link href="/legal/terms">Terms</Link>
          <Link href="/legal/imprint">Imprint</Link>
        </div>
      </Card>
      <Card>
        <SectionTitle>Delete account</SectionTitle>
        <p className="text-callout text-fg-2">Permanently deletes your profile, posts, comments, friends, photos and message contents. Active subscriptions are cancelled. Payment records are kept anonymised as required by tax law.</p>
        <Button variant="danger" className="mt-4" onClick={() => setDel(true)}><Trash2 className="size-4" /> Delete my account</Button>
      </Card>
      <Modal open={del} onClose={() => setDel(false)} title="Delete your account?" size="sm">
        <p className="text-body text-fg-2">This can&apos;t be undone. Download your data first if you want to keep a copy.</p>
        <div className="mt-4 space-y-4">
          <Input label="Your password" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} error={errors.password} />
          <Input label='Type "DELETE" to confirm' value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} error={errors.confirm} />
        </div>
        <div className="mt-6 flex gap-3">
          <Button variant="secondary" block onClick={() => setDel(false)}>Cancel</Button>
          <Button
            variant="danger"
            block
            loading={busy}
            disabled={f.confirm !== "DELETE" || !f.password}
            onClick={async () => {
              setBusy(true);
              setErrors({});
              try {
                await api("/api/account/delete", { body: { password: f.password, confirm: "DELETE" } });
                router.replace("/?deleted=1");
                router.refresh();
              } catch (e) {
                if (e instanceof ApiError && e.fields) setErrors(e.fields);
                toast.error(e);
                setBusy(false);
              }
            }}
          >
            Delete forever
          </Button>
        </div>
      </Modal>
    </>
  );
}

// ─── G. Help ───────────────────────────────────────────────────────────────

const FAQ: [string, string][] = [
  ["How does Planet (Find a Friend) work?", "Set your filters and tap Find a Friend. We look for someone of your age group with matching interests for up to 10 minutes. If you both accept in the intro chat, you become friends; if either of you declines, nobody is told why."],
  ["Why can't Planet find anyone?", "Planet only matches people who are searching at the same time. Try wider filters (age range, languages) or try again later. Invisible mode and limited friend requests switch Planet off (Settings → Privacy & safety)."],
  ["How do I report someone?", "Open their profile, post, chat or Planet match, tap the ··· menu and choose Report. Reports are anonymous and reviewed by our team."],
  ["Why can't I see some people?", "Adults and under-18s are kept apart everywhere on TOGETHER. People who blocked you, are invisible, or limited who can find them also don't appear."],
  ["How do voice and video calls work?", "You can call friends from a direct chat. Calls go directly between your devices and are not recorded. On some networks a relay server is needed; if a call can't connect, try another network."],
  ["How do I join a club that needs approval?", "Open the club and tap Request to join. The owner or a manager decides, and you get a notification. You can cancel the request any time."],
  ["How do I get my club verified?", "Register it under Clubs → Register a club and upload the documents. A person on our team reviews each one, which can take a few working days."],
  ["How do I cancel my subscription?", "Settings → Subscription → Cancel. You keep the plan until the end of the paid period."],
  ["How do I transfer club ownership?", "Send us a problem report (category Clubs) from the e-mail address of your account. We verify the new owner the same way as a new club."],
];

type SupportItem = { id: string; category: keyof typeof SUPPORT_CATEGORIES; message: string; status: "open" | "resolved"; staffNote: string; createdAt: string; resolvedAt: string | null };

function HelpTab({ supportEmail }: { supportEmail: string | null }) {
  return (
    <>
      <Card>
        <SectionTitle><span className="flex items-center gap-2"><HelpCircle className="size-5 text-accent" /> Frequently asked</span></SectionTitle>
        <div className="divide-y divide-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold">{q}<ChevronRight className="size-4 shrink-0 text-fg-3 transition group-open:rotate-90" /></summary>
              <p className="mt-2 text-callout text-fg-2">{a}</p>
            </details>
          ))}
        </div>
      </Card>
      <ReportProblem />
      <Card>
        <SectionTitle>Rules and policies</SectionTitle>
        <div className="grid gap-1 text-callout font-semibold sm:grid-cols-2">
          {[
            ["/legal/guidelines", "Community guidelines"],
            ["/legal/terms", "Terms of use"],
            ["/legal/privacy", "Privacy policy"],
            ["/legal/imprint", "Imprint"],
            ["/legal/credits", "Credits and licences"],
          ].map(([href, label]) => (
            <Link key={href} href={href} className="flex items-center justify-between rounded-xl px-3 py-2.5 text-accent hover:bg-surface-2/60">{label}<ChevronRight className="size-4" /></Link>
          ))}
        </div>
      </Card>
      <Card>
        <SectionTitle>Contact</SectionTitle>
        {supportEmail ? (
          <a href={`mailto:${supportEmail}`} className="inline-flex items-center gap-2 font-semibold text-accent"><Mail className="size-4" />{supportEmail}</a>
        ) : (
          <p className="text-callout text-fg-2">Use <strong className="font-semibold">Report a problem</strong> above, or see the <Link href="/legal/imprint" className="font-semibold text-accent">imprint</Link>.</p>
        )}
        <p className="mt-2 text-caption text-fg-3">In an emergency, always call your local emergency number (112 in the EU).</p>
      </Card>
    </>
  );
}

function ReportProblem() {
  const toast = useToast();
  const { data, mutate } = useSWR<{ items: SupportItem[] }>("/api/support");
  const [category, setCategory] = useState<keyof typeof SUPPORT_CATEGORIES>("bug");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (message.trim().length < 10) {
      setError("Please describe the problem in a few words (10+ characters).");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const ref = document.referrer.startsWith(window.location.origin) ? document.referrer.slice(window.location.origin.length) : "";
      await api("/api/support", { body: { category, message: message.trim(), page: ref.slice(0, 200) } });
      setMessage("");
      toast.success("Thanks! Our team will look at it.");
      void mutate();
    } catch (e) {
      if (e instanceof ApiError && e.fields?.message) setError(e.fields.message);
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const items = data?.items ?? [];
  return (
    <Card className="space-y-4">
      <SectionTitle><span className="flex items-center gap-2"><LifeBuoy className="size-5 text-accent" /> Report a problem</span></SectionTitle>
      <p className="text-callout text-fg-2">Something broken, confusing or worrying? Tell us. To report a person or a post, use Report on it instead: that reaches our moderators faster.</p>
      <Select label="What is it about?" value={category} onChange={(e) => setCategory(e.target.value as keyof typeof SUPPORT_CATEGORIES)}>
        {Object.entries(SUPPORT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </Select>
      <Textarea label="What happened?" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} counter rows={4} error={error} placeholder="What did you do, what did you expect, and what happened instead?" />
      <p className="text-micro text-fg-3">We also save your browser version to help us reproduce the problem.</p>
      <Button loading={busy} onClick={send}><Send className="size-4" /> Send report</Button>
      {items.length > 0 && (
        <div className="border-t border-line pt-4">
          <p className="mb-2 text-caption font-semibold text-fg-2">Your reports</p>
          <ul className="space-y-2">
            {items.map((r) => (
              <li key={r.id} className="rounded-2xl bg-surface-2/60 px-3.5 py-2.5 text-callout">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{SUPPORT_CATEGORIES[r.category] ?? r.category}</span>
                  <Badge tone={r.status === "resolved" ? "success" : "neutral"}>{r.status === "resolved" ? "Resolved" : "Open"}</Badge>
                  <span className="ml-auto text-micro text-fg-3">{timeAgo(r.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-fg-2">{r.message}</p>
                {r.staffNote && <p className="mt-1.5 text-caption"><span className="font-semibold">TOGETHER team:</span> {r.staffNote}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
