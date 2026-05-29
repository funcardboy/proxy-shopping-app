import { NextResponse } from "next/server";
import { updateItemFields } from "@/lib/google-sheets/api";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));

    const currency = body?.currency;

    if (currency === "HKD") {
      const costHkd = Number(body?.costHkd);
      if (!Number.isFinite(costHkd) || costHkd < 0) {
        return NextResponse.json(
          { error: "Invalid costHkd. Expected a non-negative number." },
          { status: 400 }
        );
      }

      await updateItemFields(id, { currency: "HKD", costHkd });
      return NextResponse.json({ success: true });
    }

    // default JPY
    const costJpy = Number(body?.costJpy);
    const exchangeRate = Number(body?.exchangeRate);

    if (!Number.isFinite(costJpy) || costJpy < 0) {
      return NextResponse.json(
        { error: "Invalid costJpy. Expected a non-negative number." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return NextResponse.json(
        { error: "Invalid exchangeRate. Expected a positive number." },
        { status: 400 }
      );
    }

    await updateItemFields(id, { currency: "JPY", costJpy, exchangeRate });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error(error);
    return NextResponse.json(
      { error: error?.message || "Failed to update item" },
      { status: 500 }
    );
  }
}
