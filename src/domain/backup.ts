// Empacota/desempacota o backup (banco + áudios). Nunca inclui a chave da OpenAI.
import JSZip from 'jszip';

export const BACKUP_VERSION = 1;

export interface BackupContents {
  dbBase64: string;
  audio: { name: string; base64: string }[];
}

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

export async function packBackup(a: BackupContents & { createdAt: string }): Promise<string> {
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify({ version: BACKUP_VERSION, createdAt: a.createdAt }));
  zip.file('memento.db', a.dbBase64, { base64: true });
  for (const f of a.audio) {
    if (SAFE_NAME.test(f.name)) zip.file(`audio/${f.name}`, f.base64, { base64: true });
  }
  return zip.generateAsync({ type: 'base64', compression: 'STORE' });
}

export async function unpackBackup(zipBase64: string): Promise<BackupContents & { manifest: { version: number; createdAt: string } }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBase64, { base64: true });
  } catch {
    throw new Error('Backup inválido');
  }
  const manifestFile = zip.file('manifest.json');
  const dbFile = zip.file('memento.db');
  if (!manifestFile || !dbFile) throw new Error('Backup inválido');
  let manifest: { version: number; createdAt: string };
  try {
    manifest = JSON.parse(await manifestFile.async('string'));
  } catch {
    throw new Error('Backup inválido');
  }
  if (manifest.version !== BACKUP_VERSION) throw new Error('Backup de versão incompatível');

  const audio: { name: string; base64: string }[] = [];
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !entry.name.startsWith('audio/')) continue;
    const name = entry.name.slice('audio/'.length);
    if (!SAFE_NAME.test(name)) continue;
    audio.push({ name, base64: await entry.async('base64') });
  }
  return { dbBase64: await dbFile.async('base64'), audio, manifest: { version: manifest.version, createdAt: manifest.createdAt } };
}
