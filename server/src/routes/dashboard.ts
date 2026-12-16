import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getDatabaseRepository } from '../services/database.js';
import { getCapabilities } from '../config/env.js';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get('/', async (req, res) => {
  const userId = req.user!.uid;
  const db = getDatabaseRepository();

  const [documents, reminders, conversations, healthContexts, activities] = await Promise.all([
    db.listDocuments(userId),
    db.listReminders(userId),
    db.listConversations(userId),
    db.listHealthContexts(userId),
    db.listAgentActivities(userId, 8),
  ]);

  const upcomingReminders = reminders
    .filter(
      (r) =>
        r.status === 'pending' &&
        !Number.isNaN(new Date(r.dueAt).getTime()) &&
        new Date(r.dueAt).getTime() >= Date.now()
    )
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .slice(0, 5);

  res.json({
    stats: {
      documentCount: documents.length,
      healthContextCount: healthContexts.length,
      upcomingReminderCount: reminders.filter(
        (r) =>
          r.status === 'pending' &&
          !Number.isNaN(new Date(r.dueAt).getTime()) &&
          new Date(r.dueAt).getTime() >= Date.now()
      ).length,
      conversationCount: conversations.length,
    },
    recentRecords: documents.slice(0, 4),
    upcomingReminders,
    recentConversations: conversations.slice(0, 4),
    recentAgentActivity: activities,
    capabilities: getCapabilities(),
  });
});
