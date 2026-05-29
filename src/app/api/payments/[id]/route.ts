import { NextResponse } from 'next/server';
import { updatePaymentDirection, updatePaymentFields } from '@/lib/google-sheets/api';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    // Next.js 16: dynamic route params may be a Promise
    const { id } = await context.params;

    const body = await request.json().catch(() => ({}));
    const direction = body?.direction;
    const amountHkdRaw = body?.amountHkd;

    const patch: { direction?: "in" | "out"; amountHkd?: number } = {};

    if (direction !== undefined) {
      if (direction !== "in" && direction !== "out") {
        return NextResponse.json(
          { error: "Invalid direction. Expected 'in' or 'out'." },
          { status: 400 }
        );
      }
      patch.direction = direction;
    }

    if (amountHkdRaw !== undefined) {
      const amountHkd = Number(amountHkdRaw);
      if (!Number.isFinite(amountHkd) || amountHkd < 0) {
        return NextResponse.json(
          { error: "Invalid amountHkd. Expected a non-negative number." },
          { status: 400 }
        );
      }
      patch.amountHkd = amountHkd;
    }

    if (!patch.direction && patch.amountHkd === undefined) {
      return NextResponse.json(
        { error: "Nothing to update." },
        { status: 400 }
      );
    }

    // Back-compat: direction-only path
    if (patch.direction && patch.amountHkd === undefined) {
      await updatePaymentDirection(id, patch.direction);
      return NextResponse.json({ success: true });
    }

    await updatePaymentFields(id, patch);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error(error);
    return NextResponse.json(
      { error: error?.message || "Failed to update payment direction" },
      { status: 500 }
    );
  }
}
