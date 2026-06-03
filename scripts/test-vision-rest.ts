import * as dotenv from 'dotenv';
import * as fs from 'fs';

dotenv.config({ path: '.env.local' });

async function testVisionREST() {
  const imagePath = '/Users/samwong33/.openclaw/media/inbound/file_5---19c1b5b2-cef6-4a33-99f3-b396a830c649.jpg';
  const apiKey = process.env.GOOGLE_API_KEY;

  if (!apiKey) {
    console.error('Error: GOOGLE_API_KEY is not set');
    return;
  }

  console.log('--- Vision REST Test ---');

  try {
    const base64Data = fs.readFileSync(imagePath).toString('base64');

    const visionRes = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          {
            image: { content: base64Data },
            features: [{ type: 'TEXT_DETECTION' }]
          }
        ]
      })
    });

    const data = await visionRes.json();
    const result = data.responses[0];
    const fullText = result.fullTextAnnotation?.text || '';
    const lines = fullText.split('\n').map((l: string) => l.trim()).filter((l: string) => l.length > 0);
    const detectedItems: { name: string; price: number }[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const priceMatch = line.match(/(\d{1,3}(?:,\d{3})+|\d{3,})\s*(?=円|税込|$)/);
      if (priceMatch) {
        const price = parseFloat(priceMatch[1].replace(/,/g, ''));
        if (price === 283) continue; 

        let name = "";
        for (let j = i - 1; j >= Math.max(0, i - 6); j--) {
          const prevLine = lines[j];
          const isProductName = /[一-龠ぁ-ゔァ-ヴー]/.test(prevLine) || (prevLine.length > 4 && !/^\d+$/.test(prevLine));
          const isBlacklisted = /商品名|價格|備考|品番|數量|削除|合計|小計|送料|消費税|税込|手数料|金額/.test(prevLine);

          if (isProductName && !isBlacklisted) {
            name = prevLine;
            if (j > 0 && /[一-龠ぁ-ゔァ-ヴー]/.test(lines[j-1]) && !/商品名|價格|備考|品番|數量|削除/.test(lines[j-1])) {
              name = lines[j-1] + " " + name;
            }
            break;
          }
        }
        if (name) detectedItems.push({ name, price });
      }
    }

    const uniqueItems = detectedItems.filter((item, index, self) =>
      index === self.findIndex((t) => (
        t.name === item.name && t.price === item.price
      ))
    );

    console.table(uniqueItems);
    console.log(`Found ${uniqueItems.length} unique items.`);
  } catch (err) {
    console.error(err);
  }
}

testVisionREST();
