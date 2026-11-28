import { buildExtractionRequest, EXTRACTION_SCHEMA, normalizeExtraction } from './extraction';

test('prompt inclui data local de criação com dia da semana e fuso', () => {
  const r = buildExtractionRequest('sexta levo o carro', '2026-11-24T14:32:00-03:00');
  expect(r.system).toContain('terça, 2026-11-24 14:32 (-03:00)');
  expect(r.messages).toEqual([{ role: 'user', content: 'sexta levo o carro' }]);
  expect(r.schemaName).toBe('note_extraction');
  expect(r.schema).toBe(EXTRACTION_SCHEMA);
});

test('schema é strict-compatível: todos os campos required e sem extras', () => {
  const s = EXTRACTION_SCHEMA as unknown as { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };
  expect(s.required.sort()).toEqual(Object.keys(s.properties).sort());
  expect(s.additionalProperties).toBe(false);
});

test('descarta datas inválidas e corrige kind desconhecido', () => {
  const e = normalizeExtraction({
    title: 'x'.repeat(200),
    kind: 'banana',
    dates: [
      { date: '2026-02-30', time: null, label: 'a' },
      { date: '2026-11-27', time: '25:00', label: 'sexta' },
    ],
    actions: [
      { text: '  ', due_date: null },
      { text: 'Levar carro', due_date: 'ontem' },
    ],
    people: ['Ana', 'ana', ''],
  });
  expect(e.title.length).toBeLessThanOrEqual(60);
  expect(e.kind).toBe('other');
  expect(e.dates).toEqual([{ date: '2026-11-27', time: null, label: 'sexta' }]);
  expect(e.actions).toEqual([{ text: 'Levar carro', dueDate: null }]);
  expect(e.people).toEqual(['Ana']);
});

test('mapeia due_date válido para dueDate', () => {
  const e = normalizeExtraction({ title: 'T', kind: 'task', dates: [], actions: [{ text: 'A', due_date: '2026-11-28' }], people: [] });
  expect(e.actions).toEqual([{ text: 'A', dueDate: '2026-11-28' }]);
});

test('raw não-objeto vira extração vazia com título padrão', () => {
  expect(normalizeExtraction(null)).toEqual({ title: 'Nota', kind: 'other', dates: [], actions: [], people: [] });
});

test('prompt de extração traz o calendário a partir do dia da nota', () => {
  const r = buildExtractionRequest('amanhã tem churrasco', '2026-11-27T20:40:00-03:00');
  expect(r.system).toContain('2026-11-28 = sábado (amanhã)');
  expect(r.system).toContain('2026-12-04 = sexta');
});
