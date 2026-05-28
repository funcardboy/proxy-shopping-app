import { NextResponse } from 'next/server';
import { SheetsPatchError, updateItemCostHkdById } from '@/lib/google-sheets/api';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const costHkd = Number(body?.costHkd);

    if (!Number.isFinite(costHkd)) {
      return NextResponse.json({ error: 'Invalid costHkd' }, { status: 400 });
    }

    if (costHkd < 0) {
      return NextResponse.json({ error: 'costHkd must be >= 0' }, { status: 400 });
    }

    const rounded = Math.round(costHkd * 100) / 100;
    await updateItemCostHkdById(id, rounded);

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (err instanceof SheetsPatchError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    return NextResponse.json({ error: 'Failed to update item' }, { status: 500 });
  }
}
