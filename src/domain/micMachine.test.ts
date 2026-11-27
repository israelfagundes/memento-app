import { CANCEL_DX, LOCK_DY, micReducer, type MicEvent, type MicState } from './micMachine';

const run = (events: MicEvent[], from: MicState = 'idle') => events.reduce(micReducer, from);

test('limiares', () => {
  expect(LOCK_DY).toBe(-80);
  expect(CANCEL_DX).toBe(-100);
});

test('press → recording; release → finished', () => {
  expect(run([{ type: 'press' }])).toBe('recording');
  expect(run([{ type: 'press' }, { type: 'release' }])).toBe('finished');
});

test('arrastar para cima trava; soltar mantém travado; enviar finaliza', () => {
  const locked = run([{ type: 'press' }, { type: 'move', dx: 0, dy: -90 }]);
  expect(locked).toBe('locked');
  expect(run([{ type: 'release' }], locked)).toBe('locked');
  expect(run([{ type: 'tapSend' }], locked)).toBe('finished');
});

test('arrastar para a esquerda cancela; soltar continua cancelado', () => {
  const c = run([{ type: 'press' }, { type: 'move', dx: -110, dy: 0 }]);
  expect(c).toBe('cancelled');
  expect(run([{ type: 'release' }], c)).toBe('cancelled');
});

test('movimento pequeno não muda nada', () => {
  expect(run([{ type: 'press' }, { type: 'move', dx: -50, dy: -40 }])).toBe('recording');
});

test('travado ignora move; tapCancel cancela', () => {
  expect(run([{ type: 'move', dx: -200, dy: 0 }], 'locked')).toBe('locked');
  expect(run([{ type: 'tapCancel' }], 'locked')).toBe('cancelled');
});

test('timeout finaliza gravando ou travado', () => {
  expect(run([{ type: 'timeout' }], 'recording')).toBe('finished');
  expect(run([{ type: 'timeout' }], 'locked')).toBe('finished');
});

test('estados terminais e idle ignoram eventos fora de contexto', () => {
  expect(run([{ type: 'release' }], 'idle')).toBe('idle');
  expect(run([{ type: 'press' }], 'finished')).toBe('finished');
  expect(run([{ type: 'tapSend' }], 'cancelled')).toBe('cancelled');
});

test('reset volta para idle de qualquer estado', () => {
  for (const s of ['recording', 'locked', 'cancelled', 'finished'] as MicState[]) expect(run([{ type: 'reset' }], s)).toBe('idle');
});

test('startLocked (atalho do ícone) vai direto para locked', () => {
  expect(run([{ type: 'startLocked' }])).toBe('locked');
});
