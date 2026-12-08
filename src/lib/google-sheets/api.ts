import { getGoogleSheetsClient, getSheetId } from './client';
import { parseItemDescription, rewriteSplitOrderPrefix, round2 } from '../item-tags';

export interface Customer {
  id: string;
  name: string;
  contactInfo: string;
  createdAt: string;
}

export interface Item {
  id: string;
  customerId: string;
  description: string;
  imageUrl: string;
  costJpy: number;
  exchangeRate: number;
  costHkd: number;
  status: 'Ordered' | 'Received' | 'Delivered';
  purchaseDate: string;
  cleared?: boolean;
}

export interface Payment {
  id: string;
  customerId: string;
  amountHkd: number;
  paymentDate: string;
  method: string;
  note: string;
  direction?: 'in' | 'out';
  cleared?: boolean;
}

export async function getCustomers(): Promise<Customer[]> {
  const sheets = await getGoogleSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: 'Customers!A2:D',
  });

  const rows = response.data.values || [];
  return rows.map((row) => ({
    id: row[0],
    name: row[1],
    contactInfo: row[2] ?? '',
    createdAt: row[3] ?? '',
  }));
}

export async function getItems(options?: { includeCleared?: boolean }): Promise<Item[]> {
  const sheets = await getGoogleSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: 'Items!A2:J',
  });

  const includeCleared = Boolean(options?.includeCleared);
  const rows = response.data.values || [];
  return rows
    .map((row) => ({
      id: String(row[0] ?? ''),
      customerId: String(row[1] ?? ''),
      description: String(row[2] ?? ''),
      imageUrl: String(row[3] ?? ''),
      costJpy: Number(row[4]) || 0,
      exchangeRate: Number(row[5]) || 0,
      costHkd: Number(row[6]) || 0,
      status: (row[7] as Item['status']) || 'Ordered',
      purchaseDate: String(row[8] ?? ''),
      cleared: row[9] === 'TRUE',
    }))
    .filter((item) => item.id && (includeCleared || !item.cleared));
}

export async function getPayments(options?: { includeCleared?: boolean }): Promise<Payment[]> {
  const sheets = await getGoogleSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: 'Payments!A2:H',
  });

  const includeCleared = Boolean(options?.includeCleared);
  const rows = response.data.values || [];
  return rows
    .map((row) => ({
      id: String(row[0] ?? ''),
      customerId: String(row[1] ?? ''),
      amountHkd: Number(row[2]) || 0,
      paymentDate: String(row[3] ?? ''),
      method: String(row[4] ?? ''),
      note: String(row[5] ?? ''),
      cleared: row[6] === 'TRUE',
      direction: (row[7] === 'out' ? 'out' : 'in') as 'in' | 'out',
    }))
    .filter((payment) => payment.id && (includeCleared || !payment.cleared));
}

export async function addCustomer(
  customer: Omit<Customer, 'id' | 'createdAt'> & { contact?: string }
) {
  const sheets = await getGoogleSheetsClient();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const contactInfo = customer.contactInfo ?? customer.contact ?? '';

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: 'Customers!A:D',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[id, customer.name, contactInfo, createdAt]],
    },
  });
}

type AddItemCommon = {
  customerId: string;
  description: string;
  imageUrl?: string;
  status: Item['status'];
  purchaseDate: string;
  currency?: 'JPY' | 'HKD';
};

export type AddItemInput =
  | (AddItemCommon & { currency?: 'JPY'; costJpy: number; exchangeRate: number })
  | (AddItemCommon & { currency: 'HKD'; costHkd: number });

function normalizeAddItemRow(item: AddItemInput) {
  const id = crypto.randomUUID();
  const currency: 'JPY' | 'HKD' = item?.currency === 'HKD' ? 'HKD' : 'JPY';

  let costJpy = 0;
  let exchangeRate = 1;
  let costHkd = 0;

  if (currency === 'HKD') {
    costHkd = round2(Number('costHkd' in item ? item.costHkd : 0));
  } else {
    costJpy = Number('costJpy' in item ? item.costJpy : 0);
    exchangeRate = Number('exchangeRate' in item ? item.exchangeRate : 0);
    costHkd = round2(costJpy * exchangeRate);
  }

  return {
    id,
    customerId: String(item.customerId ?? ''),
    description: String(item.description ?? ''),
    costJpy,
    exchangeRate,
    costHkd,
    row: [
      id,
      String(item.customerId ?? ''),
      String(item.description ?? ''),
      String(item.imageUrl ?? ''),
      costJpy,
      exchangeRate,
      costHkd,
      item.status || 'Ordered',
      item.purchaseDate || new Date().toISOString().split('T')[0],
    ],
  };
}

