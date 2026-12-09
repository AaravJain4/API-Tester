import { useState } from 'react';

export const buildAuthHeaders = (auth = {}, replaceEnvVars = (value) => value) => {
  const authHeaders = {};
  const {
    authType = 'none',
    bearerToken = '',
    basicUsername = '',
    basicPassword = '',
    apiKeyHeader = 'X-API-Key',
    apiKeyValue = '',
  } = auth;

  if (authType === 'bearer' && bearerToken) {
    authHeaders.Authorization = `Bearer ${replaceEnvVars(bearerToken)}`;
  } else if (authType === 'basic' && (basicUsername || basicPassword)) {
    try {
      authHeaders.Authorization = `Basic ${btoa(`${basicUsername}:${basicPassword}`)}`;
    } catch {
      // btoa cannot handle non-latin1 characters; leave auth unset.
    }
  } else if (authType === 'apikey' && apiKeyHeader && apiKeyValue) {
    authHeaders[apiKeyHeader] = replaceEnvVars(apiKeyValue);
  }

  return authHeaders;
};

export const useAuth = () => {
  const [authType, setAuthType] = useState('none');
  const [bearerToken, setBearerToken] = useState('');
  const [basicUsername, setBasicUsername] = useState('');
  const [basicPassword, setBasicPassword] = useState('');
  const [apiKeyHeader, setApiKeyHeader] = useState('X-API-Key');
  const [apiKeyValue, setApiKeyValue] = useState('');

  const getAuthHeaders = (replaceEnvVars = (value) => value) =>
    buildAuthHeaders(
      { authType, bearerToken, basicUsername, basicPassword, apiKeyHeader, apiKeyValue },
      replaceEnvVars
    );

  const resetAuth = () => {
    setAuthType('none');
    setBearerToken('');
    setBasicUsername('');
    setBasicPassword('');
    setApiKeyHeader('X-API-Key');
    setApiKeyValue('');
  };

  const loadAuth = (auth = {}) => {
    setAuthType(auth.authType || 'none');
    setBearerToken(auth.bearerToken || '');
    setBasicUsername(auth.basicUsername || '');
    setBasicPassword(auth.basicPassword || '');
    setApiKeyHeader(auth.apiKeyHeader || 'X-API-Key');
    setApiKeyValue(auth.apiKeyValue || '');
  };

  const getAuthData = () => ({
    authType,
    bearerToken,
    basicUsername,
    basicPassword,
    apiKeyHeader,
    apiKeyValue,
  });

  return {
    authType,
    setAuthType,
    bearerToken,
    setBearerToken,
    basicUsername,
    setBasicUsername,
    basicPassword,
    setBasicPassword,
    apiKeyHeader,
    setApiKeyHeader,
    apiKeyValue,
    setApiKeyValue,
    getAuthHeaders,
    resetAuth,
    loadAuth,
    getAuthData,
  };
};
