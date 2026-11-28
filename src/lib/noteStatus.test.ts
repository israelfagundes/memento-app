import { displayPaused, noteStatusLabel, queueBannerText } from './noteStatus';

const voice = { source: 'voice' as const, text: '', audioDurationMs: 42_000 };

test('nota de voz pendente com a fila pausada por rede: aguardando, sem spinner', () => {
  expect(noteStatusLabel({ ...voice, status: 'pending' }, 'network')).toEqual({
    kind: 'waiting',
    text: 'Áudio salvo (0:42) · aguardando conexão',
  });
});

test('pendente sem chave', () => {
  expect(noteStatusLabel({ ...voice, status: 'pending' }, 'no_key')).toEqual({
    kind: 'waiting',
    text: 'Áudio salvo (0:42) · configure a chave da OpenAI',
  });
  expect(noteStatusLabel({ ...voice, status: 'pending' }, 'auth')).toEqual({
    kind: 'waiting',
    text: 'Áudio salvo (0:42) · confira a chave da OpenAI',
  });
});

test('processando de verdade: transcrevendo ou organizando', () => {
  expect(noteStatusLabel({ ...voice, status: 'processing' }, null)).toEqual({ kind: 'working', text: 'Transcrevendo…' });
  expect(noteStatusLabel({ ...voice, status: 'pending' }, null)).toEqual({ kind: 'working', text: 'Na fila…' });
  expect(noteStatusLabel({ source: 'text', text: 'oi', audioDurationMs: null, status: 'processing' }, null)).toEqual({
    kind: 'working',
    text: 'Organizando…',
  });
  expect(noteStatusLabel({ source: 'text', text: 'oi', audioDurationMs: null, status: 'pending' }, 'network')).toEqual({
    kind: 'waiting',
    text: 'Salva · aguardando conexão',
  });
});

test('falha e pronta', () => {
  expect(noteStatusLabel({ ...voice, status: 'failed' }, null)).toEqual({ kind: 'failed', text: 'Falhou, toque para tentar de novo' });
  expect(noteStatusLabel({ ...voice, text: 'x', status: 'ready' }, 'network')).toBeNull();
});

test('texto do aviso com contagem', () => {
  expect(queueBannerText({ paused: 'network', pendingCount: 1 })).toBe(
    'Sem conexão. 1 nota aguardando; será processada quando a internet voltar.',
  );
  expect(queueBannerText({ paused: 'network', pendingCount: 3 })).toBe(
    'Sem conexão. 3 notas aguardando; serão processadas quando a internet voltar.',
  );
  expect(queueBannerText({ paused: 'network', pendingCount: 0 })).toBe('Sem conexão.');
  expect(queueBannerText({ paused: 'no_key', pendingCount: 2 })).toBe('2 notas aguardando a chave da OpenAI.');
  expect(queueBannerText({ paused: 'auth', pendingCount: 1 })).toBe('A chave da OpenAI foi recusada. 1 nota aguardando.');
  expect(queueBannerText({ paused: null, pendingCount: 4 })).toBeNull();
});

test('com internet mas sem conseguir falar com a OpenAI: nunca diz "sem conexão"', () => {
  expect(queueBannerText({ paused: 'unreachable', pendingCount: 2 })).toBe(
    'Não consegui falar com a OpenAI. 2 notas aguardando; tentando de novo.',
  );
  expect(queueBannerText({ paused: 'unreachable', pendingCount: 0 })).toBe('Não consegui falar com a OpenAI.');
  expect(noteStatusLabel({ source: 'voice', text: '', audioDurationMs: 42_000, status: 'pending' }, 'unreachable')).toEqual({
    kind: 'waiting',
    text: 'Áudio salvo (0:42) · tentando de novo',
  });
});

test('displayPaused: "network" só continua "network" se o aparelho estiver mesmo offline', () => {
  expect(displayPaused('network', false)).toBe('network');
  expect(displayPaused('network', true)).toBe('unreachable');
  expect(displayPaused('auth', true)).toBe('auth');
  expect(displayPaused(null, false)).toBeNull();
});
