import Link from "next/link";
import { env } from "@/server/env";
import { Doc, Sec } from "@/components/legal";
import { POLICY_VERSION } from "@/lib/constants";

export const metadata = {
  title: "Privacy policy",
  description: "What data TOGETHER stores, why, how long, and how to export or delete it.",
  alternates: { canonical: "/legal/privacy" },
};

export default function PrivacyPage() {
  const op = env.operator;
  return (
    <Doc
      title="Privacy policy"
      updated={POLICY_VERSION}
      intro={<p>TOGETHER helps people find friends, teams, clubs, communities and events. This policy explains what personal data we process, why, for how long, and which rights you have under the EU General Data Protection Regulation (GDPR).</p>}
    >
      <Sec title="1. Who is responsible">
        <p>
          The controller is {op.name ? <strong>{op.name}</strong> : "the operator named in the imprint"}
          {op.address && <>, {op.address}</>}
          {op.email && <>, e-mail <a href={`mailto:${op.email}`}>{op.email}</a></>}. See the <Link href="/legal/imprint">imprint</Link> for full contact details.
        </p>
      </Sec>
      <Sec title="2. Data we process">
        <ul>
          <li><strong>Account:</strong> e-mail address, password (stored only as a salted hash), date of birth, nickname, sign-up and consent dates.</li>
          <li><strong>Profile:</strong> avatar, display name, bio, city and country, languages, gender (optional), interests and goals, profile cover and accent colour.</li>
          <li><strong>Approximate location (optional):</strong> only if you switch it on, a position rounded to about 11 km, used for the distance filter. We never show it to others and never store your exact location.</li>
          <li><strong>Content and activity:</strong> posts, photos, videos, comments, likes, saved items, applications, friend requests, matches, follows, club and community memberships, event registrations and reports you file.</li>
          <li><strong>Messages and calls:</strong> chat messages, photos and voice messages you send, and call records (who called whom, when, how long). Call audio and video are not recorded or stored.</li>
          <li><strong>Club verification:</strong> the legal name, role and phone number of the person registering a club, and the documents uploaded for verification.</li>
          <li><strong>Payments:</strong> plan, subscription status and payment history. Card details are handled by Stripe and never reach our servers.</li>
          <li><strong>Shop, Coins and quests:</strong> your Coin balance and every change to it, the profile items you own or wear, and your quest progress. Quest progress is counted from things you already do in the app.</li>
          <li><strong>Feedback:</strong> the bug reports, ideas and optional screenshots you send us, our replies and the status. Only you and our team can see them.</li>
          <li><strong>Technical data:</strong> session cookie, browser type of signed-in devices, a keyed hash of your IP address for rate limiting (deleted after 2 days), and an audit log of security-relevant actions.</li>
        </ul>
      </Sec>
      <Sec title="3. Purposes and legal bases">
        <ul>
          <li><strong>Providing TOGETHER</strong> (account, profile, feed, Friends and Planet matching, chats, calls, clubs, communities, events, shop, Coins and quests): performance of our contract with you, Art. 6(1)(b) GDPR.</li>
          <li><strong>Safety and moderation</strong> (age separation, spam and abuse prevention, reports, filter terms, audit log): our legitimate interest and our duty to protect members, especially minors, Art. 6(1)(f) and (c) GDPR.</li>
          <li><strong>Club verification:</strong> Art. 6(1)(b) and (f) GDPR, so members can trust that clubs are real.</li>
          <li><strong>Payments and bookkeeping:</strong> Art. 6(1)(b) and (c) GDPR (tax law retention).</li>
          <li><strong>Optional features</strong> (approximate location, news e-mails): your consent, Art. 6(1)(a) GDPR, which you can withdraw any time in Settings.</li>
        </ul>
        <p>Your feed and suggestions are ranked using your interests, follows, activity and the approximate area you chose. We do not use automated decisions with legal or similarly significant effects.</p>
      </Sec>
      <Sec title="4. Young members">
        <p>TOGETHER is for people aged 13 and over. Members aged 13–15 need the consent of a parent or guardian (Art. 8 GDPR) before they can use social features. Adults and members under 18 are strictly separated: they cannot find, match with, message or call each other.</p>
      </Sec>
      <Sec title="5. Who receives data">
        <ul>
          <li><strong>Other members</strong> see what you choose to publish, according to your privacy settings.</li>
          <li><strong>Hosting and e-mail providers</strong> process data on our behalf under data processing agreements (Art. 28 GDPR).</li>
          <li><strong>Stripe Payments Europe Ltd.</strong> processes payments. Stripe may transfer data to the USA under the EU–US Data Privacy Framework and standard contractual clauses.</li>
          <li><strong>Voice rooms and calls</strong> connect your browser directly to the other participants (WebRTC). Unless the operator runs a relay (TURN) server, the participants&apos; devices can see each other&apos;s IP addresses during a call. STUN servers configured by the operator also see your IP address.</li>
          <li><strong>Authorities</strong> only where we are legally obliged, for example to protect a child in danger.</li>
        </ul>
        <p>We do not sell personal data and use no third-party advertising networks or tracking.</p>
        <p>
          <strong>Ads.</strong> Members on the free plan may see clearly labelled ads (&ldquo;Sponsored&rdquo;) in the feed, video browsing, Find Friends and search
          results. TOGETHER shows these ads itself: no ad network receives your data, ads are not chosen from your profile or activity, and members under 18 only see
          campaigns approved for all ages. To limit how often you see the same ad, we count per day how often each campaign was shown to you and whether you tapped it.
          These counts are deleted after 14 days or with your account; statistics for an advertiser contain totals only. When you tap an ad, the advertiser&apos;s website
          opens and its own privacy policy applies. PREMIUM members see no ads, and there are never ads in chats, sign-in, security or account screens.
        </p>
      </Sec>
      <Sec title="6. Cookies and local storage">
        <p>We use one strictly necessary cookie (<code>tg_session</code>) to keep you signed in. Your theme, accent colour and similar display choices are stored in your browser&apos;s local storage. We use no analytics or advertising cookies (ads, too, work without cookies), so no cookie banner is needed.</p>
      </Sec>
      <Sec title="7. How long we keep data">
        <ul>
          <li>Account and profile data: until you delete your account.</li>
          <li>Coins, shop items, quest progress, feedback and its screenshots: until you delete your account.</li>
          <li>Club verification documents: deleted 30 days after the decision.</li>
          <li>Notifications: 180 days. Post view statistics: 90 days. Find Friends skips: 30 days. Planet search requests: 10 minutes; unanswered matches close after 24 hours.</li>
          <li>Payment records: as long as tax law requires (up to 10 years), without your name after account deletion.</li>
        </ul>
      </Sec>
      <Sec title="8. Your rights">
        <p>You have the right to access (Art. 15), rectification (Art. 16), erasure (Art. 17), restriction (Art. 18), data portability (Art. 20) and to object (Art. 21). You can download all your data and delete your account yourself in <Link href="/settings?tab=data">Settings → Your data</Link>. You may withdraw consent at any time. You can also lodge a complaint with a data protection supervisory authority, in particular in your country of residence.</p>
      </Sec>
      <Sec title="9. Security">
        <p>Passwords are hashed with scrypt, connections are encrypted, uploaded images are re-encoded to remove hidden metadata (including GPS), verification documents are encrypted at rest, and database access is restricted per member with row-level security.</p>
      </Sec>
      <Sec title="10. Changes">
        <p>If we change this policy in a way that matters, we tell you in the app and ask you to review it.</p>
      </Sec>
    </Doc>
  );
}
