import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';

import { migrate } from '@/db/migrations';
import { getRawExpoDb, wrapExpoDb } from '@/db/expo';
import { packBackup, unpackBackup } from '@/domain/backup';
import { nowIso } from '@/lib/time';

import { audioDir } from './audioFiles';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Gera o .zip (banco consistente via serialize + áudios) e abre o compartilhamento do Android. */
export async function exportBackup(): Promise<void> {
  const db = getRawExpoDb();
  const dbBase64 = toBase64(await db.serializeAsync());
  const audio: { name: string; base64: string }[] = [];
  for (const entry of audioDir().list()) {
    if (entry instanceof File) audio.push({ name: entry.name, base64: await entry.base64() });
  }
  const zip = await packBackup({ dbBase64, audio, createdAt: nowIso() });
  const stamp = nowIso().slice(0, 16).replace(/[:T]/g, '-');
  const out = new File(Paths.cache, `memento-backup-${stamp}.zip`);
  if (out.exists) out.delete();
  out.create();
  await out.write(zip, { encoding: 'base64' });
  await Sharing.shareAsync(out.uri, { mimeType: 'application/zip', dialogTitle: 'Salvar backup do Memento' });
}

/** Escolhe um .zip, substitui o banco e os áudios. Devolve false se o usuário cancelou. */
export async function importBackup(): Promise<boolean> {
  const pick = await DocumentPicker.getDocumentAsync({ type: ['application/zip', 'application/octet-stream'], copyToCacheDirectory: true });
  if (pick.canceled || !pick.assets?.[0]) return false;
  const zipB64 = await new File(pick.assets[0].uri).base64();
  const contents = await unpackBackup(zipB64);

  // Restaura o banco: carrega em memória e copia por cima do banco do app (API de backup do SQLite).
  const mem = await SQLite.deserializeDatabaseAsync(fromBase64(contents.dbBase64));
  try {
    await SQLite.backupDatabaseAsync({ sourceDatabase: mem, destDatabase: getRawExpoDb() });
  } finally {
    await mem.closeAsync();
  }
  await migrate(wrapExpoDb(getRawExpoDb()));

  // Restaura os áudios.
  const dir = audioDir();
  for (const entry of dir.list()) entry.delete();
  for (const a of contents.audio) {
    const f = new File(dir, a.name);
    f.create();
    await f.write(a.base64, { encoding: 'base64' });
  }
  // Reaponta audio_path para a pasta deste aparelho (o backup pode vir de outra instalação).
  const db = wrapExpoDb(getRawExpoDb());
  const rows = await db.all<{ id: string; audio_path: string }>('SELECT id, audio_path FROM notes WHERE audio_path IS NOT NULL');
  for (const r of rows) {
    const name = r.audio_path.split('/').pop()!;
    const f = new File(dir, name);
    await db.run('UPDATE notes SET audio_path = ? WHERE id = ?', [f.exists ? f.uri : null, r.id]);
  }
  return true;
}