export async function addItem(item: AddItemInput) {
  const sheets = await getGoogleSheetsClient();
  const normalized = normalizeAddItemRow(item);

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: 'Items!A:I',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [normalized.row],
    },
  });

  return {
    id: normalized.id,
    costJpy: normalized.costJpy,
    exchangeRate: normalized.exchangeRate,
    costHkd: normalized.costHkd,
  };
}

export async function addItemsBatch(items: AddItemInput[]) {
  if (items.length === 0) return [];
  const sheets = await getGoogleSheetsClient();
  const normalized = items.map(normalizeAddItemRow);

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: 'Items!A:I',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: normalized.map((n) => n.row),
    },
  });

  return normalized.map((n) => ({
    id: n.id,
    customerId: n.customerId,
    description: n.description,
    costJpy: n.costJpy,
    exchangeRate: n.exchangeRate,
    costHkd: n.costHkd,
  }));
}

export async function addPayment(payment: Omit<Payment, 'id'>) {
  const sheets = await getGoogleSheetsClient();
  const id = crypto.randomUUID();

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: 'Payments!A:H',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[
        id,
        payment.customerId,
        round2(Number(payment.amountHkd) || 0),
        payment.paymentDate,
        payment.method || '',
        payment.note || '',
        'FALSE',
        payment.direction || 'in',
      ]],
    },
  });
}

async function findItemRowData(itemId: string) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Items!A2:J',
  });

  const rows = resp.data.values || [];
  const matches = rows
    .map((row, idx) => ({ row, idx }))
    .filter(({ row }) => String(row?.[0] ?? '').trim() === String(itemId).trim());

  if (matches.length === 0) {
    throw new Error(`Item not found: ${itemId}`);
  }
  if (matches.length > 1) {
    throw new Error(`Duplicate item ID: ${itemId}`);
  }

  return {
    sheets,
    spreadsheetId,
    rowNum: matches[0].idx + 2,
    row: matches[0].row,
  };
}

export interface UpdateItemPatch {
  customerId?: string;
  description?: string;
  status?: Item['status'];
  purchaseDate?: string;
  currency?: 'JPY' | 'HKD';
  costJpy?: number;
  exchangeRate?: number;
  costHkd?: number;
}

export async function updateItemFields(itemId: string, patch: UpdateItemPatch) {
  const { sheets, spreadsheetId, rowNum, row } = await findItemRowData(itemId);

  const customerId = patch.customerId !== undefined ? patch.customerId : String(row[1] ?? '');
  const description = patch.description !== undefined ? patch.description : String(row[2] ?? '');
  const imageUrl = String(row[3] ?? '');
  const existingJpy = Number(row[4]) || 0;
  const existingRate = Number(row[5]) || 1;
  const existingHkd = Number(row[6]) || 0;
  const status = patch.status !== undefined ? patch.status : ((row[7] as Item['status']) || 'Ordered');
  const purchaseDate = patch.purchaseDate !== undefined ? patch.purchaseDate : String(row[8] ?? '');

  let costJpy = existingJpy;
  let exchangeRate = existingRate;
  let costHkd = existingHkd;

  if (patch.currency === 'HKD') {
    const nextHkd = Number(patch.costHkd);
    if (!Number.isFinite(nextHkd) || nextHkd < 0) {
      throw new Error('Invalid costHkd');
    }
    costJpy = 0;
    exchangeRate = 1;
    costHkd = round2(nextHkd);
  } else if (
    patch.currency === 'JPY' ||
    patch.costJpy !== undefined ||
    patch.exchangeRate !== undefined
  ) {
    const nextJpy = patch.costJpy !== undefined ? Number(patch.costJpy) : existingJpy;
    const nextRate = patch.exchangeRate !== undefined ? Number(patch.exchangeRate) : existingRate;
    if (!Number.isFinite(nextJpy) || nextJpy < 0) {
      throw new Error('Invalid costJpy');
    }
    if (!Number.isFinite(nextRate) || nextRate <= 0) {
      throw new Error('Invalid exchangeRate');
    }
    costJpy = nextJpy;
    exchangeRate = nextRate;
    costHkd = round2(costJpy * exchangeRate);
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Items!B${rowNum}:I${rowNum}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[customerId, description, imageUrl, costJpy, exchangeRate, costHkd, status, purchaseDate]],
    },
  });
}

