import { NextResponse } from 'next/server';
import { SheetsPatchError, updatePaymentAmountHkdById } from '@/lib/google-sheets/api';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id } = params;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const amountHkd = Number(body?.amountHkd);

    if (!Number.isFinite(amountHkd)) {
      return NextResponse.json({ error: 'Invalid amountHkd' }, { status: 400 });
    }

    if (amountHkd < 0) {
      return NextResponse.json({ error: 'amountHkd must be >= 0' }, { status: 400 });
    }

    const rounded = Math.round(amountHkd * 100) / 100;
    await updatePaymentAmountHkdById(id, rounded);

    return NextResponse.json({ success: true });
  } catch (err: any) {
    if (err instanceof SheetsPatchError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    return NextResponse.json({ error: 'Failed to update payment' }, { status: 500 });
  }
}
