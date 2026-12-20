import sectionToggleEvent from './sectionToggleEvent';

/**
 * Open or close a CollapsibleSection, or every one on the page
 *
 * @example
 *   toggleSection('pco-stock', true);
 *   toggleSection('*', false); // collapse all
 *
 * @param id - The section's id, or '*' for all of them
 * @param open - Whether to open it
 */
const toggleSection = (id: string, open: boolean) => {
  window.dispatchEvent(new CustomEvent(sectionToggleEvent, { detail: { id, open } }));
};

export default toggleSection;
