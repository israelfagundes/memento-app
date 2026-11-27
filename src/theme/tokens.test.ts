import { tokens } from './tokens';

test('light e dark definem as mesmas chaves', () => {
  expect(Object.keys(tokens.dark).sort()).toEqual(Object.keys(tokens.light).sort());
});

test('fundos neutros', () => {
  expect(tokens.light.bg).toBe('#FFFFFF');
  expect(tokens.dark.bg).toBe('#0D0D0D');
});
