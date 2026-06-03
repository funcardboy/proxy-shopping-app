import * as dotenv from 'dotenv';
import * as fs from 'fs';

dotenv.config({ path: '.env.local' });

async function testGeminiOCR() {
  const imagePath = '/Users/samwong33/.openclaw/media/inbound/file_11---eca7cef5-dec2-43f0-a7c2-d5d22717ed43.jpg';
  
  // NOTE: In the local environment, you need to add GOOGLE_API_KEY to .env.local 
  // for this test script to work. It won't read from the Gateway config.
  const apiKey = process.env.GOOGLE_API_KEY;

  if (!apiKey) {
    console.error('Error: GOOGLE_API_KEY is not set in .env.local');
    console.log('Please add GOOGLE_API_KEY=your_key to ./proxy-shopping-app/.env.local to run this local test.');
    return;
  }

  console.log('--- Gemini OCR Local Test ---');
  console.log('Image:', imagePath);

  try {
    const base64Data = fs.readFileSync(imagePath).toString('base64');

    console.log('Calling Gemini 1.5 Flash API...');
    const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: "Extract all individual items and their prices from this receipt image. Focus on the main product list. Return ONLY a JSON array of objects with 'name' and 'price' (numeric, no currency symbols). Example: [{\"name\": \"Product A\", \"price\": 1200}]. Exclude totals, tax, or shipping lines." },
            { inline_data: { mime_type: "image/jpeg", data: base64Data } }
          ]
        }],
        generationConfig: {
          response_mime_type: "application/json"
        }
      })
    });

    if (!geminiRes.ok) {
      const errorData = await geminiRes.json();
      throw new Error(`Gemini API Error: ${JSON.stringify(errorData)}`);
    }

    const geminiData = await geminiRes.json();
    const textResponse = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
    const items = JSON.parse(textResponse);

    console.log('\n--- Gemini Extraction Result ---');
    console.table(items);
    console.log(`Total items found: ${items.length}`);

  } catch (error) {
    console.error('FAILED:', error);
  }
}

testGeminiOCR();
