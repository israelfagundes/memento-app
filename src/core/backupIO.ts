import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';

import { getExpoDb, getRawExpoDb } from '@/db/expo';
import { migrate } from '@/db/migrations';
import { openBackup, packBackup, restoreBackup } from '@/domain/backup';
import type { Processor } from '@/domain/queue';
import { nowIso } from '@/lib/time';

import { audioDir } from './audioFiles';

/** Gera o .zip (banco consistente via serialize + áudios lidos um a um) e abre o compartilhamento. */
export async function exportBackup(): Promise<void> {
  const db = await getRawExpoDb().serializeAsync();
  const audio = audioDir()
    .list()
    .filter((e): e is File => e instanceof File)
    .map((f) => ({ name: f.name, read: () => f.bytes() }));
  const zip = await packBackup({ db, audio, createdAt: nowIso() });
  const stamp = nowIso().slice(0, 16).replace(/[:T]/g, '-');
  const out = new File(Paths.cache, `memento-backup-${stamp}.zip`);
  if (out.exists) out.delete();
  out.create();
  await out.write(zip);
  await Sharing.shareAsync(out.uri, { mimeType: 'application/zip', dialogTitle: 'Salvar backup do Memento' });
}

/**
 * Escolhe um .zip e substitui notas, conversas e áudios. A fila fica suspensa durante a troca.
 * Ordem: valida o zip → grava áudios num estágio → restaura o banco → troca a pasta de áudios.
 * Devolve false se o usuário cancelou a escolha do arquivo.
 */
export async function importBackup(processor: Processor): Promise<boolean> {
  const pick = await DocumentPicker.getDocumentAsync({ type: ['application/zip', 'application/octet-stream'], copyToCacheDirectory: true });
  if (pick.canceled || !pick.assets?.[0]) return false;
  const backup = await openBackup(await new File(pick.assets[0].uri).bytes());

  const staging = new Directory(Paths.document, 'audio-import');
  if (staging.exists) staging.delete();
  staging.create({ intermediates: true });

  await processor.suspend();
  try {
    await restoreBackup(backup, {
      async stageAudio(name, bytes) {
        const f = new File(staging, name);
        f.create();
        await f.write(bytes);
      },
      async restoreDb(bytes) {
        const mem = await SQLite.deserializeDatabaseAsync(bytes);
        try {
          await SQLite.backupDatabaseAsync({ sourceDatabase: mem, destDatabase: getRawExpoDb() });
        } finally {
          await mem.closeAsync();
        }
        await migrate(getExpoDb());
      },
      async commitAudio() {
        const current = audioDir();
        current.rename('audio-old');
        staging.rename('audio');
        new Directory(Paths.document, 'audio-old').delete();
      },
      async discardStaging() {
        if (staging.exists) staging.delete();
      },
    });

    // Reaponta audio_path para a pasta deste aparelho (o backup pode vir de outra instalação).
    const db = getExpoDb();
    const dir = audioDir();
    const rows = await db.all<{ id: string; audio_path: string }>('SELECT id, audio_path FROM notes WHERE audio_path IS NOT NULL');
    for (const r of rows) {
      const f = new File(dir, r.audio_path.split('/').pop()!);
      await db.run('UPDATE notes SET audio_path = ? WHERE id = ?', [f.exists ? f.uri : null, r.id]);
    }
    return true;
  } finally {
    processor.resume();
  }
}
