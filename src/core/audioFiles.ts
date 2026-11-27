import { Directory, File, Paths } from 'expo-file-system';

/** Pasta dos áudios das notas: documentDirectory/audio */
export function audioDir(): Directory {
  const dir = new Directory(Paths.document, 'audio');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** Move a gravação temporária para audio/<noteId>.m4a e devolve a URI final. */
export async function storeRecording(tempUri: string, noteId: string): Promise<string> {
  const dest = new File(audioDir(), `${noteId}.m4a`);
  if (dest.exists) dest.delete();
  await new File(tempUri).move(dest);
  return dest.uri;
}

export function deleteAudio(uri: string | null): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // arquivo já não existe
  }
}
