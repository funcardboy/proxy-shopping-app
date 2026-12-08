import { NextResponse } from 'next/server';
import { getCustomers, getItems } from '@/lib/google-sheets/api';
import { groupMasterOrders } from '@/lib/ledger';

export async function GET(request: Request) {
  try {
    const includeCleared =
      new URL(request.url).searchParams.get('includeCleared') !== 'false';

    const [items, customers] = await Promise.all([
      getItems({ includeCleared }),
      getCustomers(),
    ]);

    const orders = groupMasterOrders(items, customers);
    return NextResponse.json(orders);
  } catch (error) {
    console.error('Failed to fetch master orders:', error);
    return NextResponse.json({ error: '無法載入大單資料' }, { status: 500 });
  }
}
