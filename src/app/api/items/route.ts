import { NextResponse } from 'next/server';
import { getItems, addItem } from '@/lib/google-sheets/api';

export async function GET(request: Request) {
  try {
    const includeCleared = new URL(request.url).searchParams.get('includeCleared') === 'true';
    const items = await getItems({ includeCleared });
    return NextResponse.json(items);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch items' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    await addItem(body);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to add item' }, { status: 500 });
  }
}
