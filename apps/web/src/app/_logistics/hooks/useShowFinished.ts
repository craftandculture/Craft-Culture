'use client';

import { useEffect, useState } from 'react';

export interface ShowFinished {
  delivered: boolean;
  cancelled: boolean;
}

const HIDDEN: ShowFinished = { delivered: false, cancelled: false };

/**
 * Whether finished jobs are shown, remembered per browser
 *
 * Logistics screens list live work only; delivered and cancelled jobs come
 * back with a switch each. The choice is kept in this browser so a person who
 * likes them on does not switch them on every visit. Storage can be missing
 * (private windows), so it falls back to hidden.
 *
 * @example
 *   const [show, setShow] = useShowFinished('logistics.shipments');
 *
 * @param key - Which screen the choice belongs to
 * @returns The choice and a setter for one switch
 */
const useShowFinished = (key: string) => {
  const storageKey = `${key}.showFinished`;
  const [show, setShowState] = useState<ShowFinished>(HIDDEN);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) setShowState({ ...HIDDEN, ...(JSON.parse(saved) as Partial<ShowFinished>) });
    } catch {
      // Hidden is the default; nothing to restore
    }
  }, [storageKey]);

  const setShow = (which: keyof ShowFinished, on: boolean) => {
    setShowState((prev) => {
      const next = { ...prev, [which]: on };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Not remembered; still applies for this visit
      }
      return next;
    });
  };

  return [show, setShow] as const;
};

export default useShowFinished;
