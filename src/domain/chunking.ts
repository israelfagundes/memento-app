// Divide notas em trechos para embeddings (spec §4.2).
const SINGLE_MAX = 250;
const TARGET = 200;
const OVERLAP = 30;
const HARD_MAX = 230;

const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;

function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const s of text
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean)) {
    const w = s.split(/\s+/);
    if (w.length <= HARD_MAX) out.push(s);
    else for (let i = 0; i < w.length; i += TARGET) out.push(w.slice(i, i + TARGET).join(' '));
  }
  return out;
}

export function chunkNote(title: string, text: string): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const prefix = `${title}\n`;
  if (countWords(clean) <= SINGLE_MAX) return [prefix + clean];

  const sents = splitSentences(clean);
  const sizes = sents.map(countWords);
  const chunks: string[] = [];
  let start = 0;
  for (;;) {
    let end = start;
    let total = sizes[start];
    while (end + 1 < sents.length && total + sizes[end + 1] <= TARGET) total += sizes[++end];
    chunks.push(prefix + sents.slice(start, end + 1).join(' '));
    if (end === sents.length - 1) break;
    // Recuar frases a partir do fim até somar >= OVERLAP palavras, sempre avançando.
    let next = end + 1;
    let overlap = 0;
    while (next - 1 > start && overlap < OVERLAP) overlap += sizes[--next];
    start = next;
  }
  return chunks;
}
