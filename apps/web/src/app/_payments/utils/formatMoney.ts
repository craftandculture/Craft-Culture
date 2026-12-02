/**
 * An amount with its currency code, e.g. "AED 39,307.45"
 *
 * @example
 *   formatMoney('USD', 2000); // 'USD 2,000.00'
 *   formatMoney('USD', 2000.4, 0); // 'USD 2,000'
 *
 * @param currency - ISO currency code
 * @param amount - The amount
 * @param decimals - Decimal places, 2 by default
 * @returns The formatted amount
 */
const formatMoney = (currency: string, amount: number, decimals = 2) =>
  `${currency} ${amount.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

export default formatMoney;
