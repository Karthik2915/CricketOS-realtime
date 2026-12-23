// One-off: create every index the schema declares (unique keys for ball ordering, idempotency, emails...).
// Run once against a new database:  MONGO_URI=... npm run db:indexes
import mongoose from 'mongoose';
import { config } from './config.js';
import './models.js';

await mongoose.connect(config.MONGO_URI);
for (const m of Object.values(mongoose.models)) {
  await m.init();
  console.log('indexes ready:', m.modelName);
}
await mongoose.disconnect();
