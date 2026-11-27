import { dayLabel, groupByDay } from './groupByDay';

const now = new Date('2026-11-27T12:00:00Z'); // sexta, 27/11 09:00 local

test('dayLabel: hoje, ontem e data por extenso', () => {
  expect(dayLabel('2026-11-27', now)).toBe('Hoje');
  expect(dayLabel('2026-11-26', now)).toBe('Ontem');
  expect(dayLabel('2026-11-24', now)).toBe('Terça, 24/11');
  expect(dayLabel('2025-12-31', now)).toBe('Quarta, 31/12/2025');
});

test('groupByDay mantém a ordem e agrupa pela data local de criação', () => {
  const items = [
    { id: 'a', createdAt: '2026-11-27T08:00:00-03:00' },
    { id: 'b', createdAt: '2026-11-26T23:59:00-03:00' },
    { id: 'c', createdAt: '2026-11-26T10:00:00-03:00' },
    { id: 'd', createdAt: '2026-11-24T10:00:00-03:00' },
  ];
  expect(groupByDay(items, now)).toEqual([
    { title: 'Hoje', data: [items[0]] },
    { title: 'Ontem', data: [items[1], items[2]] },
    { title: 'Terça, 24/11', data: [items[3]] },
  ]);
});
