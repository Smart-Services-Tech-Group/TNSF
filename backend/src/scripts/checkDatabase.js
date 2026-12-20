import { checkDatabaseConnection, closeDatabase } from '../db.js';

try {
  const result = await checkDatabaseConnection();
  console.log('[postgres] Connected:', result);
} catch (error) {
  console.error('[postgres] Connection failed:', error.message);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
