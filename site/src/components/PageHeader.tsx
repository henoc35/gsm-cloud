import type { ReactNode } from 'react';

export function PageHeader({ kicker, title, lead, children }: { kicker?: string; title: string; lead?: string; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden bg-brand-700 text-brand-100">
      <div className="grid-lines absolute inset-0" aria-hidden="true" />
      <div className="container-page relative py-16 sm:py-20">
        {kicker && <p className="eyebrow mb-4 text-accent">{kicker}</p>}
        <h1 className="max-w-3xl text-4xl font-bold text-white sm:text-5xl">{title}</h1>
        {lead && <p className="mt-5 max-w-2xl text-lg leading-relaxed text-stone-300">{lead}</p>}
        {children}
      </div>
    </section>
  );
}
