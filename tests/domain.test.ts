import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatShippingDescription,
  formatSplitOrderDescription,
  parseItemDescription,
  rewriteSplitOrderPrefix,
  round2,
  sanitizeTagText,
} from '../src/lib/item-tags';
import {
  calculateCustomerBalance,
  calculateShippingSplits,
  formatBalanceText,
  formatHkd,
  groupMasterOrders,
  groupShippingBatches,
} from '../src/lib/ledger';
import { parseOrderText } from '../src/lib/order-parser';
import type { Customer, Item, Payment } from '../src/lib/google-sheets/api';

describe('item-tags', () => {
  it('sanitizes brackets and pipes from tag text', () => {
    assert.equal(sanitizeTagText(' [駿河屋|12月團]  '), '駿河屋 12月團');
  });

  it('parses legacy split-order description without title', () => {
    const parsed = parseItemDescription('[SPL-1710000000000-1] 高森藍子 (246939)');
    assert.equal(parsed.type, 'split-order');
    assert.equal(parsed.batchId, 'SPL-1710000000000');
    assert.equal(parsed.batchTs, 1710000000000);
    assert.equal(parsed.batchSeq, 1);
    assert.equal(parsed.batchTitle, null);
    assert.equal(parsed.orderNumber, '246939');
    assert.equal(parsed.cleanDescription, '高森藍子');
  });

  it('parses titled split-order description and rewrites prefix cleanly', () => {
    const formatted = formatSplitOrderDescription({
      batchTs: 1710000000000,
      seq: 2,
      title: '駿河屋 [12月]|A',
      description: '限定立牌',
      orderNumber: '246940',
    });
    assert.equal(formatted, '[SPL-1710000000000-2|駿河屋 12月 A] 限定立牌 (246940)');

    const parsed = parseItemDescription(formatted);
    assert.equal(parsed.type, 'split-order');
    assert.equal(parsed.batchTitle, '駿河屋 12月 A');
    assert.equal(parsed.cleanDescription, '限定立牌');
    assert.equal(parsed.orderNumber, '246940');

    const renamed = rewriteSplitOrderPrefix(formatted, { newTitle: '1月団' });
    assert.equal(renamed, '[SPL-1710000000000-2|1月団] 限定立牌 (246940)');

    const descChanged = rewriteSplitOrderPrefix(renamed, { newCleanDescription: '限定立牌 特典版' });
    assert.equal(descChanged, '[SPL-1710000000000-2|1月団] 限定立牌 特典版 (246940)');

    const titleCleared = rewriteSplitOrderPrefix(descChanged, { newTitle: '' });
    assert.equal(titleCleared, '[SPL-1710000000000-2] 限定立牌 特典版 (246940)');
  });

  it('formats and parses standalone and linked shipping descriptions', () => {
    const standalone = formatShippingDescription({
      shippingTs: 1720000000000,
      title: '國際運費',
      splitDetail: '平均分 3人',
    });
    assert.equal(standalone, '[運費|SHP-1720000000000] 國際運費 (平均分 3人)');

    const parsedStandalone = parseItemDescription(standalone);
    assert.equal(parsedStandalone.type, 'shipping');
    assert.equal(parsedStandalone.shippingBatchId, 'SHP-1720000000000');
    assert.equal(parsedStandalone.linkedOrderBatchId, null);
    assert.equal(parsedStandalone.cleanDescription, '國際運費 (平均分 3人)');

    const linked = formatShippingDescription({
      shippingTs: 1720000001000,
      title: '日本國內運費',
      splitDetail: '按份數 2份',
      linkedBatchId: 'SPL-1710000000000',
    });
    const parsedLinked = parseItemDescription(linked);
    assert.equal(parsedLinked.type, 'shipping');
    assert.equal(parsedLinked.linkedOrderBatchId, 'SPL-1710000000000');
  });

  it('parses regular descriptions safely', () => {
    const parsed = parseItemDescription('普通代購貨品');
    assert.equal(parsed.type, 'regular');
    assert.equal(parsed.cleanDescription, '普通代購貨品');
  });
});

