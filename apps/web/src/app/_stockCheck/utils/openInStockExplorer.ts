import { STOCK_EXPLORER_URL } from '../constants/stockCheckSettings';
import type { StockCheckAction } from '../types/StockCheck';

/**
 * A card button that opens Stock Explorer searched to one wine
 *
 * @param search - The LWIN or name to search for
 * @param label - The button text
 * @returns The link action
 */
const openInStockExplorer = (search: string, label = 'Open in Stock Explorer'): StockCheckAction => ({
  kind: 'link',
  href: `${STOCK_EXPLORER_URL}?q=${encodeURIComponent(search)}`,
  label,
});

export default openInStockExplorer;
