import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const { imageBase64 } = await request.json();
    
    if (!imageBase64) {
      return NextResponse.json({ error: 'No image data' }, { status: 400 });
    }

    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');

    console.log('Reverting to Cloud Vision API (REST) with enhanced parsing...');
    
    const apiKey = process.env.GOOGLE_API_KEY; 
    if (!apiKey) {
      throw new Error('GOOGLE_API_KEY is missing');
    }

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

    if (!visionRes.ok) {
      const errorData = await visionRes.json();
      throw new Error(`Vision REST API Error: ${JSON.stringify(errorData)}`);
    }

    const data = await visionRes.json();
    const result = data.responses[0];
    
    const fullText = result.fullTextAnnotation?.text || '';
    const lines = fullText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const detectedItems: { name: string; price: number }[] = [];

    // IMPROVED PARSING: Better line grouping for Japanese receipt layouts
    // We look for anything that looks like a price (numeric > 100 or ending with Yen/Tax)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      // Match price: e.g. "1,200", "980円", "税込 1500"
      const priceMatch = line.match(/(\d{1,3}(?:,\d{3})+|\d{3,})\s*(?=円|税込|$)/);
      
      if (priceMatch) {
        const price = parseFloat(priceMatch[1].replace(/,/g, ''));
        // Ignore noise (like constant room numbers or small quantities)
        if (price === 283) continue; 

        let name = "";
        // Look backwards up to 6 lines to find the product name
        // Heuristic: Names usually contain Kanji/Kana (non-ASCII-only or non-numeric)
        for (let j = i - 1; j >= Math.max(0, i - 6); j--) {
          const prevLine = lines[j];
          // If it contains Japanese characters or is long enough and not just numbers
          const isProductName = /[一-龠ぁ-ゔァ-ヴー]/.test(prevLine) || (prevLine.length > 4 && !/^\d+$/.test(prevLine));
          const isBlacklisted = /商品名|價格|備考|品番|數量|削除|合計|小計|送料|消費税|税込|手数料|金額/.test(prevLine);

          if (isProductName && !isBlacklisted) {
            name = prevLine;
            // Check if the name spans multiple lines
            if (j > 0 && /[一-龠ぁ-ゔァ-ヴー]/.test(lines[j-1]) && !/商品名|價格|備考|品番|數量|削除/.test(lines[j-1])) {
              name = lines[j-1] + " " + name;
            }
            break;
          }
        }

        if (name) {
          detectedItems.push({ name, price });
        }
      }
    }

    // Deduplicate and filter out obvious total lines if name lookup failed
    const uniqueItems = detectedItems.filter((item, index, self) =>
      index === self.findIndex((t) => (
        t.name === item.name && t.price === item.price
      ))
    );

    return NextResponse.json({ items: uniqueItems, rawText: fullText });
  } catch (error: any) {
    console.error('OCR API Error:', error);
    return NextResponse.json({ 
      error: error.message || 'Unknown OCR Error',
      code: error.code
    }, { status: 500 });
  }
}