export async function updateMasterOrderBatch(
  batchId: string,
  patch: { exchangeRate?: number; title?: string; status?: Item['status'] }
) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Items!A2:J',
  });

  const rows = resp.data.values || [];
  const matched = rows
    .map((row, idx) => ({ row, rowNum: idx + 2 }))
    .filter(({ row }) => parseItemDescription(String(row?.[2] ?? '')).batchId === batchId);

  if (matched.length === 0) {
    throw new Error(`Master order not found: ${batchId}`);
  }

  if (patch.exchangeRate !== undefined) {
    if (!Number.isFinite(patch.exchangeRate) || patch.exchangeRate <= 0) {
      throw new Error('Invalid exchangeRate');
    }
  }

  const data: Array<{ range: string; values: (string | number)[][] }> = [];

  for (const { row, rowNum } of matched) {
    if (patch.title !== undefined) {
      const updatedDesc = rewriteSplitOrderPrefix(String(row?.[2] ?? ''), {
        newTitle: patch.title,
      });
      data.push({
        range: `Items!C${rowNum}`,
        values: [[updatedDesc]],
      });
    }

    if (patch.exchangeRate !== undefined) {
      const costJpy = Number(row?.[4]) || 0;
      if (costJpy > 0) {
        const nextHkd = round2(costJpy * patch.exchangeRate);
        data.push({
          range: `Items!F${rowNum}:G${rowNum}`,
          values: [[patch.exchangeRate, nextHkd]],
        });
      }
    }

    if (patch.status !== undefined) {
      data.push({
        range: `Items!H${rowNum}`,
        values: [[patch.status]],
      });
    }
  }

  if (data.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data,
      },
    });
  }

  return { updatedRows: matched.length };
}


async function findPaymentRowNum(paymentId: string) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Payments!A2:H",
  });

  const rows = resp.data.values || [];
  const idx = rows.findIndex((row) => String(row?.[0] ?? "").trim() === String(paymentId).trim());
  if (idx === -1) {
    throw new Error(`Payment not found: ${paymentId}`);
  }

  return { sheets, spreadsheetId, rowNum: idx + 2 };
}

export async function updatePaymentDirection(paymentId: string, direction: "in" | "out") {
  const { sheets, spreadsheetId, rowNum } = await findPaymentRowNum(paymentId);
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Payments!H${rowNum}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[direction]] },
  });
}

export async function updatePaymentFields(
  paymentId: string,
  patch: { direction?: "in" | "out"; amountHkd?: number }
) {
  const { sheets, spreadsheetId, rowNum } = await findPaymentRowNum(paymentId);

  if (patch.amountHkd !== undefined) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Payments!C${rowNum}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [[patch.amountHkd]] },
    });
  }

  if (patch.direction) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Payments!H${rowNum}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [[patch.direction]] },
    });
  }
}

export async function clearCustomerHistory(customerId: string) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  // 1. Get raw values for Items
  const itemsResp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Items!A2:J',
  });
  const items = itemsResp.data.values || [];

  // Update Items
  for (let i = 0; i < items.length; i++) {
    if (items[i][1] === customerId) {
      const rowNum = i + 2;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `Items!J${rowNum}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [['TRUE']] },
      });
    }
  }

  // 2. Get raw values for Payments
  const paymentsResp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Payments!A2:G',
  });
  const payments = paymentsResp.data.values || [];

  // Update Payments
  for (let i = 0; i < payments.length; i++) {
    if (payments[i][1] === customerId) {
      const rowNum = i + 2;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `Payments!G${rowNum}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [['TRUE']] },
      });
    }
  }

  console.log(`Clearing history for customer ${customerId}`);
}
