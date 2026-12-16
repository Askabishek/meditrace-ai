import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getDatabaseRepository } from '../services/database.js';
import type { HealthContextEntry } from '../types/domain.js';

export const healthContextRouter = Router();
healthContextRouter.use(requireAuth);

const createSchema = z.object({
  category: z.enum(['condition', 'medication', 'allergy', 'vital', 'lifestyle', 'note']),
  title: z.string().min(1).max(120),
  value: z.string().min(1).max(300),
  notes: z.string().max(1000).optional().default(''),
  authorizedForAi: z.boolean().optional().default(true),
  recordedAt: z.string().optional(),
});

const updateSchema = createSchema.partial();

healthContextRouter.get('/', async (req, res) => {
  const db = getDatabaseRepository();
  const entries = await db.listHealthContexts(req.user!.uid);
  res.json({ entries });
});

healthContextRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid health context entry' });
    return;
  }

  const now = new Date().toISOString();
  const entry: HealthContextEntry = {
    id: crypto.randomUUID(),
    userId: req.user!.uid,
    category: parsed.data.category,
    title: parsed.data.title.trim(),
    value: parsed.data.value.trim(),
    notes: parsed.data.notes.trim(),
    authorizedForAi: parsed.data.authorizedForAi,
    recordedAt: parsed.data.recordedAt || now,
    updatedAt: now,
  };

  const created = await getDatabaseRepository().createHealthContext(entry);
  res.status(201).json({ entry: created });
});

healthContextRouter.patch('/:id', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid health context update' });
    return;
  }

  const updated = await getDatabaseRepository().updateHealthContext(
    req.user!.uid,
    req.params.id,
    parsed.data
  );
  if (!updated) {
    res.status(404).json({ error: 'Health context entry not found.' });
    return;
  }
  res.json({ entry: updated });
});

healthContextRouter.delete('/:id', async (req, res) => {
  const deleted = await getDatabaseRepository().deleteHealthContext(req.user!.uid, req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Health context entry not found.' });
    return;
  }
  res.json({ deleted: true, id: req.params.id });
});
