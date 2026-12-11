import type { ReactNode } from "react";

/** Typography for long legal and help texts (server component). */
export function Doc({ title, updated, intro, children }: { title: string; updated?: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <article className="legal">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
      {updated && <p className="mt-2 text-caption text-fg-3">Last updated {updated}</p>}
      {intro && <div className="mt-5 text-[16px] leading-relaxed text-fg-2">{intro}</div>}
      <div className="mt-8 space-y-8">{children}</div>
    </article>
  );
}

export function Sec({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      <div className="space-y-3 text-body leading-relaxed text-fg-2 [&_a]:font-semibold [&_a]:text-accent [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-fg">{children}</div>
    </section>
  );
}
