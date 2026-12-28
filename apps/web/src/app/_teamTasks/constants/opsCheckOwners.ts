/**
 * Who the ops checks give their parts to, by email
 *
 * One list, so the Team Tasks checks and the stock checker route the same
 * kinds of problem to the same people.
 */
const OPS_CHECK_OWNERS = {
  LARAINE: 'laraine@craftculture.xyz',
  JYOTHI: 'jyothi@craftculture.xyz',
  SOPHIE: 'sophie@craftculture.xyz',
  KEVIN: 'kevin@craftculture.xyz',
  WAREHOUSE: 'warehouse@craftculture.xyz',
} as const;

export default OPS_CHECK_OWNERS;
