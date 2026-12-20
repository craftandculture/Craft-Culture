'use client';

import { useEffect, useState } from 'react';

import toggleSection from '@/app/_ui/components/Collapsible/toggleSection';

export interface OrderSectionNavProps {
  sections: { id: string; label: string }[];
}

/**
 * A row of links to the order page's sections, with expand / collapse all
 *
 * Only sections actually on the page are shown: some appear only at certain
 * stages (Stock after approval, Manual invoicing once lines are delivered),
 * and Manual invoicing loads its own data, so the check is repeated shortly
 * after the page first draws.
 *
 * @param props.sections - Every section the page may have, in page order
 */
const OrderSectionNav = ({ sections }: OrderSectionNavProps) => {
  const [present, setPresent] = useState<string[]>([]);

  useEffect(() => {
    const check = () =>
      setPresent(sections.filter((s) => document.getElementById(s.id)).map((s) => s.id));
    check();
    const timers = [400, 1500, 4000].map((ms) => window.setTimeout(check, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [sections]);

  const jump = (id: string) => {
    toggleSection(id, true);
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const shown = sections.filter((s) => present.includes(s.id));
  if (shown.length === 0) return null;

  return (
    <nav
      aria-label="Order sections"
      className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border-muted bg-surface-primary px-2 py-1.5"
    >
      {shown.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => jump(s.id)}
          className="rounded-full px-3 py-1 text-xs font-medium text-text-muted transition-colors hover:bg-fill-muted hover:text-text-primary"
        >
          {s.label}
        </button>
      ))}
      <span className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => toggleSection('*', true)}
          className="rounded-full px-3 py-1 text-xs font-medium text-text-muted hover:bg-fill-muted hover:text-text-primary"
        >
          Expand all
        </button>
        <button
          type="button"
          onClick={() => toggleSection('*', false)}
          className="rounded-full px-3 py-1 text-xs font-medium text-text-muted hover:bg-fill-muted hover:text-text-primary"
        >
          Collapse all
        </button>
      </span>
    </nav>
  );
};

export default OrderSectionNav;
