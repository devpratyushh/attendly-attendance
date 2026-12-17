import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';

async function openStore() {
  let key = await SecureStore.getItemAsync('attendly.database.key');
  if (!key) {
    key = Array.from(await Crypto.getRandomBytesAsync(32), byte => byte.toString(16).padStart(2,'0')).join('');
    await SecureStore.setItemAsync('attendly.database.key', key);
  }
  const db=await openEncryptedConnection(key);
  if (!(await db.getFirstAsync('PRAGMA cipher_version'))) throw Error('Encrypted storage requires the native Android build.');
  await db.execAsync('CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, owner INTEGER, assignment INTEGER, periods INTEGER, mode TEXT, captured TEXT, session TEXT, state TEXT); CREATE TABLE IF NOT EXISTS reviews (job TEXT PRIMARY KEY, analysis TEXT, overrides TEXT, confirmation TEXT, confirmation_periods INTEGER); CREATE TABLE IF NOT EXISTS workspace_cache (owner INTEGER NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(owner,key)); CREATE TABLE IF NOT EXISTS frames (job TEXT, slot INTEGER, jpeg TEXT, server_photo_id INTEGER, PRIMARY KEY(job,slot));');
  const reviewColumns=await db.getAllAsync('PRAGMA table_info(reviews)');
  if(!reviewColumns.some(column=>column.name==='confirmation_periods')) {
    await db.execAsync('ALTER TABLE reviews ADD COLUMN confirmation_periods INTEGER');
  }
  const frameColumns=await db.getAllAsync('PRAGMA table_info(frames)');
  if(!frameColumns.some(column=>column.name==='server_photo_id')) {
    await db.execAsync('ALTER TABLE frames ADD COLUMN server_photo_id INTEGER');
  }
  return db;
}
let connection;
export const store = () => connection ||= openStore().catch(error => { connection=null; throw error; });

async function openEncryptedConnection(key,options) {
  if(!/^[0-9a-f]{64}$/.test(key || ''))throw Error('Device storage key is invalid');
  const db=await SQLite.openDatabaseAsync('attendance.db',options);
  try {
    await db.execAsync("PRAGMA key = \"x'" + key + "'\"; PRAGMA busy_timeout = 3000");
    return db;
  } catch(error) {
    await db.closeAsync();
    throw error;
  }
}

export async function transaction(action) {
  await store();
  const key=await SecureStore.getItemAsync('attendly.database.key');
  const db=await openEncryptedConnection(key,{useNewConnection:true});
  try {
    await db.execAsync('BEGIN IMMEDIATE');
    try {
      const result=await action(db);
      await db.execAsync('COMMIT');
      return result;
    } catch(error) {
      await db.execAsync('ROLLBACK');
      throw error;
    }
  } finally {
    await db.closeAsync();
  }
}
