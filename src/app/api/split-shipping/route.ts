import { NextResponse } from 'next/server';
import { addItemsBatch, getCustomers, getItems, type AddItemInput } from '@/lib/google-sheets/api';
import { formatShippingDescription } from '@/lib/item-tags';
import { groupShippingBatches } from '@/lib/ledger';

export async function GET() {
  try {
    const [items, customers] = await Promise.all([
      getItems({ includeCleared: true }),
      getCustomers(),
    ]);

    const batches = groupShippingBatches(items, customers);
    return NextResponse.json(batches);
  } catch (error) {
    console.error('Failed to fetch shipping batches:', error);
    return NextResponse.json({ error: '無法載入運費分攤紀錄' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const currency: 'HKD' | 'JPY' = body?.currency === 'JPY' ? 'JPY' : 'HKD';
    const totalAmount = Number(body?.totalAmount);
    const exchangeRate = currency === 'JPY' ? Number(body?.exchangeRate) : 1;
    const splitMode = typeof body?.splitMode === 'string' ? body.splitMode : 'equal';
    const includeSelf = Boolean(body?.includeSelf);
    const purchaseDate =
      typeof body?.purchaseDate === 'string' && body.purchaseDate.trim()
        ? body.purchaseDate.trim()
        : new Date().toISOString().split('T')[0];
    const linkedBatchId =
      typeof body?.linkedBatchId === 'string' && body.linkedBatchId.trim()
        ? body.linkedBatchId.trim()
        : null;
    const participants = Array.isArray(body?.participants) ? body.participants : [];

    if (!title) {
      return NextResponse.json({ error: '請輸入運費說明' }, { status: 400 });
    }
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return NextResponse.json({ error: '總運費必須大於 0' }, { status: 400 });
    }
    if (currency === 'JPY' && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) {
      return NextResponse.json({ error: '請輸入有效日圓匯率' }, { status: 400 });
    }
    if (linkedBatchId && !/^SPL-\d+$/.test(linkedBatchId)) {
      return NextResponse.json({ error: '關聯大單編號無效' }, { status: 400 });
    }
    if (participants.length === 0) {
      return NextResponse.json({ error: '請至少選擇一位分攤客戶' }, { status: 400 });
    }

    for (const p of participants) {
      if (!p?.customerId || !String(p.customerId).trim()) {
        return NextResponse.json({ error: '每位分攤成員必須選擇客戶' }, { status: 400 });
      }
      const share = Number(p?.shareAmount);
      if (!Number.isFinite(share) || share <= 0) {
        return NextResponse.json({ error: '每位客戶的分攤金額必須大於 0' }, { status: 400 });
      }
    }

    const modeLabelMap: Record<string, string> = {
      equal: '平均分',
      weight: '按份數',
      custom: '自訂',
    };
    const totalPeopleCount = participants.length + (includeSelf ? 1 : 0);
    const defaultDetail = `${modeLabelMap[splitMode] || '分攤'} ${totalPeopleCount}人${includeSelf ? '・含自己' : ''}`;

    const ts = Date.now();
    const shippingBatchId = `SHP-${ts}`;

    const itemsToCreate: AddItemInput[] = participants.map(
      (p: { customerId: string; shareAmount: number; detail?: string }) => {
      const shareAmount = Number(p.shareAmount);
      const splitDetail =
        typeof p.detail === 'string' && p.detail.trim() ? p.detail.trim() : defaultDetail;
      const description = formatShippingDescription({
        shippingTs: ts,
        title,
        splitDetail,
        linkedBatchId,
      });

      if (currency === 'JPY') {
        return {
          customerId: String(p.customerId).trim(),
          description,
          imageUrl: '',
          currency: 'JPY',
          costJpy: shareAmount,
          exchangeRate,
          status: 'Ordered',
          purchaseDate,
        };
      }

      return {
        customerId: String(p.customerId).trim(),
        description,
        imageUrl: '',
        currency: 'HKD',
        costHkd: shareAmount,
        status: 'Ordered',
        purchaseDate,
      };
    });

    const createdItems = await addItemsBatch(itemsToCreate);

    return NextResponse.json({
      success: true,
      shippingBatchId,
      createdItems,
    });
  } catch (error) {
    console.error('Split shipping error:', error);
    return NextResponse.json({ error: '運費分攤儲存失敗' }, { status: 500 });
  }
}
