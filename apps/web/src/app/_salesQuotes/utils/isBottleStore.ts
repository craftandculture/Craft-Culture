/**
 * Whether a client name is The Bottle Store (TBS), whose quotes carry their
 * onward UAE price as an extra column
 *
 * @example
 *   isBottleStore('The Bottle Store'); // true
 *   isBottleStore('TBS UAE'); // true
 *
 * @param client - The client name as typed on the quote
 * @returns True for The Bottle Store
 */
const isBottleStore = (client: string) =>
  /bottle\s*store|\btbs\b/i.test(client);

export default isBottleStore;
