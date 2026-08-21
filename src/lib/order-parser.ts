export interface ParsedItem {
  orderNumber: string;
  description: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

/**
 * Parse pasted text into structured items
 * Format:
 *   246939
 *   アイドルマスター...ライト 高森藍子：1×1,300円=1,300円
 *
 * Handles:
 * - Both fullwidth (：) and ASCII (:) colons
 * - Comma-separated numbers
 * - Blank lines between entries
 */
export function parseOrderText(text: string): ParsedItem[] {
  const items: ParsedItem[] = [];
  if (!text) return items;

  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);

  let i = 0;
  while (i < lines.length) {
    // Look for a pure-digit line (order number)
    if (!/^\d+$/.test(lines[i])) {
      i++;
      continue;
    }

    const orderNumber = lines[i];
    i++;

    // Next non-empty line should be the detail line
    while (i < lines.length && /^\d+$/.test(lines[i])) {
      // Skip consecutive digit-only lines (shouldn't happen but defensive)
      i++;
    }
    if (i >= lines.length) break;

    const detailLine = lines[i];
    const match = detailLine.match(/^(.+?)[：:]\s*(\d+)\s*[×xX*]\s*([\d,]+)\s*円\s*=\s*([\d,]+)\s*円$/);

    if (match) {
      items.push({
        orderNumber,
        description: match[1].trim(),
        quantity: parseInt(match[2], 10),
        unitPrice: parseInt(match[3].replace(/,/g, ''), 10),
        subtotal: parseInt(match[4].replace(/,/g, ''), 10),
      });
    }

    i++;
  }

  return items;
}
