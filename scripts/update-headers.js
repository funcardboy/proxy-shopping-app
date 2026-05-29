const { google } = require('googleapis');
require('dotenv').config({ path: '.env.local' });

async function updateHeaders() {
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );

  oauth2Client.setCredentials({
    refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
  });

  const sheets = google.sheets({ version: 'v4', auth: oauth2Client });
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;

  const headersMap = [
    { title: 'Customers', headers: ['ID', '客戶名稱', '聯絡資料', '創建時間'] },
    { title: 'Items', headers: ['ID', '客戶ID', '貨品描述', '圖片URL', '日元成本', '匯率', '港幣成本', '狀態', '日期', '已結清'] },
    { title: 'Payments', headers: ['ID', '客戶ID', '港幣金額', '日期', '方式', '備註', '已結清', '行為模式(in/out)'] }
  ];

  try {
    for (const sheet of headersMap) {
      console.log(`Updating headers for: ${sheet.title}`);
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${sheet.title}!A1`,
        valueInputOption: 'RAW',
        requestBody: {
          values: [sheet.headers]
        }
      });
    }
    console.log('✅ Headers updated successfully!');
  } catch (error) {
    console.error('❌ Error updating headers:', error.message);
  }
}

updateHeaders();
