import { useState } from 'react';
import { DEFAULT_PROXY_URL } from '../services/apiService';

const STORAGE_KEY = 'signal.settings';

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

    // The relay endpoint is build-time configuration and is not editable in the
    // UI. Ignore any value a previous version stored (for example a local
    // `wrangler dev` relay on :8787) so a deployed build never calls a
    // visitor's machine because of stale localStorage.
    merged.proxyUrl = DEFAULT_PROXY_URL;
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
