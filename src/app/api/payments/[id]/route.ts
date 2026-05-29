import { NextResponse } from 'next/server';
import { updatePaymentDirection } from '@/lib/google-sheets/api';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    // Next.js 16: dynamic route params may be a Promise
    const { id } = await context.params;

    const body = await request.json().catch(() => ({}));
    const direction = body?.direction;

    if (direction !== "in" && direction !== "out") {
      return NextResponse.json(
        { error: "Invalid direction. Expected 'in' or 'out'." },
        { status: 400 }
      );
    }

    await updatePaymentDirection(id, direction);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error(error);
    return NextResponse.json(
      { error: error?.message || "Failed to update payment direction" },
      { status: 500 }
    );
  }
}
