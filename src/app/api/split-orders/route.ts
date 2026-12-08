import { NextResponse } from 'next/server';
import { getCustomers, addItemsBatch, type AddItemInput } from '@/lib/google-sheets/api';
import { parseOrderText } from '@/lib/order-parser';
import { formatSplitOrderDescription, sanitizeTagText } from '@/lib/item-tags';

/**
 * Split order endpoint
 * Request body:
 * {
 *   text: string,              // pasted raw text
 *   title?: string,            // optional master order title
 *   exchangeRate: number,
 *   status?: 'Ordered' | 'Received' | 'Delivered',
 *   purchaseDate?: string,
 *   assignments: {
 *     [itemIndex: number]:
 *       | { customerId: string }                         // single customer gets all qty
 *       | { splits: Array<{ customerId: string; quantity: number }> } // qty split
 *   }
 * }
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { text, title, assignments, exchangeRate, status, purchaseDate } = body;

    const parsedRate = Number(exchangeRate);
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      return NextResponse.json({ error: '請輸入有效匯率（必須大於 0）' }, { status: 400 });
    }

    const parsedItems = parseOrderText(text);
    if (parsedItems.length === 0) {
      return NextResponse.json({ error: '無法解析訂單文字' }, { status: 400 });
    }

    if (!assignments || typeof assignments !== 'object') {
      return NextResponse.json({ error: '請分配所有客戶' }, { status: 400 });
    }

    const customers = await getCustomers();
    const customerMap = new Map(customers.map((c) => [c.id, c.name]));

    const cleanTitle = typeof title === 'string' ? sanitizeTagText(title) : '';
    const ts = Date.now();
    const batchId = `SPL-${ts}`;
    const effectiveDate = purchaseDate || new Date().toISOString().split('T')[0];
    const effectiveStatus = status || 'Ordered';

    const itemsToCreate: AddItemInput[] = [];
    const createdOrders: Array<{
      splNumber: string;
      orderNumber: string;
      customerId: string;
      customerName: string;
      description: string;
      quantity: number;
      unitPrice: number;
      subtotalJpy: number;
    }> = [];
    let splCounter = 1;

    for (let idx = 0; idx < parsedItems.length; idx++) {
      const item = parsedItems[idx];
      const assignment = assignments[idx];

      if (!assignment) {
        return NextResponse.json(
          { error: `訂單 ${item.orderNumber} 尚未分配客戶` },
          { status: 400 }
        );
      }

      const splits: Array<{ customerId: string; quantity: number }> =
        'splits' in assignment
          ? assignment.splits
          : [{ customerId: assignment.customerId, quantity: item.quantity }];

      if (!Array.isArray(splits) || splits.length === 0) {
        return NextResponse.json(
          { error: `訂單 ${item.orderNumber} 尚未分配客戶` },
          { status: 400 }
        );
      }

      for (const s of splits) {
        if (!s.customerId || !String(s.customerId).trim()) {
          return NextResponse.json(
            { error: `訂單 ${item.orderNumber} 有分單未選擇客戶` },
            { status: 400 }
          );
        }
        if (!Number.isFinite(Number(s.quantity)) || Number(s.quantity) <= 0) {
          return NextResponse.json(
            { error: `訂單 ${item.orderNumber} 分單數量必須大於 0` },
            { status: 400 }
          );
        }
      }

      const totalSplitQty = splits.reduce((sum, s) => sum + Number(s.quantity), 0);
      if (totalSplitQty !== item.quantity) {
        return NextResponse.json(
          {
            error: `訂單 ${item.orderNumber} 分單數量 (${totalSplitQty}) 不等於原始數量 (${item.quantity})`,
          },
          { status: 400 }
        );
      }

      for (const split of splits) {
        const seq = splCounter++;
        const splNumber = `SPL-${ts}-${seq}`;
        const description = formatSplitOrderDescription({
          batchTs: ts,
          seq,
          title: cleanTitle || null,
          description: item.description,
          orderNumber: item.orderNumber,
        });
        const costJpy = item.unitPrice * Number(split.quantity);

        itemsToCreate.push({
          customerId: split.customerId,
          description,
          imageUrl: '',
          currency: 'JPY',
          costJpy,
          exchangeRate: parsedRate,
          status: effectiveStatus,
          purchaseDate: effectiveDate,
        });

        createdOrders.push({
          splNumber,
          orderNumber: item.orderNumber,
          customerId: split.customerId,
          customerName: customerMap.get(split.customerId) || split.customerId,
          description: item.description,
          quantity: Number(split.quantity),
          unitPrice: item.unitPrice,
          subtotalJpy: costJpy,
        });
      }
    }

    await addItemsBatch(itemsToCreate);

    return NextResponse.json({
      success: true,
      batchId,
      title: cleanTitle || null,
      orders: createdOrders,
    });
  } catch (error) {
    console.error('Split order error:', error);
    return NextResponse.json({ error: '分單失敗' }, { status: 500 });
  }
}

