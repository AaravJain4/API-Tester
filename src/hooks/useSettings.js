import { useState } from 'react';
import { DEFAULT_PROXY_URL } from '../services/apiService';
import { normalizeProxyUrl } from '../utils/helpers';

const STORAGE_KEY = 'signal.settings';

// Older builds shipped with the local worker as the implicit default. Now that
// routing is automatic, replace that stale value with the build-time endpoint
// instead of silently pointing every user at localhost.
const LEGACY_LOCAL_PROXIES = new Set([
  'http://127.0.0.1:8787/proxy',
  'http://localhost:8787/proxy',
]);

const DEFAULTS = {
  proxyUrl: DEFAULT_PROXY_URL,
  followRedirects: true,
  ignoreSslErrors: true,
};

const loadSettings = () => {
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return DEFAULTS;
    const parsed = JSON.parse(saved);
    const merged = { ...DEFAULTS, ...parsed };

    // Routing is automatic now, so drop the old manual toggles if a previous
    // version persisted them.
    delete merged.useProxy;
    delete merged.fallbackToDirect;

    merged.proxyUrl = normalizeProxyUrl(merged.proxyUrl) || DEFAULT_PROXY_URL;
    if (LEGACY_LOCAL_PROXIES.has(merged.proxyUrl)) {
      merged.proxyUrl = DEFAULT_PROXY_URL;
    }
    merged.ignoreSslErrors = merged.ignoreSslErrors !== false;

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
