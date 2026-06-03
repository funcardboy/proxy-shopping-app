import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const { imageBase64 } = await request.json();
    
    if (!imageBase64) {
      return NextResponse.json({ error: 'No image data' }, { status: 400 });
    }

    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');

    console.log('Using Gemini for visual extraction...');
    
    const apiKey = process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      throw new Error('GOOGLE_API_KEY is missing');
    }

    // Call Gemini 1.5 Flash for high-accuracy visual extraction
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
    const uniqueItems = JSON.parse(textResponse);

    return NextResponse.json({ items: uniqueItems, rawText: textResponse });
  } catch (error: any) {
    console.error('OCR API Error:', error);
    return NextResponse.json({ 
      error: error.message || 'Unknown OCR Error',
      code: error.code
    }, { status: 500 });
  }
}
