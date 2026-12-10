/**
 * The small XML toolkit Vision files are written with
 *
 * Vision reads html4-compatible XML, so &, <, >, " and ' are escaped. Empty
 * values are left out entirely: Vision treats a field that is not sent as
 * not used, and some fields fail validation when sent empty.
 */

export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** One element per field, in the order given; null, undefined and '' are skipped */
export const segment = (
  tag: string,
  fields: Array<[string, string | number | null | undefined]>,
  indent = '    ',
) => {
  const inner = fields
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([name, value]) => `${indent}  <${name}>${escapeXml(String(value))}</${name}>`)
    .join('\n');
  return `${indent}<${tag}>\n${inner}\n${indent}</${tag}>`;
};

/** dd/mm/yyyy in UK time, the only date format Vision accepts */
export const visionDate = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')}`;
};

/** yymmdd_hhmmss in UK time, for file names */
export const visionStamp = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}_${get('hour')}${get('minute')}${get('second')}`;
};

/** Money to two decimals, as Vision's CU fields require */
export const money = (value: number) => value.toFixed(2);

/**
 * The product code Vision holds a wine under
 *
 * Vision's product code field is 20 characters, and the dashed LWIN18
 * (1012345-2018-06-00750) is 21, so C&C codes Coterie products as the compact
 * 18-digit LWIN. normalizeLwin18 turns it back into the dashed form on import.
 */
export const visionProductCode = (lwin18: string) => lwin18.replace(/-/g, '');

/**
 * A phone number in E.164 (+ and digits only), or null when it cannot be one
 *
 * A number without its country code is not guessed at: C&C's contacts are in
 * the UAE and the UK, and a leading 0 means either.
 */
export const e164 = (phone: string | null | undefined) => {
  if (!phone) return null;
  const digits = phone.replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  const international = digits.startsWith('00') ? `+${digits.slice(2)}` : digits;
  return /^\+\d{7,15}$/.test(international) ? international : null;
};

/** The prolog and the schema comment Vision requires before the root element */
export const visionHeader = (schemaVersion: number) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!-- SCHEMA_VERSION: ${schemaVersion} -->`;
