import { NextResponse } from 'next/server';
import { updateItemFields, type Item, type UpdateItemPatch } from '@/lib/google-sheets/api';

const VALID_STATUSES: ReadonlySet<Item['status']> = new Set(['Ordered', 'Received', 'Delivered']);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));

    const patch: UpdateItemPatch = {};

    if (body?.customerId !== undefined) {
      if (typeof body.customerId !== 'string' || !body.customerId.trim()) {
        return NextResponse.json({ error: 'Invalid customerId.' }, { status: 400 });
      }
      patch.customerId = body.customerId.trim();
    }

    if (body?.description !== undefined) {
      if (typeof body.description !== 'string' || !body.description.trim()) {
        return NextResponse.json({ error: 'Invalid description.' }, { status: 400 });
      }
      patch.description = body.description.trim();
    }

    if (body?.status !== undefined) {
      if (!VALID_STATUSES.has(body.status)) {
        return NextResponse.json({ error: 'Invalid status.' }, { status: 400 });
      }
      patch.status = body.status;
    }

    if (body?.purchaseDate !== undefined) {
      if (typeof body.purchaseDate !== 'string' || !body.purchaseDate.trim()) {
        return NextResponse.json({ error: 'Invalid purchaseDate.' }, { status: 400 });
      }
      patch.purchaseDate = body.purchaseDate.trim();
    }

    const hasCurrencyOrPrice =
      body?.currency !== undefined ||
      body?.costHkd !== undefined ||
      body?.costJpy !== undefined ||
      body?.exchangeRate !== undefined;

    if (hasCurrencyOrPrice) {
      if (body?.currency === 'HKD') {
        const costHkd = Number(body?.costHkd);
        if (!Number.isFinite(costHkd) || costHkd < 0) {
          return NextResponse.json(
            { error: 'Invalid costHkd. Expected a non-negative number.' },
            { status: 400 }
          );
        }
        patch.currency = 'HKD';
        patch.costHkd = costHkd;
      } else {
        if (body?.currency !== undefined && body.currency !== 'JPY') {
          return NextResponse.json({ error: 'Invalid currency.' }, { status: 400 });
        }
        if (body?.costJpy !== undefined) {
          const costJpy = Number(body.costJpy);
          if (!Number.isFinite(costJpy) || costJpy < 0) {
            return NextResponse.json(
              { error: 'Invalid costJpy. Expected a non-negative number.' },
              { status: 400 }
            );
          }
          patch.costJpy = costJpy;
        }
        if (body?.exchangeRate !== undefined) {
          const exchangeRate = Number(body.exchangeRate);
          if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
            return NextResponse.json(
              { error: 'Invalid exchangeRate. Expected a positive number.' },
              { status: 400 }
            );
          }
          patch.exchangeRate = exchangeRate;
        }
        if (body?.currency === 'JPY') {
          patch.currency = 'JPY';
          if (patch.costJpy === undefined || patch.exchangeRate === undefined) {
            // If currency=JPY was explicitly passed without both fields, keep legacy strictness if either missing
            if (body?.costJpy === undefined && body?.exchangeRate === undefined) {
              return NextResponse.json(
                { error: 'Missing costJpy or exchangeRate for JPY update.' },
                { status: 400 }
              );
            }
          }
        }
      }
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
    }

    await updateItemFields(id, patch);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error(error);
    const message = error instanceof Error ? error.message : 'Failed to update item';
    if (message.startsWith('Item not found')) {
      return NextResponse.json({ error: message }, { status: 404 });
    }
    if (message.startsWith('Duplicate item ID')) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (message.startsWith('Invalid ')) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