describe('ledger balance & formatting', () => {
  it('calculates active customer balance ignoring cleared rows', () => {
    const items: Item[] = [
      {
        id: 'i1',
        customerId: 'c1',
        description: 'A',
        imageUrl: '',
        costJpy: 1000,
        exchangeRate: 0.052,
        costHkd: 52,
        status: 'Ordered',
        purchaseDate: '2026-12-01',
        cleared: false,
      },
      {
        id: 'i2',
        customerId: 'c1',
        description: 'Old cleared',
        imageUrl: '',
        costJpy: 1000,
        exchangeRate: 0.052,
        costHkd: 52,
        status: 'Delivered',
        purchaseDate: '2026-10-01',
        cleared: true,
      },
    ];
    const payments: Payment[] = [
      {
        id: 'p1',
        customerId: 'c1',
        amountHkd: 20,
        paymentDate: '2026-12-02',
        method: '收款',
        note: 'FPS',
        direction: 'in',
        cleared: false,
      },
      {
        id: 'p2',
        customerId: 'c1',
        amountHkd: 10,
        paymentDate: '2026-12-03',
        method: '我找數',
        note: '退錢',
        direction: 'out',
        cleared: false,
      },
      {
        id: 'p3',
        customerId: 'c1',
        amountHkd: 999,
        paymentDate: '2026-10-02',
        method: '收款',
        note: 'Cleared',
        direction: 'in',
        cleared: true,
      },
    ];

    const summary = calculateCustomerBalance('c1', items, payments);
    assert.equal(summary.samBuyForCust, 52);
    assert.equal(summary.samPayToCust, 10);
    assert.equal(summary.totalOwedByCust, 62);
    assert.equal(summary.totalOwedBySam, 20);
    assert.equal(summary.balance, 42);
    assert.equal(formatBalanceText(summary.balance), '佢欠我 $42');
    assert.equal(formatBalanceText(-15.5), '我欠佢 $15.5');
    assert.equal(formatBalanceText(0), '已清數');
    assert.equal(formatHkd(round2(12.345)), '12.35');
  });
});

describe('calculateShippingSplits', () => {
  it('splits HKD equally without and with self', () => {
    const withoutSelf = calculateShippingSplits({
      currency: 'HKD',
      totalAmount: 100,
      exchangeRate: 1,
      mode: 'equal',
      includeSelf: false,
      participants: [{ customerId: 'c1' }, { customerId: 'c2' }, { customerId: 'c3' }],
    });
    assert.deepEqual(
      withoutSelf.shares.map((s) => s.shareAmount),
      [33.33, 33.33, 33.33]
    );
    assert.equal(withoutSelf.customerTotalHkd, 99.99);
    assert.equal(withoutSelf.remaining, 0.01);

    const withSelf = calculateShippingSplits({
      currency: 'HKD',
      totalAmount: 100,
      exchangeRate: 1,
      mode: 'equal',
      includeSelf: true,
      participants: [{ customerId: 'c1' }, { customerId: 'c2' }],
    });
    assert.deepEqual(
      withSelf.shares.map((s) => s.shareAmount),
      [33.33, 33.33]
    );
    assert.equal(withSelf.selfAmount, 33.34);
    assert.equal(withSelf.remaining, 0);
  });

  it('splits JPY proportionally by weight and rounds JPY to integers', () => {
    const res = calculateShippingSplits({
      currency: 'JPY',
      totalAmount: 1000,
      exchangeRate: 0.052,
      mode: 'weight',
      includeSelf: true,
      selfWeight: 1,
      participants: [
        { customerId: 'c1', weight: 2 },
        { customerId: 'c2', weight: 1 },
      ],
    });
    assert.equal(res.shares[0].shareAmount, 500);
    assert.equal(res.shares[0].shareHkd, 26);
    assert.equal(res.shares[1].shareAmount, 250);
    assert.equal(res.shares[1].shareHkd, 13);
    assert.equal(res.selfAmount, 250);
    assert.equal(res.remaining, 0);
  });

  it('calculates remaining difference in custom mode', () => {
    const res = calculateShippingSplits({
      currency: 'HKD',
      totalAmount: 120,
      exchangeRate: 1,
      mode: 'custom',
      includeSelf: true,
      selfCustomAmount: 20,
      participants: [
        { customerId: 'c1', customAmount: 50 },
        { customerId: 'c2', customAmount: 40 },
      ],
    });
    assert.equal(res.customerTotal, 90);
    assert.equal(res.selfAmount, 20);
    assert.equal(res.allocatedTotal, 110);
    assert.equal(res.remaining, 10);
  });
});

