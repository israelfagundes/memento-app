import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';

import { tokens, type ColorTokens } from './tokens';

export type ThemePref = 'system' | 'light' | 'dark';

/** Override do tema vindo das Configurações; `system` segue o aparelho. */
export const ThemePrefContext = createContext<ThemePref>('system');

export function useTheme(): { colors: ColorTokens; scheme: 'light' | 'dark' } {
  const pref = useContext(ThemePrefContext);
  const system = useColorScheme();
  const scheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  return { colors: tokens[scheme], scheme };
}
