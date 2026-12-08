import type { Customer, Item, Payment } from './google-sheets/api';
import { parseItemDescription, round2 } from './item-tags';

export function formatHkd(amount: number): string {
  const rounded = round2(Number(amount) || 0);
  return rounded.toLocaleString('en-HK', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatBalanceText(balance: number): string {
  const rounded = round2(balance);
  if (rounded > 0.01) {
    return `佢欠我 $${formatHkd(rounded)}`;
  }
  if (rounded < -0.01) {
    return `我欠佢 $${formatHkd(Math.abs(rounded))}`;
  }
  return '已清數';
}

export interface CustomerBalanceSummary {
  samBuyForCust: number;
  samPayToCust: number;
  custToSam: number;
  totalOwedByCust: number;
  totalOwedBySam: number;
  balance: number;
}

export function calculateCustomerBalance(
  customerId: string,
  items: Item[],
  payments: Payment[]
): CustomerBalanceSummary {
  const activeItems = items.filter((i) => !i.cleared && i.customerId === customerId);
  const activePayments = payments.filter((p) => !p.cleared && p.customerId === customerId);

  const samBuyForCust = round2(
    activeItems.reduce((sum, i) => sum + (Number(i.costHkd) || 0), 0)
  );
  const samPayToCust = round2(
    activePayments
      .filter((p) => p.direction === 'out')
      .reduce((sum, p) => sum + (Number(p.amountHkd) || 0), 0)
  );
  const custToSam = round2(
    activePayments
      .filter((p) => (p.direction || 'in') === 'in')
      .reduce((sum, p) => sum + (Number(p.amountHkd) || 0), 0)
  );

  const totalOwedByCust = round2(samBuyForCust + samPayToCust);
  const totalOwedBySam = custToSam;
  const balance = round2(totalOwedByCust - totalOwedBySam);

  return {
    samBuyForCust,
    samPayToCust,
    custToSam,
    totalOwedByCust,
    totalOwedBySam,
    balance,
  };
}

export type ShippingSplitMode = 'equal' | 'weight' | 'custom';

export interface ShippingParticipantInput {
  customerId: string;
  weight?: number;
  customAmount?: number;
}

export interface ShippingSplitInput {
  currency: 'HKD' | 'JPY';
  totalAmount: number;
  exchangeRate: number;
  mode: ShippingSplitMode;
  includeSelf: boolean;
  selfWeight?: number;
  selfCustomAmount?: number;
  participants: ShippingParticipantInput[];
}

export interface ShippingShareResult {
  customerId: string;
  shareAmount: number;
  shareHkd: number;
  shareRatio: number;
}

export interface ShippingSplitResult {
  shares: ShippingShareResult[];
  selfAmount: number;
  selfHkd: number;
  customerTotal: number;
  customerTotalHkd: number;
  allocatedTotal: number;
  remaining: number;
}

export function calculateShippingSplits(input: ShippingSplitInput): ShippingSplitResult {
  const currency = input.currency === 'JPY' ? 'JPY' : 'HKD';
  const totalAmount = Math.max(0, Number(input.totalAmount) || 0);
  const effectiveRate = currency === 'JPY' ? Math.max(0, Number(input.exchangeRate) || 0) : 1;
  const participants = input.participants || [];
  const includeSelf = Boolean(input.includeSelf);

  const roundCur = (n: number) => (currency === 'JPY' ? Math.round(n) : round2(n));
  const toHkd = (amt: number) => (currency === 'JPY' ? round2(amt * effectiveRate) : round2(amt));

  if (participants.length === 0) {
    const selfAmount =
      includeSelf && input.mode === 'custom'
        ? roundCur(Math.max(0, Number(input.selfCustomAmount) || 0))
        : 0;
    const selfHkd = toHkd(selfAmount);
    return {
      shares: [],
      selfAmount,
      selfHkd,
      customerTotal: 0,
      customerTotalHkd: 0,
      allocatedTotal: selfAmount,
      remaining: roundCur(totalAmount - selfAmount),
    };
  }

  let rawShares: number[] = [];
  let selfAmount = 0;

  if (input.mode === 'equal') {
    const divisor = participants.length + (includeSelf ? 1 : 0);
    const each = totalAmount / divisor;
    const roundedEach = roundCur(each);
    rawShares = participants.map(() => roundedEach);
    const custSum = roundCur(rawShares.reduce((s, v) => s + v, 0));
    if (includeSelf) {
      selfAmount = roundCur(Math.max(0, totalAmount - custSum));
    }
  } else if (input.mode === 'weight') {
    const custWeights = participants.map((p) => Math.max(0, Number(p.weight) || 0));
    const selfW = includeSelf ? Math.max(0, Number(input.selfWeight) || 0) : 0;
    const totalWeight = custWeights.reduce((s, w) => s + w, 0) + selfW;

    if (totalWeight <= 0) {
      rawShares = participants.map(() => 0);
      selfAmount = 0;
    } else {
      rawShares = custWeights.map((w) => roundCur((totalAmount * w) / totalWeight));
      const custSum = roundCur(rawShares.reduce((s, v) => s + v, 0));
      if (includeSelf && selfW > 0) {
        selfAmount = roundCur(Math.max(0, totalAmount - custSum));
      }
    }
  } else {
    rawShares = participants.map((p) => roundCur(Math.max(0, Number(p.customAmount) || 0)));
    selfAmount = includeSelf ? roundCur(Math.max(0, Number(input.selfCustomAmount) || 0)) : 0;
  }

  const shares: ShippingShareResult[] = participants.map((p, idx) => {
    const shareAmount = rawShares[idx] ?? 0;
    const shareHkd = toHkd(shareAmount);
    const shareRatio = totalAmount > 0 ? shareAmount / totalAmount : 0;
    return {
      customerId: p.customerId,
      shareAmount,
      shareHkd,
      shareRatio,
    };
  });

  const customerTotal = roundCur(shares.reduce((s, x) => s + x.shareAmount, 0));
  const customerTotalHkd = round2(shares.reduce((s, x) => s + x.shareHkd, 0));
  const selfHkd = toHkd(selfAmount);
  const allocatedTotal = roundCur(customerTotal + selfAmount);
  const remaining = roundCur(totalAmount - allocatedTotal);

  return {
    shares,
    selfAmount,
    selfHkd,
    customerTotal,
    customerTotalHkd,
    allocatedTotal,
    remaining,
  };
}

export interface MasterOrderItem {
  id: string;
  customerId: string;
  customerName: string;
  rawDescription: string;
  cleanDescription: string;
  orderNumber: string | null;
  seq: number;
  costJpy: number;
  exchangeRate: number;
  costHkd: number;
  status: Item['status'];
  purchaseDate: string;
  cleared: boolean;
}

export interface MasterOrderCustomerSummary {
  customerId: string;
  customerName: string;
  itemCount: number;
  totalJpy: number;
  totalHkd: number;
}

export interface MasterOrderShippingItem {
  id: string;
  customerId: string;
  customerName: string;
  description: string;
  costJpy: number;
  exchangeRate: number;
  costHkd: number;
  purchaseDate: string;
  cleared: boolean;
  shippingBatchId: string | null;
}

export interface MasterOrder {
  batchId: string;
  batchTs: number;
  title: string | null;
  purchaseDate: string;
  createdAtMs: number;
  itemCount: number;
  totalJpy: number;
  totalHkd: number;
  shippingTotalHkd: number;
  exchangeRates: number[];
  allCleared: boolean;
  customers: MasterOrderCustomerSummary[];
  items: MasterOrderItem[];
  shippingItems: MasterOrderShippingItem[];
}

export function groupMasterOrders(items: Item[], customers: Customer[]): MasterOrder[] {
  const customerMap = new Map(customers.map((c) => [c.id, c.name]));

  const orderMap = new Map<
    string,
    {
      batchId: string;
      batchTs: number;
      title: string | null;
      items: MasterOrderItem[];
      shippingItems: MasterOrderShippingItem[];
    }
  >();

  for (const item of items) {
    const parsed = parseItemDescription(item.description);
    if (parsed.type === 'split-order' && parsed.batchId && parsed.batchTs !== undefined) {
      let group = orderMap.get(parsed.batchId);
      if (!group) {
        group = {
          batchId: parsed.batchId,
          batchTs: parsed.batchTs,
          title: parsed.batchTitle || null,
          items: [],
          shippingItems: [],
        };
        orderMap.set(parsed.batchId, group);
      } else if (!group.title && parsed.batchTitle) {
        group.title = parsed.batchTitle;
      }

      group.items.push({
        id: item.id,
        customerId: item.customerId,
        customerName: customerMap.get(item.customerId) || '未知客戶',
        rawDescription: item.description,
        cleanDescription: parsed.cleanDescription,
        orderNumber: parsed.orderNumber ?? null,
        seq: parsed.batchSeq ?? 0,
        costJpy: Number(item.costJpy) || 0,
        exchangeRate: Number(item.exchangeRate) || 0,
        costHkd: Number(item.costHkd) || 0,
        status: item.status || 'Ordered',
        purchaseDate: item.purchaseDate || '',
        cleared: Boolean(item.cleared),
      });
    }
  }

  // Second pass: attach linked shipping items to their master orders
  for (const item of items) {
    const parsed = parseItemDescription(item.description);
    if (parsed.type === 'shipping' && parsed.linkedOrderBatchId) {
      const group = orderMap.get(parsed.linkedOrderBatchId);
      if (group) {
        group.shippingItems.push({
          id: item.id,
          customerId: item.customerId,
          customerName: customerMap.get(item.customerId) || '未知客戶',
          description: parsed.cleanDescription,
          costJpy: Number(item.costJpy) || 0,
          exchangeRate: Number(item.exchangeRate) || 0,
          costHkd: Number(item.costHkd) || 0,
          purchaseDate: item.purchaseDate || '',
          cleared: Boolean(item.cleared),
          shippingBatchId: parsed.shippingBatchId ?? null,
        });
      }
    }
  }

  const orders: MasterOrder[] = [];

  for (const group of orderMap.values()) {
    group.items.sort((a, b) => a.seq - b.seq);

    const totalJpy = round2(group.items.reduce((sum, i) => sum + i.costJpy, 0));
    const totalHkd = round2(group.items.reduce((sum, i) => sum + i.costHkd, 0));
    const shippingTotalHkd = round2(
      group.shippingItems.reduce((sum, s) => sum + s.costHkd, 0)
    );

    const rateSet = new Set<number>();
    for (const i of group.items) {
      if (i.costJpy > 0 && i.exchangeRate > 0) {
        rateSet.add(i.exchangeRate);
      }
    }
    const exchangeRates = Array.from(rateSet).sort((a, b) => a - b);

    const custSummaryMap = new Map<string, MasterOrderCustomerSummary>();
    for (const i of group.items) {
      const existing = custSummaryMap.get(i.customerId);
      if (existing) {
        existing.itemCount += 1;
        existing.totalJpy = round2(existing.totalJpy + i.costJpy);
        existing.totalHkd = round2(existing.totalHkd + i.costHkd);
      } else {
        custSummaryMap.set(i.customerId, {
          customerId: i.customerId,
          customerName: i.customerName,
          itemCount: 1,
          totalJpy: round2(i.costJpy),
          totalHkd: round2(i.costHkd),
        });
      }
    }

    const customersSummary = Array.from(custSummaryMap.values()).sort(
      (a, b) => b.totalHkd - a.totalHkd
    );

    const firstDate =
      group.items.find((i) => i.purchaseDate)?.purchaseDate ||
      new Date(group.batchTs).toISOString().split('T')[0];

    const allCleared =
      group.items.length > 0 && group.items.every((i) => i.cleared);

    orders.push({
      batchId: group.batchId,
      batchTs: group.batchTs,
      title: group.title,
      purchaseDate: firstDate,
      createdAtMs: group.batchTs,
      itemCount: group.items.length,
      totalJpy,
      totalHkd,
      shippingTotalHkd,
      exchangeRates,
      allCleared,
      customers: customersSummary,
      items: group.items,
      shippingItems: group.shippingItems,
    });
  }

  return orders.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export interface ShippingBatchItem {
  id: string;
  customerId: string;
  customerName: string;
  description: string;
  costJpy: number;
  exchangeRate: number;
  costHkd: number;
  purchaseDate: string;
  cleared: boolean;
}

export interface ShippingBatch {
  shippingBatchId: string;
  batchTs: number;
  title: string;
  linkedOrderBatchId: string | null;
  purchaseDate: string;
  totalJpy: number;
  totalHkd: number;
  participantCount: number;
  allCleared: boolean;
  items: ShippingBatchItem[];
}

export function groupShippingBatches(items: Item[], customers: Customer[]): ShippingBatch[] {
  const customerMap = new Map(customers.map((c) => [c.id, c.name]));
  const batchMap = new Map<
    string,
    {
      shippingBatchId: string;
      batchTs: number;
      title: string;
      linkedOrderBatchId: string | null;
      items: ShippingBatchItem[];
    }
  >();

  for (const item of items) {
    const parsed = parseItemDescription(item.description);
    if (parsed.type === 'shipping' && parsed.shippingBatchId && parsed.batchTs !== undefined) {
      let group = batchMap.get(parsed.shippingBatchId);
      if (!group) {
        // Strip trailing (splitDetail) for clean batch title if present
        const titleOnly = parsed.cleanDescription.replace(/\s*\([^)]*\)$/, '').trim();
        group = {
          shippingBatchId: parsed.shippingBatchId,
          batchTs: parsed.batchTs,
          title: titleOnly || parsed.cleanDescription || '運費分攤',
          linkedOrderBatchId: parsed.linkedOrderBatchId ?? null,
          items: [],
        };
        batchMap.set(parsed.shippingBatchId, group);
      }

      group.items.push({
        id: item.id,
        customerId: item.customerId,
        customerName: customerMap.get(item.customerId) || '未知客戶',
        description: parsed.cleanDescription,
        costJpy: Number(item.costJpy) || 0,
        exchangeRate: Number(item.exchangeRate) || 0,
        costHkd: Number(item.costHkd) || 0,
        purchaseDate: item.purchaseDate || '',
        cleared: Boolean(item.cleared),
      });
    }
  }

  const batches: ShippingBatch[] = [];
  for (const group of batchMap.values()) {
    const totalJpy = round2(group.items.reduce((sum, i) => sum + i.costJpy, 0));
    const totalHkd = round2(group.items.reduce((sum, i) => sum + i.costHkd, 0));
    const purchaseDate =
      group.items.find((i) => i.purchaseDate)?.purchaseDate ||
      new Date(group.batchTs).toISOString().split('T')[0];
    const allCleared = group.items.length > 0 && group.items.every((i) => i.cleared);

    batches.push({
      shippingBatchId: group.shippingBatchId,
      batchTs: group.batchTs,
      title: group.title,
      linkedOrderBatchId: group.linkedOrderBatchId,
      purchaseDate,
      totalJpy,
      totalHkd,
      participantCount: group.items.length,
      allCleared,
      items: group.items,
    });
  }

  return batches.sort((a, b) => b.batchTs - a.batchTs);
}
