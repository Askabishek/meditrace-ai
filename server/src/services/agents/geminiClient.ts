import { GoogleGenAI } from '@google/genai';
import { config } from '../../config/env.js';

let clientInstance: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  return Boolean(config.geminiApiKey);
}

function getClient(): GoogleGenAI {
  if (!config.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!clientInstance) {
    clientInstance = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }
  return clientInstance;
}

export async function generateGeminiText(params: {
  systemInstruction: string;
  prompt: string;
  temperature?: number;
}): Promise<string> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: config.geminiModel,
    contents: params.prompt,
    config: {
      systemInstruction: params.systemInstruction,
      temperature: params.temperature ?? 0.3,
    },
  });
  return (response.text || '').trim();
}

export async function generateGeminiJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  temperature?: number;
}): Promise<T> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: config.geminiModel,
    contents: params.prompt,
    config: {
      systemInstruction: params.systemInstruction,
      temperature: params.temperature ?? 0.1,
      responseMimeType: 'application/json',
    },
  });

  const text = (response.text || '').trim();
  const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned) as T;
}

export async function analyzeDocumentWithGemini(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  extractedPdfText?: string;
}): Promise<{
  rawText: string;
  summary: string;
  keyFindings: string[];
  suggestedCategory:
    | 'lab_report'
    | 'imaging'
    | 'prescription'
    | 'discharge_summary'
    | 'vaccination'
    | 'clinical_note'
    | 'other';
}> {
  const ai = getClient();
  const systemInstruction = `You are MediTrace AI's medical document extraction specialist.
Extract readable text accurately from the provided medical document without inventing values.
Return valid JSON matching:
{
  "rawText": "verbatim or faithful transcription of readable text in the document",
  "summary": "clear 2-4 sentence plain-language summary of what this document contains (non-diagnostic)",
  "keyFindings": ["up to 6 concise bullet points highlighting key dates, tests, measurements, or medications explicitly present"],
  "suggestedCategory": "lab_report | imaging | prescription | discharge_summary | vaccination | clinical_note | other"
}
Never fabricate values or claim a clinical diagnosis.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  if (params.extractedPdfText && params.extractedPdfText.trim().length > 80) {
    parts.push({
      text: `File name: ${params.fileName}\nExtracted PDF text:\n${params.extractedPdfText.slice(0, 24000)}`,
    });
  } else {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.buffer.toString('base64'),
      },
    });
    parts.push({
      text: `Transcribe all readable text and summarize this medical document (${params.fileName}).`,
    });
  }

  const response = await ai.models.generateContent({
    model: config.geminiModel,
    contents: parts,
    config: {
      systemInstruction,
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  });

  const raw = (response.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(raw) as {
    rawText?: string;
    summary?: string;
    keyFindings?: string[];
    suggestedCategory?:
      | 'lab_report'
      | 'imaging'
      | 'prescription'
      | 'discharge_summary'
      | 'vaccination'
      | 'clinical_note'
      | 'other';
  };

  return {
    rawText: parsed.rawText?.trim() || params.extractedPdfText || '',
    summary: parsed.summary?.trim() || 'Document analyzed successfully.',
    keyFindings: Array.isArray(parsed.keyFindings) ? parsed.keyFindings.slice(0, 8) : [],
    suggestedCategory: parsed.suggestedCategory || 'other',
  };
}
