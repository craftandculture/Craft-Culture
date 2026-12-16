/**
 * Whether a cellar nav link is the page being viewed
 *
 * Exact match on the cellar root, because every other page sits beneath it
 * and a prefix test would light them all at once.
 *
 * @example
 *   isCellarNavOn('/platform/cellar/selling/x', '/platform/cellar/selling'); // true
 *
 * @param pathname - The current pathname
 * @param href - The nav link's href
 * @returns True when the link is active
 */
const isCellarNavOn = (pathname: string, href: string) =>
  href === '/platform/cellar' ? pathname === href : pathname.startsWith(href);

export default isCellarNavOn;
