import { STOCK_CHECK_SHADOW_ENV } from '../constants/stockCheckSettings';

/**
 * Whether the stock checker is in shadow mode: safe fixes are recorded as
 * "would fix" and nothing is written
 *
 * On unless `STOCK_CHECK_SHADOW` is explicitly 'off', so a missing setting
 * can never let it start changing stock.
 *
 * @example
 *   if (isStockCheckShadow()) recordOnly();
 *
 * @returns True unless shadow mode has been switched off
 */
const isStockCheckShadow = () =>
  (process.env[STOCK_CHECK_SHADOW_ENV] ?? '').trim().toLowerCase() !== 'off';

export default isStockCheckShadow;
