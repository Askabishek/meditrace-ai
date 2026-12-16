import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getDatabaseRepository } from '../services/database.js';
import type { Reminder } from '../types/domain.js';

export const remindersRouter = Router();
remindersRouter.use(requireAuth);

const createSchema = z.object({
  type: z.enum(['appointment', 'medication', 'followup']),
  title: z.string().min(1).max(160),
  description: z.string().max(1000).optional().default(''),
  dueAt: z.string().min(1),
  recurrence: z.enum(['none', 'daily', 'weekly', 'monthly']).optional().default('none'),
  dosage: z.string().max(120).optional().default(''),
  location: z.string().max(200).optional().default(''),
});

const updateSchema = createSchema.partial().extend({
  status: z.enum(['pending', 'completed']).optional(),
});

remindersRouter.get('/', async (req, res) => {
  const reminders = await getDatabaseRepository().listReminders(req.user!.uid);
  res.json({ reminders });
});

remindersRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reminder payload' });
    return;
  }

  const parsedDate = new Date(parsed.data.dueAt);
  if (Number.isNaN(parsedDate.getTime())) {
    res.status(400).json({ error: 'Invalid due date/time format.' });
    return;
  }
  if (parsedDate.getTime() < Date.now() - 60 * 1000) {
    res.status(400).json({ error: 'Due date/time must be in the future.' });
    return;
  }

  const now = new Date().toISOString();
  const reminder: Reminder = {
    id: crypto.randomUUID(),
    userId: req.user!.uid,
    type: parsed.data.type,
    title: parsed.data.title.trim(),
    description: parsed.data.description.trim(),
    dueAt: parsedDate.toISOString(),
    recurrence: parsed.data.recurrence,
    dosage: parsed.data.dosage.trim(),
    location: parsed.data.location.trim(),
    status: 'pending',
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  const created = await getDatabaseRepository().createReminder(reminder);
  res.status(201).json({ reminder: created });
});

remindersRouter.patch('/:id', async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reminder update' });
    return;
  }

  const patch: Partial<Reminder> = { ...parsed.data };
  if (parsed.data.dueAt) {
    const dt = new Date(parsed.data.dueAt);
    if (Number.isNaN(dt.getTime())) {
      res.status(400).json({ error: 'Invalid due date/time format.' });
      return;
    }
    if (dt.getTime() < Date.now() - 60 * 1000) {
      res.status(400).json({ error: 'Due date/time must be in the future.' });
      return;
    }
    patch.dueAt = dt.toISOString();
  }

  if (parsed.data.status === 'completed') {
    patch.completedAt = new Date().toISOString();
  } else if (parsed.data.status === 'pending') {
    patch.completedAt = null;
  }

  const updated = await getDatabaseRepository().updateReminder(
    req.user!.uid,
    req.params.id,
    patch
  );
  if (!updated) {
    res.status(404).json({ error: 'Reminder not found.' });
    return;
  }
  res.json({ reminder: updated });
});

remindersRouter.delete('/:id', async (req, res) => {
  const deleted = await getDatabaseRepository().deleteReminder(req.user!.uid, req.params.id);
  if (!deleted) {
    res.status(404).json({ error: 'Reminder not found.' });
    return;
  }
  res.json({ deleted: true, id: req.params.id });
});
