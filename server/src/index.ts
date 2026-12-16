import { createApp } from './app.js';
import { config, getCapabilities } from './config/env.js';

const app = createApp();
const caps = getCapabilities();

app.listen(config.port, () => {
  console.log(`[MediTrace AI API] Listening on http://localhost:${config.port}`);
  console.log(
    `[MediTrace AI API] Firebase Auth/Firestore: ${caps.firebaseAuthEnabled ? 'ENABLED' : 'LOCAL DEV MODE'} | Gemini AI: ${caps.geminiEnabled ? `ENABLED (${caps.geminiModel})` : 'LOCAL DEV MODE'}`
  );
});
