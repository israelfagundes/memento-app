import { addDays, formatNoteStamp, localDate, nowIso, weekdayPt } from './time';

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
