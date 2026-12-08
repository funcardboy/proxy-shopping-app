export type ItemTagType = 'split-order' | 'shipping' | 'regular';

export interface ParsedItemTag {
  type: ItemTagType;
  batchId?: string;
  shippingBatchId?: string;
  linkedOrderBatchId?: string | null;
  batchTs?: number;
  batchSeq?: number;
  batchTitle?: string | null;
  orderNumber?: string | null;
  cleanDescription: string;
}

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const val = Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;
  return val === 0 ? 0 : n < 0 ? -val : val;
}

export function sanitizeTagText(text: string): string {
  return String(text ?? '')
    .replace(/[\[\]|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SPLIT_ORDER_REGEX = /^\[SPL-(\d+)-(\d+)(?:\|([^\]]+))?\]\s*(.*)$/;
const SHIPPING_REGEX = /^\[運費\|SHP-(\d+)(?:\|(SPL-\d+))?\]\s*(.*)$/;

export function parseItemDescription(raw: string): ParsedItemTag {
  const input = String(raw ?? '').trim();

  const splitMatch = input.match(SPLIT_ORDER_REGEX);
  if (splitMatch) {
    const [, ts, seq, title, restRaw] = splitMatch;
    const rest = (restRaw ?? '').trim();
    const orderMatch = rest.match(/^(.*?)\s*\((\d+)\)$/);
    const hasValidSplitName = orderMatch && orderMatch[1].trim().length > 0;

    return {
      type: 'split-order',
      batchId: `SPL-${ts}`,
      batchTs: Number(ts),
      batchSeq: Number(seq),
      batchTitle: title ? title.trim() : null,
      orderNumber: hasValidSplitName ? orderMatch[2] : null,
      cleanDescription: hasValidSplitName ? orderMatch[1].trim() : rest,
    };
  }

  const shippingMatch = input.match(SHIPPING_REGEX);
  if (shippingMatch) {
    const [, ts, linkedBatchId, restRaw] = shippingMatch;
    return {
      type: 'shipping',
      shippingBatchId: `SHP-${ts}`,
      batchTs: Number(ts),
      linkedOrderBatchId: linkedBatchId || null,
      cleanDescription: (restRaw ?? '').trim(),
    };
  }

  return {
    type: 'regular',
    cleanDescription: input,
  };
}

export function formatSplitOrderDescription(params: {
  batchTs: number | string;
  seq: number;
  title?: string | null;
  description: string;
  orderNumber?: string | null;
}): string {
  const cleanTitle = params.title ? sanitizeTagText(params.title) : '';
  const prefix = `[SPL-${params.batchTs}-${params.seq}${cleanTitle ? `|${cleanTitle}` : ''}]`;
  const cleanDesc = params.description.trim();
  const orderSuffix = params.orderNumber ? ` (${String(params.orderNumber).trim()})` : '';
  return `${prefix} ${cleanDesc}${orderSuffix}`.trim();
}

export function rewriteSplitOrderPrefix(
  rawDescription: string,
  opts: { newTitle?: string | null; newCleanDescription?: string }
): string {
  const parsed = parseItemDescription(rawDescription);
  if (parsed.type !== 'split-order' || !parsed.batchTs || !parsed.batchSeq) {
    return opts.newCleanDescription !== undefined ? opts.newCleanDescription.trim() : rawDescription;
  }

  const nextTitle =
    opts.newTitle === undefined
      ? parsed.batchTitle
      : opts.newTitle
        ? sanitizeTagText(opts.newTitle)
        : null;

  const nextCleanDescription =
    opts.newCleanDescription !== undefined
      ? opts.newCleanDescription.trim()
      : parsed.cleanDescription;

  // Avoid double-appending (orderNumber) if the user typed it manually
  const alreadyHasOrderNumber =
    parsed.orderNumber &&
    new RegExp(`\\(${parsed.orderNumber}\\)$`).test(nextCleanDescription);

  return formatSplitOrderDescription({
    batchTs: parsed.batchTs,
    seq: parsed.batchSeq,
    title: nextTitle,
    description: nextCleanDescription,
    orderNumber: alreadyHasOrderNumber ? null : parsed.orderNumber,
  });
}

export function formatShippingDescription(params: {
  shippingTs: number | string;
  title: string;
  splitDetail?: string | null;
  linkedBatchId?: string | null;
}): string {
  const cleanTitle = sanitizeTagText(params.title) || '運費';
  const linked = params.linkedBatchId && /^SPL-\d+$/.test(params.linkedBatchId)
    ? `|${params.linkedBatchId}`
    : '';
  const detail = params.splitDetail ? ` (${params.splitDetail.trim()})` : '';
  return `[運費|SHP-${params.shippingTs}${linked}] ${cleanTitle}${detail}`;
}
