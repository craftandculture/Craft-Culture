'use client';

import { IconChevronDown } from '@tabler/icons-react';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';

import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import Icon from '@/app/_ui/components/Icon/Icon';
import Typography from '@/app/_ui/components/Typography/Typography';

import sectionToggleEvent from './sectionToggleEvent';

export interface CollapsibleSectionProps {
  /** DOM id, also the key the visitor's open/closed choice is kept under */
  id: string;
  title: string;
  subtitle?: string;
  icon?: TablerIcon;
  /** Shown beside the title at all times, so a closed section still says what is in it */
  summary?: ReactNode;
  /** Shown in the header only while open, e.g. a filter or an action */
  actions?: ReactNode;
  /** Opens the section whatever the visitor chose before, and marks it */
  attention?: boolean;
  defaultOpen?: boolean;
  /**
   * 'card' frames the body in a card; 'group' is a slim header over content
   * that brings its own cards, so cards are never nested
   */
  variant?: 'card' | 'group';
  className?: string;
  children: ReactNode;
}

const storageKey = (id: string) => `cc:section:${id}`;

const readStored = (id: string) => {
  try {
    const value = window.localStorage.getItem(storageKey(id));
    return value === 'open' ? true : value === 'closed' ? false : null;
  } catch {
    return null;
  }
};

/**
 * A card whose body folds away under its header
 *
 * Long admin pages stay short: a section opens by default only when it needs
 * someone (`attention`) or when it is the usual place to work, and otherwise
 * shows a one-line summary. The visitor's own choice is remembered per
 * section, except that a section needing attention always opens.
 * The body stays mounted while closed, so half-typed input survives.
 */
const CollapsibleSection = ({
  id,
  title,
  subtitle,
  icon,
  summary,
  actions,
  attention = false,
  defaultOpen = false,
  variant = 'card',
  className,
  children,
}: CollapsibleSectionProps) => {
  const bodyId = useId();
  const [open, setOpen] = useState(attention || defaultOpen);

  // The remembered choice is read after mount, so server and client agree
  useEffect(() => {
    if (attention) {
      setOpen(true);
      return;
    }
    const stored = readStored(id);
    if (stored !== null) setOpen(stored);
  }, [id, attention]);

  useEffect(() => {
    const onToggle = (event: Event) => {
      const { detail } = event as CustomEvent<{ id: string; open: boolean }>;
      if (detail.id === id || detail.id === '*') setOpen(detail.open);
    };
    window.addEventListener(sectionToggleEvent, onToggle);
    return () => window.removeEventListener(sectionToggleEvent, onToggle);
  }, [id]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(storageKey(id), next ? 'open' : 'closed');
    } catch {
      // Private windows may refuse storage; the section still toggles
    }
  };

  const header = (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${variant === 'card' ? 'px-4 py-3' : 'py-1'}`}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={bodyId}
        className="group flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <Icon
          icon={IconChevronDown}
          size="sm"
          colorRole="muted"
          className={`shrink-0 transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
        />
        {icon && <Icon icon={icon} size="sm" colorRole="muted" className="shrink-0" />}
        <span className="min-w-0">
          <Typography variant="headingSm" className="group-hover:underline group-hover:underline-offset-4">
            {title}
          </Typography>
          {open && subtitle && (
            <Typography variant="bodyXs" colorRole="muted" className="block">
              {subtitle}
            </Typography>
          )}
        </span>
        {attention && (
          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
            Needs action
          </span>
        )}
      </button>
      {summary && <div className="flex flex-wrap items-center gap-2 text-xs">{summary}</div>}
      {open && actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );

  if (variant === 'group') {
    return (
      <section id={id} className={`scroll-mt-20 ${className ?? ''}`}>
        <div
          className={`rounded-xl border bg-surface-primary px-4 py-2 ${
            attention ? 'border-amber-400/60' : 'border-border-muted'
          }`}
        >
          {header}
        </div>
        <div id={bodyId} hidden={!open} className="mt-3">
          {children}
        </div>
      </section>
    );
  }

  return (
    <Card id={id} className={`scroll-mt-20 ${attention ? 'ring-1 ring-amber-400/60' : ''} ${className ?? ''}`}>
      <CardContent className="p-0">
        {header}
        <div id={bodyId} hidden={!open} className="border-t border-border-muted px-4 pt-4 pb-4">
          {children}
        </div>
      </CardContent>
    </Card>
  );
};

export default CollapsibleSection;
