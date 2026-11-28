import { addDays, calendarPt, formatDateChip, formatDuration, formatNoteStamp, localDate, nowIso, weekdayPt } from './time';

test('localDate respeita o offset, não o UTC', () => {
  expect(localDate('2026-11-24T23:50:00-03:00')).toBe('2026-11-24');
});

test('nowIso formata com offset local', () => {
  expect(nowIso(new Date('2026-11-25T02:50:00Z'))).toBe('2026-11-24T23:50:00-03:00');
});

test('formatNoteStamp', () => {
  expect(formatNoteStamp('2026-11-24T14:32:00-03:00')).toBe('terça, 24/11, 14:32');
});

test('addDays cruza mês', () => {
  expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
});

test('weekdayPt', () => {
  expect(weekdayPt('2026-11-27')).toBe('sexta');
  expect(weekdayPt('2026-11-29')).toBe('domingo');
});

test('formatDateChip', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  expect(formatDateChip('2026-11-27', null, now)).toBe('Sex, 27/11');
  expect(formatDateChip('2026-11-27', '10:00', now)).toBe('Sex, 27/11 às 10:00');
  expect(formatDateChip('2027-01-04', null, now)).toBe('Seg, 04/01/2027');
});

test('formatDuration', () => {
  expect(formatDuration(0)).toBe('0:00');
  expect(formatDuration(65_400)).toBe('1:05');
  expect(formatDuration(300_000)).toBe('5:00');
});

test('calendarPt lista os próximos dias com dia da semana, marcando hoje e amanhã', () => {
  expect(calendarPt('2026-11-27', 4)).toBe(
    ['2026-11-27 = sexta (hoje)', '2026-11-28 = sábado (amanhã)', '2026-11-29 = domingo', '2026-11-30 = segunda'].join('\n'),
  );
});
