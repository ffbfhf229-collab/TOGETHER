import { Doc, Sec } from "@/components/legal";

export const metadata = {
  title: "Credits",
  description: "The photographers and open-source projects TOGETHER is built with.",
  alternates: { canonical: "/legal/credits" },
};

const PHOTOS = [
  ["Friends together", "Simi Iluyomade", "tvbxqXI5mmo"],
  ["Five-a-side football", "christopher lemercier", "BZGIyawVX0s"],
  ["Gaming squad", "ELLA DON", "nGabsCyFVps"],
  ["Club music band", "Les Taylor", "ngxV7b13S3A"],
  ["Run club", "Fitsum Admasu", "oGv9xIl7DkY"],
  ["Hiking community", "David Schultz", "R52uFXuPdlE"],
  ["Football training", "Nina Antonian", "k0Dey8gD3t0"],
  ["Open mic night", "Fenghua", "-uqSsVEIT1Y"],
];

const SOFTWARE = [
  ["Next.js", "MIT"], ["React", "MIT"], ["Tailwind CSS", "MIT"], ["Motion", "MIT"], ["Lucide icons", "ISC"], ["SWR", "MIT"], ["Zod", "MIT"],
  ["PostgreSQL", "PostgreSQL License"], ["postgres.js", "Unlicense"], ["sharp / libvips", "Apache-2.0 / LGPL-3.0"], ["Stripe Node.js", "MIT"], ["Nodemailer", "MIT-0"],
  ["Inter & Inter Tight typefaces", "SIL Open Font License 1.1"],
];

export default function CreditsPage() {
  return (
    <Doc title="Credits" intro={<p>TOGETHER is built with the help of these photographers and open-source projects. Thank you.</p>}>
      <Sec title="Photography">
        <p>Landing page photos are from Unsplash, used under the <a href="https://unsplash.com/license" target="_blank" rel="noreferrer">Unsplash License</a>.</p>
        <ul>
          {PHOTOS.map(([what, who, id]) => (
            <li key={id}>{what}: photo by <a href={`https://unsplash.com/photos/${id}`} target="_blank" rel="noreferrer">{who}</a></li>
          ))}
        </ul>
      </Sec>
      <Sec title="Software">
        <ul>
          {SOFTWARE.map(([name, licence]) => <li key={name}>{name} ({licence})</li>)}
        </ul>
      </Sec>
    </Doc>
  );
}
