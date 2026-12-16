import { Router } from 'express';
import { getCapabilities } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'meditrace-ai-api',
    timestamp: new Date().toISOString(),
    capabilities: getCapabilities(),
  });
});

healthRouter.get('/config/status', (_req, res) => {
  res.json({
    capabilities: getCapabilities(),
  });
});
