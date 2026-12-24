/**
 * Today's date in Dubai as YYYY-MM-DD, the default day for a payment
 *
 * @example
 *   todayInDubai(); // '2026-12-24'
 *
 * @returns The day in Dubai
 */
const todayInDubai = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });

export default todayInDubai;
