const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  console.error('ERROR: GEMINI_API_KEY is missing in .env file');
  console.error('Get free key from: https://aistudio.google.com/app/apikey');
  process.exit(1);
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// CONFIRMED: gemini-3.5-flash is real and available (20 requests/day free tier)
const model = genAI.getGenerativeModel({ 
  model: 'gemini-3.5-flash',
  generationConfig: {
    temperature: 0.4,
    responseMimeType: 'application/json'
  }
});

app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '50mb' }));

const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

const SYSTEM_PROMPT = `آپ ایک ماہر زرعی مشیر ہیں جو پاکستانی کسانوں کی مدد کرتے ہیں۔
جواب ہمیشہ اردو میں دیں، سادہ اور آسان زبان میں۔

IMPORTANT: You must respond ONLY in valid JSON format with this exact structure:
{
  "crop_condition": "فصل کی حالت کا جائزہ",
  "water_needs": "پانی کی ضرورت اور شیڈول",
  "disease_pests": "بیماری یا کیڑے مکوڑے",
  "fertilizer": "کھاد کی ضرورت",
  "treatment": "علاج اور مشورہ"
}

Each field should contain 2-4 sentences in simple Urdu that a low-literacy farmer can understand.
Do not include markdown, HTML, or any text outside the JSON object.`;

app.get('/', (req, res) => {
  res.json({ 
    success: true, 
    message: 'Kisan Madadgar API is running',
    timestamp: new Date().toISOString()
  });
});

app.post('/analyze', upload.single('image'), async (req, res) => {
  try {
    const { text, category } = req.body;

    if (!text && !req.file) {
      return res.status(400).json({ 
        success: false, 
        error: 'براہ کرم تصویر لگائیں یا مسئلہ بیان کریں' 
      });
    }

    let userText = text || '';
    if (category) {
      const categories = {
        'water': 'پانی کی ضرورت',
        'pest': 'کیڑے مکوڑے',
        'disease': 'پتوں کی بیماری',
        'fertilizer': 'کھاد کی کمی',
        'sun': 'دھوپ کا اثر',
        'growth': 'نشوونما مسئلہ'
      };
      userText = `[category: ${categories[category] || category}] ${userText}`;
    }

    const parts = [{ text: SYSTEM_PROMPT + '\n\nUser query: ' + userText }];

    if (req.file) {
      const imageData = req.file.buffer.toString('base64');
      parts.push({
        inlineData: {
          data: imageData,
          mimeType: req.file.mimetype
        }
      });
    }

    const result = await model.generateContent({
      contents: [{ role: 'user', parts }]
    });

    const response = await result.response;
    const rawText = response.text();

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      const jsonMatch = rawText.match(/```json\n?([\s\S]*?)\n?```/) || 
                        rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
      } else {
        parsed = { crop_condition: rawText };
      }
    }

    const required = ['crop_condition', 'water_needs', 'disease_pests', 'fertilizer', 'treatment'];
    for (const key of required) {
      if (!parsed[key]) parsed[key] = 'اس بارے میں معلومات دستیاب نہیں۔';
    }

    res.json({
      success: true,
      data: parsed,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Gemini Error:', error.message);
    res.status(500).json({
      success: false,
      error: 'معذرت، اس وقت جواب نہیں دے سکتے۔ براہ کرم دوبارہ کوشش کریں۔',
      detail: error.message
    });
  }
});

app.listen(PORT, () => {
  console.log(`Kisan Madadgar server running on http://localhost:${PORT}`);
  console.log(`Using gemini-3.5-flash (20 requests/day free tier)`);
});
