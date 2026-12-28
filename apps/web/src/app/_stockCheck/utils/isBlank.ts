/**
 * Whether a text field holds nothing worth keeping
 *
 * @example
 *   isBlank('  '); // true
 *
 * @param value - The field
 * @returns True for null, undefined or whitespace
 */
const isBlank = (value: string | null | undefined) => !value || value.trim() === '';

export default isBlank;
