import JSZip from 'jszip';

import { BACKUP_VERSION, openBackup, packBackup, restoreBackup, type RestoreOps } from './backup';

const bytes = (s: string) => new TextEncoder().encode(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);

async function sample() {
  return packBackup({
    db: bytes('SQLITE'),
    audio: [
      { name: 'n1.m4a', read: async () => bytes('AUDIO1') },
      { name: 'n2.m4a', read: async () => bytes('AUDIO2') },
    ],
    createdAt: '2026-11-27T09:00:00-03:00',
  });
}

test('round-trip binário preserva banco e áudios, lendo áudio sob demanda', async () => {
  const zip = await sample();
  expect(zip).toBeInstanceOf(Uint8Array);
  const b = await openBackup(zip);
  expect(text(await b.readDb())).toBe('SQLITE');
  expect(b.audioNames.sort()).toEqual(['n1.m4a', 'n2.m4a']);
  expect(text(await b.readAudio('n2.m4a'))).toBe('AUDIO2');
  expect(b.manifest).toEqual({ version: BACKUP_VERSION, createdAt: '2026-11-27T09:00:00-03:00' });
});

test('versão incompatível é rejeitada', async () => {
  const z = new JSZip();
  z.file('manifest.json', JSON.stringify({ version: 2, createdAt: 'x' }));
  z.file('memento.db', 'x');
  await expect(openBackup(await z.generateAsync({ type: 'uint8array' }))).rejects.toThrow('Backup de versão incompatível');
});

test('zip sem memento.db é inválido', async () => {
  const z = new JSZip();
  z.file('manifest.json', JSON.stringify({ version: 1, createdAt: 'x' }));
  await expect(openBackup(await z.generateAsync({ type: 'uint8array' }))).rejects.toThrow('Backup inválido');
});

test('arquivo que não é zip é inválido', async () => {
  await expect(openBackup(bytes('não sou zip'))).rejects.toThrow('Backup inválido');
});

test('nomes de áudio com caminho são ignorados (sem path traversal)', async () => {
  const z = new JSZip();
  z.file('manifest.json', JSON.stringify({ version: 1, createdAt: 'x' }));
  z.file('memento.db', 'x');
  z.file('audio/../../evil.m4a', 'x');
  z.file('audio/ok.m4a', 'y');
  const b = await openBackup(await z.generateAsync({ type: 'uint8array' }));
  expect(b.audioNames).toEqual(['ok.m4a']);
});

function recordingOps(failOn?: string): { ops: RestoreOps; log: string[] } {
  const log: string[] = [];
  const ops: RestoreOps = {
    async stageAudio(name) {
      if (name === failOn) throw new Error('disco cheio');
      log.push(`stage:${name}`);
    },
    async restoreDb() {
      if (failOn === 'db') throw new Error('db falhou');
      log.push('restoreDb');
    },
    async commitAudio() {
      log.push('commitAudio');
    },
    async discardStaging() {
      log.push('discard');
    },
  };
  return { ops, log };
}

test('restore: prepara todos os áudios antes de tocar no banco e só então troca a pasta', async () => {
  const b = await openBackup(await sample());
  const { ops, log } = recordingOps();
  await restoreBackup(b, ops);
  expect(log.slice(0, 2).sort()).toEqual(['stage:n1.m4a', 'stage:n2.m4a']);
  expect(log.slice(2)).toEqual(['restoreDb', 'commitAudio']);
});

test('restore: falha ao preparar áudio não toca no banco nem nos áudios atuais', async () => {
  const b = await openBackup(await sample());
  const { ops, log } = recordingOps('n2.m4a');
  await expect(restoreBackup(b, ops)).rejects.toThrow('disco cheio');
  expect(log).not.toContain('restoreDb');
  expect(log).not.toContain('commitAudio');
  expect(log.at(-1)).toBe('discard');
});

test('restore: falha no banco descarta o estágio e mantém os áudios atuais', async () => {
  const b = await openBackup(await sample());
  const { ops, log } = recordingOps('db');
  await expect(restoreBackup(b, ops)).rejects.toThrow('db falhou');
  expect(log).not.toContain('commitAudio');
  expect(log.at(-1)).toBe('discard');
});
