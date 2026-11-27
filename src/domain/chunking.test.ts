import { chunkNote } from './chunking';

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const sentence = (i: number) => `Frase numero ${i} tem exatamente dez palavras aqui sim ok.`;

test('até 250 palavras gera 1 chunk com título', () => {
  const text = Array.from({ length: 25 }, (_, i) => sentence(i)).join(' ');
  expect(words(text)).toHaveLength(250);
  expect(chunkNote('T', text)).toEqual(['T\n' + text]);
});

test('700 palavras: 3–5 chunks, ≤230 palavras, fim de frase, sobreposição e cobertura', () => {
  const sents = Array.from({ length: 70 }, (_, i) => sentence(i));
  const text = sents.join(' ');
  const chunks = chunkNote('T', text);
  expect(chunks.length).toBeGreaterThanOrEqual(3);
  expect(chunks.length).toBeLessThanOrEqual(5);
  const bodies = chunks.map((c) => {
    expect(c.startsWith('T\n')).toBe(true);
    return c.slice(2);
  });
  for (const b of bodies) {
    expect(words(b).length).toBeLessThanOrEqual(230);
    expect(b.trim()).toMatch(/[.!?]$/);
  }
  for (let i = 1; i < bodies.length; i++) {
    const prev = new Set(bodies[i - 1].split(/(?<=[.!?])\s+/));
    expect(bodies[i].split(/(?<=[.!?])\s+/).some((s) => prev.has(s))).toBe(true);
  }
  for (const s of sents) expect(bodies.some((b) => b.includes(s))).toBe(true);
});

test('texto vazio gera []', () => {
  expect(chunkNote('T', '   ')).toEqual([]);
});

test('frase gigante sem pontuação é cortada por palavras', () => {
  const text = Array.from({ length: 600 }, (_, i) => `p${i}`).join(' ');
  const chunks = chunkNote('T', text);
  expect(chunks.length).toBeGreaterThan(1);
  for (const c of chunks) expect(words(c.slice(2)).length).toBeLessThanOrEqual(230);
  for (const w of words(text)) expect(chunks.some((c) => words(c).includes(w))).toBe(true);
});