describe('groupMasterOrders & groupShippingBatches', () => {
  const customers: Customer[] = [
    { id: 'c1', name: '陳大文', contactInfo: '', createdAt: '' },
    { id: 'c2', name: '小明', contactInfo: '', createdAt: '' },
  ];

  const items: Item[] = [
    {
      id: '1',
      customerId: 'c1',
      description: '[SPL-1700000000000-2] Item B (102)',
      imageUrl: '',
      costJpy: 2000,
      exchangeRate: 0.05,
      costHkd: 100,
      status: 'Ordered',
      purchaseDate: '2026-11-01',
      cleared: true,
    },
    {
      id: '2',
      customerId: 'c2',
      description: '[SPL-1700000000000-1] Item A (101)',
      imageUrl: '',
      costJpy: 1000,
      exchangeRate: 0.052,
      costHkd: 52,
      status: 'Ordered',
      purchaseDate: '2026-11-01',
      cleared: true,
    },
    {
      id: '3',
      customerId: 'c1',
      description: '[SPL-1720000000000-1|駿河屋 12月團] Item C (201)',
      imageUrl: '',
      costJpy: 3000,
      exchangeRate: 0.052,
      costHkd: 156,
      status: 'Ordered',
      purchaseDate: '2026-12-01',
      cleared: false,
    },
    {
      id: '4',
      customerId: 'c1',
      description: '[運費|SHP-1720000500000|SPL-1720000000000] 國際運費 (平均分 2人)',
      imageUrl: '',
      costJpy: 0,
      exchangeRate: 1,
      costHkd: 45,
      status: 'Ordered',
      purchaseDate: '2026-12-02',
      cleared: false,
    },
  ];

  it('groups master orders newest-first with linked shipping and customer subtotals', () => {
    const orders = groupMasterOrders(items, customers);
    assert.equal(orders.length, 2);
    assert.equal(orders[0].batchId, 'SPL-1720000000000');
    assert.equal(orders[0].title, '駿河屋 12月團');
    assert.equal(orders[0].shippingItems.length, 1);
    assert.equal(orders[0].shippingTotalHkd, 45);
    assert.equal(orders[0].allCleared, false);

    assert.equal(orders[1].batchId, 'SPL-1700000000000');
    assert.equal(orders[1].title, null);
    assert.equal(orders[1].items[0].seq, 1);
    assert.equal(orders[1].items[1].seq, 2);
    assert.deepEqual(orders[1].exchangeRates, [0.05, 0.052]);
    assert.equal(orders[1].allCleared, true);
    assert.equal(orders[1].customers[0].customerName, '陳大文');
  });

  it('groups shipping batches newest-first', () => {
    const batches = groupShippingBatches(items, customers);
    assert.equal(batches.length, 1);
    assert.equal(batches[0].shippingBatchId, 'SHP-1720000500000');
    assert.equal(batches[0].title, '國際運費');
    assert.equal(batches[0].linkedOrderBatchId, 'SPL-1720000000000');
    assert.equal(batches[0].totalHkd, 45);
  });
});

describe('parseOrderText regression', () => {
  it('parses multi-item pasted order text', () => {
    const raw = `246939
アイドルマスター シンデレラガールズ 高森藍子：1×1,300円=1,300円

246947
アクリルスタンド：2×1,500円=3,000円`;
    const parsed = parseOrderText(raw);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].orderNumber, '246939');
    assert.equal(parsed[0].quantity, 1);
    assert.equal(parsed[0].unitPrice, 1300);
    assert.equal(parsed[1].quantity, 2);
    assert.equal(parsed[1].subtotal, 3000);
  });
});
