import { env } from "@/server/env";
import { Doc, Sec } from "@/components/legal";

export const metadata = {
  title: "Imprint",
  description: "Who runs TOGETHER and how to contact the operator.",
  alternates: { canonical: "/legal/imprint" },
};

export default function ImprintPage() {
  const op = env.operator;
  const configured = !!(op.name && op.address && op.email);
  return (
    <Doc title="Imprint">
      {configured ? (
        <>
          <Sec title="Service provider">
            <p><strong>{op.name}</strong><br />{op.address.split(/\s*[,\n]\s*/).map((l, i) => <span key={i}>{l}<br /></span>)}</p>
            {op.representative && <p>Represented by: {op.representative}</p>}
          </Sec>
          <Sec title="Contact">
            <p>E-mail: <a href={`mailto:${op.email}`}>{op.email}</a>{op.phone && <><br />Phone: {op.phone}</>}</p>
          </Sec>
          {op.vatId && (
            <Sec title="VAT ID">
              <p>{op.vatId}</p>
            </Sec>
          )}
          <Sec title="Responsible for content">
            <p>{op.representative || op.name}, address as above.</p>
          </Sec>
        </>
      ) : (
        <Sec title="Operator details missing">
          <p>The operator of this TOGETHER installation has not entered their legal details yet. Operators must set OPERATOR_NAME, OPERATOR_ADDRESS and OPERATOR_EMAIL (and, where applicable, OPERATOR_REPRESENTATIVE, OPERATOR_PHONE and OPERATOR_VAT_ID) in <code>04_APP/.env.local</code> before publishing the service.</p>
        </Sec>
      )}
    </Doc>
  );
}
