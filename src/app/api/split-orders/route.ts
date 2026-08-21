import { NextResponse } from 'next/server';
import { getCustomers, addItem } from '@/lib/google-sheets/api';
import { parseOrderText } from '@/lib/order-parser';

/**
 * Split order endpoint
 * Request body:
 * {
 *   text: string,              // pasted raw text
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
    const { text, assignments, exchangeRate, status, purchaseDate } = body;

    const parsedItems = parseOrderText(text);
    if (parsedItems.length === 0) {
      return NextResponse.json({ error: '無法解析訂單文字' }, { status: 400 });
    }

    const customers = await getCustomers();
    const customerMap = new Map(customers.map(c => [c.id, c.name]));

    const createdOrders: any[] = [];
    let splCounter = 1;
    const ts = Date.now();

    for (let idx = 0; idx < parsedItems.length; idx++) {
      const item = parsedItems[idx];
      const assignment = assignments[idx];

      if (!assignment) continue;

      // Normalize to splits array
      const splits: Array<{ customerId: string; quantity: number }> =
        'splits' in assignment
          ? assignment.splits
          : [{ customerId: assignment.customerId, quantity: item.quantity }];

      // Validate qty
      const totalSplitQty = splits.reduce((sum, s) => sum + s.quantity, 0);
      if (totalSplitQty !== item.quantity) {
        return NextResponse.json({
          error: `訂單 ${item.orderNumber} 分單數量 (${totalSplitQty}) 不等於原始數量 (${item.quantity})`,
        }, { status: 400 });
      }

      for (const split of splits) {
        const splNumber = `SPL-${ts}-${splCounter++}`;
        const description = `[${splNumber}] ${item.description} (${item.orderNumber})`;
        const costJpy = item.unitPrice * split.quantity;

        await addItem({
          customerId: split.customerId,
          description,
          imageUrl: '',
          currency: 'JPY',
          costJpy,
          exchangeRate: Number(exchangeRate),
          status: status || 'Ordered',
          purchaseDate: purchaseDate || new Date().toISOString().split('T')[0],
        });

        createdOrders.push({
          splNumber,
          orderNumber: item.orderNumber,
          customerId: split.customerId,
          customerName: customerMap.get(split.customerId) || split.customerId,
          description: item.description,
          quantity: split.quantity,
          unitPrice: item.unitPrice,
          subtotalJpy: costJpy,
        });
      }
    }

    return NextResponse.json({ success: true, orders: createdOrders });
  } catch (error) {
    console.error('Split order error:', error);
    return NextResponse.json({ error: '分單失敗' }, { status: 500 });
  }
}
