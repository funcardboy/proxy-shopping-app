import { getGoogleSheetsClient, getSheetId } from './client';

export class SheetsPatchError extends Error {
  status: 400 | 404 | 409 | 500;

  constructor(status: 400 | 404 | 409 | 500, message: string) {
    super(message);
    this.name = 'SheetsPatchError';
    this.status = status;
  }
}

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

export async function addItem(item: Omit<Item, 'id' | 'costHkd'>) {
  const sheets = await getGoogleSheetsClient();
  const id = crypto.randomUUID();
  const costHkd = item.costJpy * item.exchangeRate;
  
  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: 'Items!A:I',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[
        id, 
        item.customerId, 
        item.description, 
        item.imageUrl, 
        item.costJpy, 
        item.exchangeRate, 
        costHkd, 
        item.status, 
        item.purchaseDate
      ]],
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

async function findUniqueRowNumById({
  sheetName,
  spreadsheetId,
  id,
}: {
  sheetName: 'Items' | 'Payments';
  spreadsheetId: string;
  id: string;
}): Promise<number> {
  const sheets = await getGoogleSheetsClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!A2:A`,
  });

  const rows = response.data.values || [];
  const matches: number[] = [];

  for (let i = 0; i < rows.length; i++) {
    if (rows[i]?.[0] === id) {
      matches.push(i);
    }
  }

  if (matches.length === 0) {
    throw new SheetsPatchError(404, `${sheetName} row not found for id: ${id}`);
  }

  if (matches.length > 1) {
    throw new SheetsPatchError(409, `${sheetName} has multiple rows for id: ${id}`);
  }

  return matches[0] + 2;
}

export async function updateItemCostHkdById(id: string, costHkd: number) {
  const spreadsheetId = getSheetId();
  if (!spreadsheetId) {
    throw new SheetsPatchError(500, 'Missing GOOGLE_SHEET_ID');
  }

  const rowNum = await findUniqueRowNumById({ sheetName: 'Items', spreadsheetId, id });
  const sheets = await getGoogleSheetsClient();

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Items!G${rowNum}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[costHkd]],
    },
  });
}

export async function updatePaymentAmountHkdById(id: string, amountHkd: number) {
  const spreadsheetId = getSheetId();
  if (!spreadsheetId) {
    throw new SheetsPatchError(500, 'Missing GOOGLE_SHEET_ID');
  }

  const rowNum = await findUniqueRowNumById({ sheetName: 'Payments', spreadsheetId, id });
  const sheets = await getGoogleSheetsClient();

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `Payments!C${rowNum}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[amountHkd]],
    },
  });
}
