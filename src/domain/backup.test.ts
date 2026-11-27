import JSZip from 'jszip';

import { BACKUP_VERSION, packBackup, unpackBackup } from './backup';

const b64 = (s: string) => Buffer.from(s).toString('base64');

test('round-trip preserva banco e áudios', async () => {
  const zip = await packBackup({
    dbBase64: b64('SQLITE'),
    audio: [
      { name: 'n1.m4a', base64: b64('AUDIO1') },
      { name: 'n2.m4a', base64: b64('AUDIO2') },
    ],
    createdAt: '2026-11-27T09:00:00-03:00',
  });
  const out = await unpackBackup(zip);
  expect(out.dbBase64).toBe(b64('SQLITE'));
  expect(out.audio.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: 'n1.m4a', base64: b64('AUDIO1') },
    { name: 'n2.m4a', base64: b64('AUDIO2') },
  ]);
  expect(out.manifest).toEqual({ version: BACKUP_VERSION, createdAt: '2026-11-27T09:00:00-03:00' });
});

test('versão incompatível é rejeitada', async () => {
  const z = new JSZip();
  z.file('manifest.json', JSON.stringify({ version: 2, createdAt: 'x' }));
  z.file('memento.db', 'x');
  await expect(unpackBackup(await z.generateAsync({ type: 'base64' }))).rejects.toThrow('Backup de versão incompatível');
});

test('zip sem memento.db é inválido', async () => {
  const z = new JSZip();
  z.file('manifest.json', JSON.stringify({ version: 1, createdAt: 'x' }));
  await expect(unpackBackup(await z.generateAsync({ type: 'base64' }))).rejects.toThrow('Backup inválido');
});

test('arquivo que não é zip é inválido', async () => {
  await expect(unpackBackup(b64('não sou zip'))).rejects.toThrow('Backup inválido');
});

test('nomes de áudio com caminho são rejeitados (sem path traversal)', async () => {
  const z = new JSZip();
  z.file('manifest.json', JSON.stringify({ version: 1, createdAt: 'x' }));
  z.file('memento.db', 'x');
  z.file('audio/../../evil.m4a', 'x');
  z.file('audio/ok.m4a', 'y');
  const out = await unpackBackup(await z.generateAsync({ type: 'base64' }));
  expect(out.audio.map((a) => a.name)).toEqual(['ok.m4a']);
});
