/** A non-breaking space: Loops counts it as filled, and it prints as nothing */
export const LOOPS_BLANK = ' ';

/**
 * Text for a Loops list field that may have nothing to say
 *
 * Loops refuses the whole email when a list field is empty: "Missing required
 * data variable(s): wines[].detail" failed Ihab's and Ahmed's cellar emails on
 * 11 and 17 December 2026 because one wine had no region on file. A
 * non-breaking space keeps the email valid and the line blank.
 *
 * @example
 *   detail: loopsText(region); // "Pauillac, Bordeaux", or a blank that Loops accepts
 *
 * @param text - What the field would say
 * @returns The text, or a blank Loops accepts
 */
const loopsText = (text: string | null | undefined) => (text && text.trim() ? text : LOOPS_BLANK);

export default loopsText;
