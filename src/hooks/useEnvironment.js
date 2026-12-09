import { useState } from 'react';

const STORAGE_KEY = 'envVars';
const EMPTY_ENV = [{ key: '', value: '' }];
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const loadEnvironment = () => {
  if (typeof window === 'undefined') return EMPTY_ENV;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return EMPTY_ENV;
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((item) => ({ key: item.key || '', value: item.value || '' }));
    }
  } catch {
    // Ignore corrupt environment storage.
  }
  return EMPTY_ENV;
};

export const useEnvironment = () => {
  const [envVars, setEnvVars] = useState(loadEnvironment);

  const persist = (next) => {
    setEnvVars(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  const addEnvVar = () => {
    persist([...envVars, { key: '', value: '' }]);
  };

  const updateEnvVar = (index, field, value) => {
    const next = envVars.map((env, envIndex) =>
      envIndex === index ? { ...env, [field]: value } : env
    );
    persist(next);
  };

  const removeEnvVar = (index) => {
    const next = envVars.filter((_, envIndex) => envIndex !== index);
    persist(next.length > 0 ? next : [{ key: '', value: '' }]);
  };

  const replaceEnvVars = (text = '') => {
    let result = String(text ?? '');
    envVars.forEach(({ key, value }) => {
      if (!key) return;
      // Use a function replacer so `$&`, `$1`, etc. inside a variable value are
      // treated as literal text instead of replacement patterns.
      result = result.replace(
        new RegExp(`\\{\\{\\s*${escapeRegExp(key)}\\s*\\}\\}`, 'g'),
        () => value
      );
    });
    return result;
  };

  return {
    envVars,
    activeCount: envVars.filter((env) => env.key.trim()).length,
    addEnvVar,
    updateEnvVar,
    removeEnvVar,
    replaceEnvVars,
  };
};
