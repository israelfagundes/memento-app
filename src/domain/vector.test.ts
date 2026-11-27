import { cosine, decodeEmbedding, encodeEmbedding } from './vector';

test('cosine de vetor consigo é 1', () => {
  const v = Float32Array.from([1, 2, 3]);
  expect(cosine(v, v)).toBeCloseTo(1, 6);
});

test('cosine de ortogonais é 0', () => {
  expect(cosine(Float32Array.from([1, 0]), Float32Array.from([0, 1]))).toBe(0);
});

test('vetor zero dá 0 (sem NaN)', () => {
  expect(cosine(Float32Array.from([0, 0]), Float32Array.from([1, 1]))).toBe(0);
});

test('encode/decode round-trip', () => {
  const v = Float32Array.from([0.5, -1.25, 3.75]);
  const back = decodeEmbedding(encodeEmbedding(v));
  expect(Array.from(back)).toEqual(Array.from(v));
});

test('decode funciona com Uint8Array desalinhado', () => {
  const v = Float32Array.from([1, 2]);
  const bytes = encodeEmbedding(v);
  const padded = new Uint8Array(bytes.length + 1);
  padded.set(bytes, 1);
  expect(Array.from(decodeEmbedding(padded.subarray(1)))).toEqual([1, 2]);
});
