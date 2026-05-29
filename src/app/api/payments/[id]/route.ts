import { NextResponse } from 'next/server';
import { updatePaymentDirection } from '@/lib/google-sheets/api';

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const body = await request.json().catch(() => ({}));
    const direction = body?.direction;

    if (direction !== 'in' && direction !== 'out') {
      return NextResponse.json(
        { error: "Invalid direction. Expected 'in' or 'out'." },
        { status: 400 }
      );
    }

    await updatePaymentDirection(params.id, direction);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to update payment direction' },
      { status: 500 }
    );
  }
}
