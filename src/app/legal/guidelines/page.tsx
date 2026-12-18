import { Doc, Sec } from "@/components/legal";

export const metadata = {
  title: "Community guidelines",
  description: "How we treat each other on TOGETHER, how young members are protected, and what to do when something goes wrong.",
  alternates: { canonical: "/legal/guidelines" },
};

export default function GuidelinesPage() {
  return (
    <Doc title="Community guidelines" intro={<p>TOGETHER is about real people doing real things together. These rules keep it friendly and safe. Breaking them can lead to removed content, a suspension or a permanent ban.</p>}>
      <Sec title="Be kind">
        <ul>
          <li>No harassment, bullying, threats or hate based on who someone is.</li>
          <li>Disagree respectfully. Don&apos;t pile on.</li>
          <li>Respect a &quot;no&quot;: a declined request, a skipped match or a blocked account is final.</li>
        </ul>
      </Sec>
      <Sec title="Protect young members">
        <ul>
          <li>Adults and members under 18 cannot contact each other on TOGETHER. Never try to get around this, for example by lying about your age or moving the conversation elsewhere.</li>
          <li>Never ask anyone under 18 for photos, personal details, or to meet alone.</li>
          <li>Any sexual content involving minors is reported to the authorities.</li>
        </ul>
      </Sec>
      <Sec title="Keep it real and honest">
        <ul>
          <li>Use your real age. Don&apos;t impersonate people, clubs or organisations.</li>
          <li>No spam, scams, fake giveaways or pyramid schemes.</li>
          <li>Team and activity posts must be genuine.</li>
        </ul>
      </Sec>
      <Sec title="Keep it safe">
        <ul>
          <li>No violence, self-harm encouragement, dangerous challenges or illegal goods.</li>
          <li>No nudity or sexual content.</li>
          <li>Don&apos;t share other people&apos;s private information, including where they live.</li>
          <li>Meet in public places. Community events only show public meeting points; club addresses are verified.</li>
        </ul>
      </Sec>
      <Sec title="Not a dating app">
        <p>Planet matching and Find Friends are for friendship, hobbies and teams. Flirting, romantic or sexual advances are not allowed.</p>
      </Sec>
      <Sec title="If something goes wrong">
        <p>Use Report on any profile, post, comment, message, club, community or event. Reports are anonymous. Block anyone you don&apos;t want to hear from. In an emergency, call your local emergency number (112 in the EU).</p>
      </Sec>
    </Doc>
  );
}
