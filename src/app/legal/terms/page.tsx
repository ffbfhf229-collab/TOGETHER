import Link from "next/link";
import { env } from "@/server/env";
import { Doc, Sec } from "@/components/legal";
import { PLANS, POLICY_VERSION, formatEuro } from "@/lib/constants";

export const metadata = {
  title: "Terms of service",
  description: "The rules for using TOGETHER, its paid plans, Coins and your account.",
  alternates: { canonical: "/legal/terms" },
};

export default function TermsPage() {
  const op = env.operator;
  return (
    <Doc title="Terms of service" updated={POLICY_VERSION} intro={<p>These terms apply between you and {op.name || "the operator named in the imprint"} (&quot;we&quot;) when you use TOGETHER.</p>}>
      <Sec title="1. Who can use TOGETHER">
        <ul>
          <li>You must be at least 13 years old. If you are 13–15, a parent or guardian must confirm your account.</li>
          <li>Give a correct date of birth. Adults and members under 18 are kept apart, and a false age can put others at risk. We close accounts with a deliberately false age.</li>
          <li>One personal account per person. Accounts are not transferable.</li>
        </ul>
      </Sec>
      <Sec title="2. Not a dating service">
        <p>TOGETHER is for friendship, teams, clubs and activities. Using it to look for romantic or sexual contact, especially with minors, is forbidden and leads to immediate account closure and, where required, a report to the authorities.</p>
      </Sec>
      <Sec title="3. Your content">
        <p>You keep the rights to what you post. You give us a non-exclusive, free licence to host, show and distribute it within TOGETHER, as long as it is online. You are responsible for having the rights to what you upload and for following the <Link href="/legal/guidelines">community guidelines</Link>.</p>
      </Sec>
      <Sec title="4. Moderation">
        <p>We may remove content, limit features, suspend or close accounts that break these terms or the guidelines. We tell you why, and you can reply to the notice to ask for a review. Reports are handled by trained staff.</p>
      </Sec>
      <Sec title="5. Clubs">
        <p>Only real organisations may register as clubs. Registrants confirm that they are allowed to act for the organisation and that the documents are genuine. &quot;Verified&quot; means we checked the documents provided; it is not a guarantee of the club&apos;s services. Clubs are responsible for their own activities and events.</p>
      </Sec>
      <Sec title="6. Plans and payments">
        <ul>
          <li>{PLANS.free.name} is free forever (up to {PLANS.free.entitlements.postsPerWeek} posts per week). {PLANS.premium.name} (from {formatEuro(PLANS.premium.monthlyCents ?? 0)}/month, for you) and {PLANS.club.name} (from {formatEuro(PLANS.club.monthlyCents ?? 0)}/month, for a verified club) are separate subscriptions, billed monthly or, where offered, yearly. The price shown at checkout applies. Prices include VAT. Earlier Plus and Master subscriptions keep running on their existing terms until cancelled.</li>
          <li>Subscriptions renew at the end of each billing period (month or year) until cancelled. You can cancel at any time in Settings → Subscription; the plan stays active until the end of the paid period.</li>
          <li>Coins are earned in the app, through quests and, where we offer it, through a subscription. They have no cash value, cannot be bought, sold, transferred or paid out, and only unlock profile items in the Shop. Coins you have earned stay when a subscription ends; if a payment is refunded in full, the Coins granted for it are taken back as far as they are still there.</li>
          <li>Post promotions are one-time payments for the chosen number of days.</li>
          <li>Payments are processed by Stripe. Payments are only possible from age 18.</li>
          <li><strong>Right of withdrawal (EU consumers):</strong> you may withdraw from a purchase within 14 days without giving a reason by contacting us. If you asked us to start the service immediately, you pay for the part already provided.</li>
        </ul>
      </Sec>
      <Sec title="7. Safety and meeting in person">
        <p>Meet people from TOGETHER in public places, tell someone where you are going, and leave if you feel uncomfortable. We cannot check every member and are not responsible for the behaviour of members offline, but we act on every report.</p>
      </Sec>
      <Sec title="8. Liability">
        <p>We are liable without limitation for intent, gross negligence and injury to life, body or health. For slight negligence we are only liable for breaches of essential contractual duties, limited to the typical, foreseeable damage. Mandatory consumer protection law remains unaffected.</p>
      </Sec>
      <Sec title="9. Ending your account">
        <p>You can delete your account at any time in Settings. We may end accounts with two weeks&apos; notice, or immediately for serious violations.</p>
      </Sec>
      <Sec title="10. Changes and law">
        <p>We announce material changes in advance in the app. The law of the operator&apos;s country of establishment applies; as a consumer you keep the protection of the mandatory law of your country of residence. The EU online dispute resolution platform is at <a href="https://ec.europa.eu/consumers/odr" rel="noreferrer" target="_blank">ec.europa.eu/consumers/odr</a>. We are not obliged and not willing to take part in consumer arbitration proceedings.</p>
      </Sec>
    </Doc>
  );
}
