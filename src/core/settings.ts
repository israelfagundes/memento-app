import * as SecureStore from 'expo-secure-store';

import { openaiFetch } from '@/ai/openai/http';
import { DEFAULT_CHAT_MODEL } from '@/ai/openai/index';
import { AiError, type AiErrorKind } from '@/ai/ports';
import type { ThemePref } from '@/theme/useTheme';

const KEY = 'openai_api_key';
const MODEL = 'chat_model';
const THEME = 'theme_pref';

export async function getApiKey(): Promise<string | null> {
  return SecureStore.getItemAsync(KEY);
}

export async function setApiKey(k: string | null): Promise<void> {
  if (k && k.trim()) await SecureStore.setItemAsync(KEY, k.trim());
  else await SecureStore.deleteItemAsync(KEY);
}

export async function getChatModel(): Promise<string> {
  return (await SecureStore.getItemAsync(MODEL)) || DEFAULT_CHAT_MODEL;
}

export async function setChatModel(m: string): Promise<void> {
  if (m.trim()) await SecureStore.setItemAsync(MODEL, m.trim());
  else await SecureStore.deleteItemAsync(MODEL);
}

export async function getThemePref(): Promise<ThemePref> {
  const v = await SecureStore.getItemAsync(THEME);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export async function setThemePref(p: ThemePref): Promise<void> {
  await SecureStore.setItemAsync(THEME, p);
}

export async function testApiKey(k: string): Promise<{ ok: true } | { ok: false; reason: AiErrorKind }> {
  try {
    await openaiFetch(fetch, k.trim(), '/v1/models', { method: 'GET' });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof AiError ? e.kind : 'network' };
  }
}
