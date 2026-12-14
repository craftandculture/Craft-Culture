export interface ExtractedItem {
  productName?: string;
  description?: string;
  producer?: string;
  vintage?: number;
  lwin?: string;
  bottleSize?: string;
  bottlesPerCase?: number;
  bottles?: number;
  cases?: number;
  productSizeL?: number;
  totalSizeL?: number;
  unitPrice?: number;
  unitPriceBasis?: 'bottle' | 'case';
  total?: number;
}

/**
 * Turn the invoice reader's lines into purchase lines, in bottles
 *
 * The same reading of a line the shipment importer uses: a bottle count is
 * taken as given, printed litres prove it, cases × pack otherwise; the price
 * per bottle comes from the line total wherever there is one.
 *
 * @param items - Lines from extractDocument or extractSheet
 * @returns Lines for createPurchase, and the ones that could not be read
 */
const linesFromExtraction = (items: ExtractedItem[]) => {
  const lines = [];
  const unread: string[] = [];

  for (const item of items) {
    const productName = (item.productName || item.description || '').trim();
    const sizeText = (item.bottleSize ?? '').toLowerCase();
    const bottleSizeMl = sizeText.includes('ml')
      ? parseInt(sizeText.replace(/[^0-9]/g, ''), 10) || 750
      : sizeText.includes('l')
        ? Math.round(parseFloat(sizeText.replace(/[^0-9.]/g, '')) * 1000) || 750
        : item.productSizeL
          ? Math.round(item.productSizeL * 1000)
          : 750;
    const pack = item.bottlesPerCase && item.bottlesPerCase > 0 ? item.bottlesPerCase : null;
    const fromLitres =
      item.productSizeL && item.totalSizeL ? Math.round(item.totalSizeL / item.productSizeL) : null;
    const bottles = Math.round(item.bottles ?? fromLitres ?? (item.cases != null ? item.cases * (pack ?? 1) : 0));

    if (!productName || bottles <= 0) {
      unread.push(productName || 'A line with no name');
      continue;
    }

    const unitPrice = item.total
      ? item.total / bottles
      : item.unitPriceBasis === 'case' && item.unitPrice && pack
        ? item.unitPrice / pack
        : (item.unitPrice ?? null);

    lines.push({
      productName,
      producer: item.producer ?? null,
      vintage: item.vintage && item.vintage >= 1800 && item.vintage <= 2100 ? Math.round(item.vintage) : null,
      lwin: item.lwin ?? null,
      bottleSizeMl,
      bottlesPerCase: pack,
      bottles,
      unitPrice: unitPrice != null ? Math.round(unitPrice * 10000) / 10000 : null,
      lineTotal: item.total ?? (unitPrice != null ? Math.round(unitPrice * bottles * 100) / 100 : null),
      sourceItem: item as Record<string, unknown>,
    });
  }

  return { lines, unread };
};

export default linesFromExtraction;
