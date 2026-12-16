import { Router } from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getDatabaseRepository } from '../services/database.js';
import { getStorageRepository } from '../services/storage.js';
import {
  ALLOWED_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  processMedicalDocument,
  validateUploadBuffer,
} from '../services/documentProcessor.js';
import type { DocumentCategory, ExtractedText, MedicalDocument } from '../types/domain.js';

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      const err = new Error('Unsupported file type. Allowed: PDF, PNG, JPEG, WEBP.') as
        Error & { status?: number };
      err.status = 400;
      cb(err);
      return;
    }
    cb(null, true);
  },
});

const categorySchema = z.enum([
  'lab_report',
  'imaging',
  'prescription',
  'discharge_summary',
  'vaccination',
  'clinical_note',
  'other',
]);

const updateDocSchema = z.object({
  category: categorySchema.optional(),
  fileName: z.string().min(1).max(160).optional(),
  summary: z.string().max(4000).optional(),
});

documentsRouter.get('/', async (req, res) => {
  const db = getDatabaseRepository();
  const docs = await db.listDocuments(req.user!.uid);
  res.json({ documents: docs });
});

documentsRouter.post('/upload', upload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Please select a PDF or medical image file to upload.' });
    return;
  }

  const validation = validateUploadBuffer(file.buffer, file.mimetype);
  if (!validation.valid) {
    res.status(400).json({ error: validation.reason });
    return;
  }

  let requestedCategory: DocumentCategory | undefined;
  if (req.body?.category && req.body.category !== 'auto') {
    const parsedCat = categorySchema.safeParse(req.body.category);
    if (!parsedCat.success) {
      res.status(400).json({ error: 'Invalid document category.' });
      return;
    }
    requestedCategory = parsedCat.data;
  }

  const userId = req.user!.uid;
  const docId = crypto.randomUUID();
  const now = new Date().toISOString();
  const storage = getStorageRepository();
  const db = getDatabaseRepository();

  let storagePath: string | null = null;
  let documentRecord: MedicalDocument | null = null;
  try {
    storagePath = await storage.saveFile(
      userId,
      docId,
      file.originalname,
      file.mimetype,
      file.buffer
    );

    const processed = await processMedicalDocument({
      buffer: file.buffer,
      mimeType: file.mimetype,
      fileName: file.originalname,
      requestedCategory,
    });

    documentRecord = {
      id: docId,
      userId,
      fileName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      category: processed.suggestedCategory,
      storagePath,
      summary: processed.summary,
      keyFindings: processed.keyFindings,
      status: 'ready',
      uploadedAt: now,
      updatedAt: now,
    };

    const extractedRecord: ExtractedText = {
      id: docId,
      documentId: docId,
      userId,
      rawText: processed.rawText,
      extractionMethod: processed.extractionMethod,
      pageCount: processed.pageCount,
      extractedAt: now,
    };

    await db.createDocument(documentRecord);
    try {
      await db.saveExtractedText(extractedRecord);
    } catch (err) {
      await db.deleteDocument(userId, docId);
      throw err;
    }

    res.status(201).json({
      document: documentRecord,
      extractedText: extractedRecord,
    });
  } catch (err) {
    if (storagePath) {
      await storage.deleteFile(storagePath).catch((cleanupErr) => {
        console.error('[Documents] Failed to clean up uploaded file:', cleanupErr);
      });
    }
    throw err;
  }
});

documentsRouter.get('/:id', async (req, res) => {
  const userId = req.user!.uid;
  const db = getDatabaseRepository();
  const doc = await db.getDocument(userId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Medical document not found.' });
    return;
  }
  const extractedText = await db.getExtractedText(userId, doc.id);
  res.json({ document: doc, extractedText });
});

documentsRouter.get('/:id/file', async (req, res) => {
  const userId = req.user!.uid;
  const db = getDatabaseRepository();
  const doc = await db.getDocument(userId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Medical document not found.' });
    return;
  }

  try {
    const buffer = await getStorageRepository().readFile(doc.storagePath);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${doc.fileName.replace(/[\r\n"\\]/g, '_')}"`
    );
    res.send(buffer);
  } catch {
    res.status(404).json({ error: 'Document binary could not be retrieved from storage.' });
  }
});

documentsRouter.post('/:id/reanalyze', async (req, res) => {
  const userId = req.user!.uid;
  const db = getDatabaseRepository();
  const doc = await db.getDocument(userId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Medical document not found.' });
    return;
  }

  const buffer = await getStorageRepository().readFile(doc.storagePath);
  const processed = await processMedicalDocument({
    buffer,
    mimeType: doc.mimeType,
    fileName: doc.fileName,
    requestedCategory: doc.category,
  });

  const now = new Date().toISOString();
  const updatedDoc = await db.updateDocument(userId, doc.id, {
    summary: processed.summary,
    keyFindings: processed.keyFindings,
    status: 'ready',
  });

  const updatedText = await db.saveExtractedText({
    id: doc.id,
    documentId: doc.id,
    userId,
    rawText: processed.rawText,
    extractionMethod: processed.extractionMethod,
    pageCount: processed.pageCount,
    extractedAt: now,
  });

  res.json({ document: updatedDoc, extractedText: updatedText });
});

documentsRouter.patch('/:id', async (req, res) => {
  const parsed = updateDocSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload' });
    return;
  }
  const db = getDatabaseRepository();
  const updated = await db.updateDocument(req.user!.uid, req.params.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Medical document not found.' });
    return;
  }
  res.json({ document: updated });
});

documentsRouter.delete('/:id', async (req, res) => {
  const userId = req.user!.uid;
  const db = getDatabaseRepository();
  const doc = await db.getDocument(userId, req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Medical document not found.' });
    return;
  }

  await db.deleteExtractedTextByDocument(userId, doc.id);
  const deleted = await db.deleteDocument(userId, doc.id);
  if (!deleted) {
    res.status(404).json({ error: 'Medical document not found.' });
    return;
  }
  await getStorageRepository().deleteFile(doc.storagePath);

  res.json({ deleted: true, id: doc.id });
});
