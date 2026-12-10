/**
 * Per-browser memory for the addresses typed into Vision forms
 *
 * The forwarder and C&C's own consignee address rarely change, so the last
 * ones used are offered again. Best effort only: storage can be blocked, and
 * the form works the same without it.
 */
export const readRemembered = <T extends object>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<T>) } : fallback;
  } catch {
    return fallback;
  }
};

export const writeRemembered = (key: string, value: object) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: nothing to remember */
  }
};
