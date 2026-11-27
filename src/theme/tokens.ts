/**
 * Tokens visuais do Memento: minimalista neutro (estilo app do ChatGPT).
 * Quase sem cor; o único elemento com presença é o microfone/gravação.
 */
export type ColorTokens = {
  bg: string;
  surface: string;
  surfaceStrong: string;
  text: string;
  textMuted: string;
  border: string;
  accent: string;
  accentText: string;
  danger: string;
};

export const tokens: { light: ColorTokens; dark: ColorTokens } = {
  light: {
    bg: '#FFFFFF',
    surface: '#F4F4F4',
    surfaceStrong: '#E8E8E8',
    text: '#0D0D0D',
    textMuted: '#6B6B6B',
    border: '#E5E5E5',
    accent: '#0D0D0D',
    accentText: '#FFFFFF',
    danger: '#D93025',
  },
  dark: {
    bg: '#0D0D0D',
    surface: '#1E1E1E',
    surfaceStrong: '#2A2A2A',
    text: '#ECECEC',
    textMuted: '#9B9B9B',
    border: '#2A2A2A',
    accent: '#ECECEC',
    accentText: '#0D0D0D',
    danger: '#F28B82',
  },
};

/** Escala tipográfica (fonte do sistema). */
export const type = {
  title: { fontSize: 20, lineHeight: 26, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  small: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  section: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 14, pill: 999 } as const;
