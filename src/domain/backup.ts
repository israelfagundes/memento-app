// Backup (banco + áudios) em binário. Nunca inclui a chave da OpenAI.
import JSZip from 'jszip';

export const BACKUP_VERSION = 1;

const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

/** Monta o zip; cada áudio é lido sob demanda (sem base64, sem duplicar tudo em strings). */
export async function packBackup(a: {
  db: Uint8Array;
  audio: { name: string; read: () => Promise<Uint8Array> }[];
  createdAt: string;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify({ version: BACKUP_VERSION, createdAt: a.createdAt }));
  zip.file('memento.db', a.db);
  for (const f of a.audio) {
    if (SAFE_NAME.test(f.name)) zip.file(`audio/${f.name}`, f.read());
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
}

export interface OpenedBackup {
  manifest: { version: number; createdAt: string };
  audioNames: string[];
  readDb(): Promise<Uint8Array>;
  readAudio(name: string): Promise<Uint8Array>;
}

/** Abre e valida o zip; o conteúdo de cada entrada só é extraído quando pedido. */
export async function openBackup(data: Uint8Array): Promise<OpenedBackup> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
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

  const audioNames = Object.values(zip.files)
    .filter((e) => !e.dir && e.name.startsWith('audio/'))
    .map((e) => e.name.slice('audio/'.length))
    .filter((n) => SAFE_NAME.test(n));

  return {
    manifest: { version: manifest.version, createdAt: manifest.createdAt },
    audioNames,
    readDb: () => dbFile.async('uint8array'),
    readAudio: (name) => {
      const f = zip.file(`audio/${name}`);
      if (!f || !SAFE_NAME.test(name)) throw new Error('Backup inválido');
      return f.async('uint8array');
    },
  };
}

/** Operações de E/S do restore (injetadas para teste). */
export interface RestoreOps {
  /** Grava um áudio numa pasta de estágio (não toca nos áudios atuais). */
  stageAudio(name: string, bytes: Uint8Array): Promise<void>;
  /** Substitui o banco atual pelo do backup. */
  restoreDb(bytes: Uint8Array): Promise<void>;
  /** Troca a pasta de áudios atual pela de estágio. */
  commitAudio(): Promise<void>;
  /** Apaga a pasta de estágio. */
  discardStaging(): Promise<void>;
}

/**
 * Restaura com o mínimo de janela destrutiva: tudo é preparado no estágio primeiro; o banco só é
 * substituído depois disso, e a pasta de áudios só é trocada depois do banco. Qualquer falha antes
 * da troca deixa os dados atuais intactos.
 */
export async function restoreBackup(b: OpenedBackup, ops: RestoreOps): Promise<void> {
  try {
    for (const name of b.audioNames) await ops.stageAudio(name, await b.readAudio(name));
    await ops.restoreDb(await b.readDb());
  } catch (e) {
    await ops.discardStaging();
    throw e;
  }
  await ops.commitAudio();
}
