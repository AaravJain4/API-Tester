import { useState } from 'react';
import { DEFAULT_PROXY_URL } from '../services/apiService';
import { normalizeProxyUrl } from '../utils/helpers';

const STORAGE_KEY = 'signal.settings';

const DEFAULTS = {
  proxyUrl: DEFAULT_PROXY_URL,
  useProxy: true,
  followRedirects: true,
  fallbackToDirect: true,
};

const loadSettings = () => {
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return DEFAULTS;
    const parsed = JSON.parse(saved);
    const merged = { ...DEFAULTS, ...parsed };
    if (typeof merged.proxyUrl === 'string' && merged.proxyUrl.trim()) {
      merged.proxyUrl = normalizeProxyUrl(merged.proxyUrl);
    }
    return merged;
  } catch {
    // Ignore corrupt settings storage.
    return DEFAULTS;
  }
};

export const useSettings = () => {
  const [settings, setSettings] = useState(loadSettings);

  const updateSetting = (key, value) => {
    setSettings((previous) => {
      const next = { ...previous, [key]: value };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const resetSettings = () => {
    setSettings(DEFAULTS);
    localStorage.removeItem(STORAGE_KEY);
  };

  return {
    settings,
    updateSetting,
    resetSettings,
  };
};
