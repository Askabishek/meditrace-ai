import Groq, { toFile } from 'groq-sdk';
import { config } from '../../config/env.js';

let clientInstance: Groq | null = null;

export function isGroqConfigured(): boolean {
  return Boolean(config.groqApiKey);
}

function getClient(): Groq {
  if (!config.groqApiKey) {
    throw new Error('GROQ_API_KEY is not configured on the server.');
  }
  if (!clientInstance) {
    clientInstance = new Groq({ apiKey: config.groqApiKey });
  }
  return clientInstance;
}

export async function generateGroqText(params: {
  systemInstruction: string;
  prompt: string;
  temperature?: number;
}): Promise<string> {
  const ai = getClient();
  const response = await ai.chat.completions.create({
    model: config.groqReasoningModel,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.prompt },
    ],
    temperature: params.temperature ?? 0.3,
  });
  return (response.choices[0]?.message?.content || '').trim();
}

export async function generateGroqJson<T>(params: {
  systemInstruction: string;
  prompt: string;
  temperature?: number;
}): Promise<T> {
  const ai = getClient();
  const response = await ai.chat.completions.create({
    model: config.groqReasoningModel,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.prompt },
    ],
    temperature: params.temperature ?? 0.1,
    response_format: { type: 'json_object' },
  });

  const text = (response.choices[0]?.message?.content || '').trim();
  const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned) as T;
}

export async function analyzeDocumentWithGroq(params: {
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

  const userContent: Groq.Chat.Completions.ChatCompletionContentPart[] = [];

  if (params.extractedPdfText && params.extractedPdfText.trim().length > 80) {
    userContent.push({
      type: 'text',
      text: `File name: ${params.fileName}\nExtracted PDF text:\n${params.extractedPdfText.slice(0, 24000)}`,
    });
  } else {
    userContent.push({
      type: 'image_url',
      image_url: {
        url: `data:${params.mimeType};base64,${params.buffer.toString('base64')}`,
      },
    });
    userContent.push({
      type: 'text',
      text: `Transcribe all readable text and summarize this medical document (${params.fileName}).`,
    });
  }

  const response = await ai.chat.completions.create({
    model: config.groqVisionModel,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userContent },
    ],
    temperature: 0.1,
    response_format: { type: 'json_object' },
  });

  const raw = (response.choices[0]?.message?.content || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();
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

export async function transcribeVoice(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<string> {
  const ai = getClient();
  const file = await toFile(params.buffer, params.fileName, {
    type: params.mimeType,
  });
  const response = await ai.audio.transcriptions.create({
    file,
    model: config.groqTranscriptionModel,
    response_format: 'json',
  });
  return (response.text || '').trim();
}
