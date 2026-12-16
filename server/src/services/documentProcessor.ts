import { createRequire } from 'node:module';
import type { DocumentCategory } from '../types/domain.js';
import {
  analyzeDocumentWithGemini,
  isGeminiConfigured,
} from './agents/geminiClient.js';

const require = createRequire(import.meta.url);
// Load pdf-parse internal module directly to avoid index.js test-file side effects in ESM
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
  dataBuffer: Buffer
) => Promise<{ text: string; numpages: number }>;

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export function validateUploadBuffer(
  buffer: Buffer,
  mimeType: string
): { valid: boolean; reason?: string } {
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      valid: false,
      reason: 'Unsupported file type. Allowed formats: PDF, PNG, JPEG, WEBP.',
    };
  }
  if (!buffer || buffer.length === 0) {
    return { valid: false, reason: 'Uploaded file is empty.' };
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { valid: false, reason: 'File exceeds the 15 MB size limit.' };
  }

  // Magic-byte verification to reject spoofed file extensions
  if (mimeType === 'application/pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      return { valid: false, reason: 'File header does not match a valid PDF document.' };
    }
  } else if (mimeType === 'image/png') {
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    if (!buffer.subarray(0, 4).equals(pngSig)) {
      return { valid: false, reason: 'File header does not match a valid PNG image.' };
    }
  } else if (mimeType === 'image/jpeg') {
    if (buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      return { valid: false, reason: 'File header does not match a valid JPEG image.' };
    }
  } else if (mimeType === 'image/webp') {
    const riff = buffer.subarray(0, 4).toString('ascii');
    const webp = buffer.subarray(8, 12).toString('ascii');
    if (riff !== 'RIFF' || webp !== 'WEBP') {
      return { valid: false, reason: 'File header does not match a valid WEBP image.' };
    }
  }

  return { valid: true };
}

function inferCategoryFromText(fileName: string, text: string): DocumentCategory {
  const combined = `${fileName} ${text}`.toLowerCase();
  if (/(cbc|lipid|cholesterol|hba1c|glucose|panel|lab|serum|creatinine|tsh|reference range)/.test(combined)) {
    return 'lab_report';
  }
  if (/(x-ray|xray|mri|ct scan|ultrasound|radiology|impression|imaging)/.test(combined)) {
    return 'imaging';
  }
  if (/(rx|prescription|dosage|tablet|capsule|refill|mg|take once|take twice)/.test(combined)) {
    return 'prescription';
  }
  if (/(discharge|hospital|admitted|follow-up instructions|inpatient)/.test(combined)) {
    return 'discharge_summary';
  }
  if (/(vaccine|vaccination|immunization|lot number|dose)/.test(combined)) {
    return 'vaccination';
  }
  if (/(assessment|plan|chief complaint|progress note|clinic visit)/.test(combined)) {
    return 'clinical_note';
  }
  return 'other';
}

function extractLocalFindings(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6 && l.length <= 160);

  const signalRegex =
    /(\d+(\.\d+)?\s*(mg\/dL|mmol\/L|g\/dL|U\/L|ng\/mL|mmHg|bpm|%|mg|mcg)|diagnosis|impression|medication|prescription|allerg|blood pressure|cholesterol|glucose|hba1c|date|patient)/i;

  const prioritized = lines.filter((l) => signalRegex.test(l));
  const unique = Array.from(new Set(prioritized));
  if (unique.length > 0) {
    return unique.slice(0, 6);
  }
  return lines.slice(0, 4);
}

export interface DocumentProcessingResult {
  rawText: string;
  summary: string;
  keyFindings: string[];
  suggestedCategory: DocumentCategory;
  extractionMethod: 'pdf-parse' | 'gemini-multimodal' | 'hybrid';
  pageCount: number;
}

export async function processMedicalDocument(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  requestedCategory?: DocumentCategory;
}): Promise<DocumentProcessingResult> {
  let pdfText = '';
  let pageCount = 1;

  if (params.mimeType === 'application/pdf') {
    try {
      const parsed = await pdfParse(params.buffer);
      pdfText = (parsed.text || '').trim();
      pageCount = parsed.numpages || 1;
    } catch (err) {
      console.warn('[DocumentProcessor] pdf-parse failed, falling back if Gemini enabled:', err);
    }
  }

  if (isGeminiConfigured()) {
    try {
      const aiResult = await analyzeDocumentWithGemini({
        buffer: params.buffer,
        mimeType: params.mimeType,
        fileName: params.fileName,
        extractedPdfText: pdfText,
      });
      const extractionMethod =
        params.mimeType === 'application/pdf' && pdfText.length > 80
          ? 'hybrid'
          : 'gemini-multimodal';
      return {
        rawText: aiResult.rawText || pdfText,
        summary: aiResult.summary,
        keyFindings: aiResult.keyFindings,
        suggestedCategory: params.requestedCategory || aiResult.suggestedCategory,
        extractionMethod,
        pageCount,
      };
    } catch (err) {
      console.error('[DocumentProcessor] Gemini analysis failed, using local fallback:', err);
    }
  }

  // Local Dev Mode / non-Gemini extraction
  if (params.mimeType === 'application/pdf') {
    const cleanText = pdfText.replace(/\s+\n/g, '\n').trim();
    const keyFindings = extractLocalFindings(cleanText);
    const inferred = params.requestedCategory || inferCategoryFromText(params.fileName, cleanText);
    const previewSnippet = cleanText
      ? cleanText.slice(0, 260).replace(/\n+/g, ' ') + (cleanText.length > 260 ? '...' : '')
      : 'No selectable text layer was detected in this PDF (it may be a scanned image PDF).';

    return {
      rawText:
        cleanText ||
        '[Scanned PDF] No embedded text layer detected. Configure GEMINI_API_KEY for multimodal OCR.',
      summary: cleanText
        ? `Extracted ${cleanText.length} characters across ${pageCount} page(s). Preview: ${previewSnippet}`
        : `Uploaded PDF (${pageCount} page(s)). Configure GEMINI_API_KEY for vision OCR and AI summarization.`,
      keyFindings,
      suggestedCategory: inferred,
      extractionMethod: 'pdf-parse',
      pageCount,
    };
  }

  // Image without Gemini key
  const inferred = params.requestedCategory || inferCategoryFromText(params.fileName, '');
  return {
    rawText: `[Medical Image: ${params.fileName} (${params.mimeType})] Configure GEMINI_API_KEY on the server to enable automatic Gemini Vision OCR and report summarization.`,
    summary: `Image "${params.fileName}" stored securely in private storage. Add GEMINI_API_KEY to enable automated vision transcription and clinical summary.`,
    keyFindings: [`Stored image file (${Math.round(params.buffer.length / 1024)} KB)`],
    suggestedCategory: inferred,
    extractionMethod: 'gemini-multimodal',
    pageCount: 1,
  };
}
