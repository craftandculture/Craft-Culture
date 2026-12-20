const hits = new Map<string, number[]>();

/**
 * A small sliding-window limit held in this server's memory
 *
 * Best effort: each serverless instance counts on its own, so it slows a
 * script hammering one endpoint rather than guaranteeing a ceiling. The
 * public accept endpoint pairs it with a per-quote cooldown kept on the quote
 * itself, which every instance sees.
 *
 * @example
 *   if (!memoryRateLimit(`accept:${ip}`, 5, 10 * 60_000)) return tooMany();
 *
 * @param key - Who is being counted, e.g. an IP and a route
 * @param max - Requests allowed in the window
 * @param windowMs - Window length in milliseconds
 * @param now - The current time, for tests
 * @returns True when this request is allowed
 */
const memoryRateLimit = (key: string, max: number, windowMs: number, now = Date.now()) => {
  const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);

  if (recent.length >= max) {
    hits.set(key, recent);
    return false;
  }

  recent.push(now);
  hits.set(key, recent);

  // keep the map from growing without bound on a long-lived instance
  if (hits.size > 5000) {
    for (const [k, times] of hits) {
      if (!times.some((at) => now - at < windowMs)) hits.delete(k);
    }
  }

  return true;
};

export default memoryRateLimit;
