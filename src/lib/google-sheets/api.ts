import { getGoogleSheetsClient, getSheetId } from './client';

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
}

export interface Payment {
  id: string;
  customerId: string;
  amountHkd: number;
  paymentDate: string;
  method: string;
  note: string;
  direction?: 'in' | 'out';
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
    contactInfo: row[2],
    createdAt: row[3],
  }));
}

export async function getItems(): Promise<Item[]> {
  const sheets = await getGoogleSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: 'Items!A2:J',
  });

  const rows = response.data.values || [];
  return rows
    .filter(row => row[9] !== 'TRUE') // Column J for 'cleared'
    .map((row) => ({
      id: row[0],
      customerId: row[1],
      description: row[2],
      imageUrl: row[3],
      costJpy: Number(row[4]),
      exchangeRate: Number(row[5]),
      costHkd: Number(row[6]),
      status: row[7] as any,
      purchaseDate: row[8],
    }));
}

export async function getPayments(): Promise<Payment[]> {
  const sheets = await getGoogleSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: 'Payments!A2:H',
  });

  const rows = response.data.values || [];
  return rows
    .filter(row => row[6] !== 'TRUE') // Column G for 'cleared'
    .map((row) => ({
      id: row[0],
      customerId: row[1],
      amountHkd: Number(row[2]),
      paymentDate: row[3],
      method: row[4],
      note: row[5],
      direction: row[7] as any || 'in',
    }));
}

export async function addCustomer(customer: Omit<Customer, 'id' | 'createdAt'>) {
  const sheets = await getGoogleSheetsClient();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  
  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: 'Customers!A:D',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[id, customer.name, customer.contactInfo, createdAt]],
    },
  });
}

type AddItemCommon = {
  customerId: string;
  description: string;
  imageUrl: string;
  status: Item["status"];
  purchaseDate: string;
  currency?: "JPY" | "HKD";
};

export type AddItemInput =
  | (AddItemCommon & { currency?: "JPY"; costJpy: number; exchangeRate: number })
  | (AddItemCommon & { currency: "HKD"; costHkd: number });

export async function addItem(item: AddItemInput | any) {
  const sheets = await getGoogleSheetsClient();
  const id = crypto.randomUUID();

  const currency: "JPY" | "HKD" = item?.currency === "HKD" ? "HKD" : "JPY";

  let costJpy = 0;
  let exchangeRate = 1;
  let costHkd = 0;

  if (currency === "HKD") {
    // Store HKD-only entry as: costJpy=0, exchangeRate=1, costHkd=<input>
    costHkd = Number(item?.costHkd ?? 0);
  } else {
    costJpy = Number(item?.costJpy ?? 0);
    exchangeRate = Number(item?.exchangeRate ?? 0);
    costHkd = costJpy * exchangeRate;
  }

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: "Items!A:I",
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [
        [
          id,
          item.customerId,
          item.description,
          item.imageUrl,
          costJpy,
          exchangeRate,
          costHkd,
          item.status,
          item.purchaseDate,
        ],
      ],
    },
  });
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
        payment.amountHkd,
        payment.paymentDate,
        payment.method,
        payment.note,
        'FALSE',
        payment.direction || 'in'
      ]],
    },
  });
}

async function findItemRowNum(itemId: string) {
  const sheets = await getGoogleSheetsClient();
  const spreadsheetId = getSheetId();

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "Items!A2:J",
  });

  const rows = resp.data.values || [];
  const idx = rows.findIndex((row) => String(row?.[0] ?? "").trim() === String(itemId).trim());
  if (idx === -1) {
    throw new Error(`Item not found: ${itemId}`);
  }

  return { sheets, spreadsheetId, rowNum: idx + 2 };
}

export async function updateItemFields(
  itemId: string,
  patch:
    | { currency: "JPY"; costJpy: number; exchangeRate: number }
    | { currency: "HKD"; costHkd: number }
) {
  const { sheets, spreadsheetId, rowNum } = await findItemRowNum(itemId);

  if (patch.currency === "HKD") {
    const costHkd = Number(patch.costHkd);
    if (!Number.isFinite(costHkd) || costHkd < 0) {
      throw new Error("Invalid costHkd");
    }

    // Store HKD-only entry as: costJpy=0, exchangeRate=1, costHkd=<input>
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `Items!E${rowNum}:G${rowNum}`,
      valueInputOption: "USER_ENTERED",
      requestBody: { values: [[0, 1, costHkd]] },
    });

    return;
  }

  const costJpy = Number(patch.costJpy);
  const exchangeRate = Number(patch.exchangeRate);
  if (!Number.isFinite(costJpy) || costJpy < 0) {
    throw new Error("Invalid costJpy");
  }
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    throw new Error("Invalid exchangeRate");
  }

  const costHkd = costJpy * exchangeRate;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Items!E${rowNum}:G${rowNum}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [[costJpy, exchangeRate, costHkd]] },
  });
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
