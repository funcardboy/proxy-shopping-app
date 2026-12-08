import { NextResponse } from 'next/server';
import {
  addItem,
  getCustomers,
  getItems,
  updateMasterOrderBatch,
  type Item,
} from '@/lib/google-sheets/api';
import { formatSplitOrderDescription } from '@/lib/item-tags';
import { groupMasterOrders } from '@/lib/ledger';

const BATCH_ID_REGEX = /^SPL-\d+$/;
const VALID_STATUSES: ReadonlySet<Item['status']> = new Set(['Ordered', 'Received', 'Delivered']);

export async function GET(
  _request: Request,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await context.params;
    if (!BATCH_ID_REGEX.test(batchId)) {
      return NextResponse.json({ error: '無效的大單編號' }, { status: 400 });
    }

    const [items, customers] = await Promise.all([
      getItems({ includeCleared: true }),
      getCustomers(),
    ]);

    const order = groupMasterOrders(items, customers).find((o) => o.batchId === batchId);
    if (!order) {
      return NextResponse.json({ error: '搵唔到呢張大單' }, { status: 404 });
    }

    return NextResponse.json(order);
  } catch (error) {
    console.error('Failed to fetch master order:', error);
    return NextResponse.json({ error: '無法載入大單詳情' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await context.params;
    if (!BATCH_ID_REGEX.test(batchId)) {
      return NextResponse.json({ error: '無效的大單編號' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const patch: { exchangeRate?: number; title?: string; status?: Item['status'] } = {};

    if (body?.exchangeRate !== undefined) {
      const rate = Number(body.exchangeRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        return NextResponse.json({ error: '匯率必須為大於 0 的數字' }, { status: 400 });
      }
      patch.exchangeRate = rate;
    }

    if (body?.title !== undefined) {
      if (typeof body.title !== 'string') {
        return NextResponse.json({ error: '大單名稱格式不正確' }, { status: 400 });
      }
      patch.title = body.title;
    }

    if (body?.status !== undefined) {
      if (!VALID_STATUSES.has(body.status)) {
        return NextResponse.json({ error: '無效的狀態' }, { status: 400 });
      }
      patch.status = body.status;
    }

    if (
      patch.exchangeRate === undefined &&
      patch.title === undefined &&
      patch.status === undefined
    ) {
      return NextResponse.json({ error: '沒有需要更新的欄位' }, { status: 400 });
    }

    const result = await updateMasterOrderBatch(batchId, patch);
    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    console.error('Failed to update master order:', error);
    const message = error instanceof Error ? error.message : '更新大單失敗';
    if (message.startsWith('Master order not found')) {
      return NextResponse.json({ error: '搵唔到呢張大單' }, { status: 404 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ batchId: string }> }
) {
  try {
    const { batchId } = await context.params;
    if (!BATCH_ID_REGEX.test(batchId)) {
      return NextResponse.json({ error: '無效的大單編號' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const customerId = typeof body?.customerId === 'string' ? body.customerId.trim() : '';
    const description = typeof body?.description === 'string' ? body.description.trim() : '';
    const orderNumber =
      typeof body?.orderNumber === 'string' && body.orderNumber.trim()
        ? body.orderNumber.trim()
        : null;
    const currency: 'JPY' | 'HKD' = body?.currency === 'HKD' ? 'HKD' : 'JPY';
    const status: Item['status'] = VALID_STATUSES.has(body?.status) ? body.status : 'Ordered';

    if (!customerId) {
      return NextResponse.json({ error: '請選擇買家客戶' }, { status: 400 });
    }
    if (!description) {
      return NextResponse.json({ error: '請輸入貨品名稱' }, { status: 400 });
    }

    const [items, customers] = await Promise.all([
      getItems({ includeCleared: true }),
      getCustomers(),
    ]);
    const existingOrder = groupMasterOrders(items, customers).find((o) => o.batchId === batchId);
    if (!existingOrder) {
      return NextResponse.json({ error: '搵唔到呢張大單' }, { status: 404 });
    }

    const nextSeq = existingOrder.items.reduce((max, i) => Math.max(max, i.seq), 0) + 1;
    const formattedDesc = formatSplitOrderDescription({
      batchTs: existingOrder.batchTs,
      seq: nextSeq,
      title: existingOrder.title,
      description,
      orderNumber,
    });
    const purchaseDate =
      typeof body?.purchaseDate === 'string' && body.purchaseDate.trim()
        ? body.purchaseDate.trim()
        : existingOrder.purchaseDate || new Date().toISOString().split('T')[0];

    if (currency === 'HKD') {
      const costHkd = Number(body?.costHkd);
      if (!Number.isFinite(costHkd) || costHkd < 0) {
        return NextResponse.json({ error: '請輸入有效港幣金額' }, { status: 400 });
      }
      const created = await addItem({
        customerId,
        description: formattedDesc,
        imageUrl: '',
        currency: 'HKD',
        costHkd,
        status,
        purchaseDate,
      });
      return NextResponse.json({ success: true, item: created });
    }

    const costJpy = Number(body?.costJpy);
    const exchangeRate = Number(
      body?.exchangeRate ?? existingOrder.exchangeRates[0] ?? 0.052
    );
    if (!Number.isFinite(costJpy) || costJpy < 0) {
      return NextResponse.json({ error: '請輸入有效日圓金額' }, { status: 400 });
    }
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return NextResponse.json({ error: '請輸入有效匯率' }, { status: 400 });
    }

    const created = await addItem({
      customerId,
      description: formattedDesc,
      imageUrl: '',
      currency: 'JPY',
      costJpy,
      exchangeRate,
      status,
      purchaseDate,
    });

    return NextResponse.json({ success: true, item: created });
  } catch (error) {
    console.error('Failed to add item to master order:', error);
    return NextResponse.json({ error: '新增項目到大單失敗' }, { status: 500 });
  }
}
