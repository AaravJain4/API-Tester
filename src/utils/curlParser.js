/**
 * cURL parsing utilities.
 *
 * Handles commands copied from bash, PowerShell and Windows cmd. In particular it
 * normalises line continuations that browsers silently collapse when text is
 * pasted into a single-line input (`^`, `` ` `` and `\` can otherwise survive as
 * literal tokens and end up inside the URL).
 */

const CURL_PREFIX = /^(?:(?:PS\s+[^>\r\n]*>|[A-Za-z]:\\[^>\r\n]*>|[$#>])\s*)?curl(?:\.exe)?(?:\s|$)/i;

export const isCurlCommand = (input) => {
  if (!input || typeof input !== 'string') return false;
  return CURL_PREFIX.test(input.trim());
};

const stripOuterQuotes = (value = '') =>
  value.replace(/^(['"])([\s\S]*)\1$/, '$2').trim();

const normalizeSmartQuotes = (value) =>
  value.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");

/**
 * Turn the many continuation styles into plain spaces and remove the caret
 * debris that is left behind when newlines are stripped by an <input>.
 */
export const normalizeCurlInput = (input) => {
  let clean = normalizeSmartQuotes(String(input || '')).replace(/\r\n?/g, '\n');

  // Explicit line continuations, including any whitespace before the newline.
  clean = clean.replace(/\\[ \t]*\n/g, ' ');
  clean = clean.replace(/`[ \t]*\n/g, ' ');
  clean = clean.replace(/\^[ \t]*\n/g, ' ');

  // cmd.exe removes the newline when a command is pasted into a one-line
  // input, leaving its `^` escape characters behind. Chrome's "Copy as cURL
  // (cmd)" output escapes quotes as `^"`, parentheses as `^(...^)` and inner
  // quotes as `^\^"`, so a stray caret tends to end up glued to the closing
  // quote (`.../^"`) and gets URL-encoded as %5E.
  //
  // Detect that style, protect real `^^` (a literal caret), then drop every
  // remaining caret so the paired quote/paren is left for the tokenizer.
  const isCmdEscaped =
    /(^|\s)\^"/.test(clean) || /\^\\\^"/.test(clean) || /\^\^/.test(clean);

  if (isCmdEscaped) {
    const literalCaret = '\u0000CARET\u0000';
    clean = clean.split('^^').join(literalCaret);
    clean = clean.replace(/\^/g, '');
    clean = clean.split(literalCaret).join('^');
  } else {
    clean = clean.replace(/(^|\s)\^+(?=\S)/g, '$1');
    clean = clean.replace(/(^|\s)\^(?=\s|$)/g, '$1');
    clean = clean.replace(/\^(?=\s+-{1,2})/g, '');
    clean = clean.replace(/\^\s*$/g, '');
  }

  // Orphaned PowerShell backticks.
  clean = clean.replace(/(^|\s)`(?=\s|$)/g, '$1');
  clean = clean.replace(/`\s*$/g, '');

  // PowerShell / cmd prompts.
  clean = clean.replace(/^(?:PS\s+[^>\r\n]*>|[A-Za-z]:\\[^>\r\n]*>|[$#>])\s*/i, '');
  clean = clean.replace(/^curl(?:\.exe)?\s+/i, '');

  return clean.replace(/[ \t]+/g, ' ').trim();
};

const tokenize = (input) => {
  const tokens = [];
  let current = '';
  let quote = null;
  let escaped = false;
  let started = false;

  const push = () => {
    if (started) {
      tokens.push(current);
      current = '';
      started = false;
    }
  };

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];

    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }

    if (quote) {
      // Inside quotes, a backslash escapes the active quote (and another
      // backslash). This is how Windows DevTools emits JSON payloads:
      //   --data-raw "{\"name\":\"Ada\"}"
      // Other backslashes are preserved so Windows paths survive intact.
      if (char === '\\') {
        const next = input[i + 1];
        if (next === quote || next === '\\') {
          current += next;
          i += 1;
          continue;
        }
        current += char;
        continue;
      }

      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }

    if (char === '\\') {
      const next = input[i + 1];
      // Only treat the backslash as an escape when it escapes something that
      // matters to the tokenizer. Windows paths (C:\path\file) keep their
      // separators intact.
      if (next === undefined || /[\s'"\\]/.test(next)) {
        escaped = true;
        started = true;
        continue;
      }

      current += char;
      started = true;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }

    if (/\s/.test(char)) {
      push();
      continue;
    }

    current += char;
    started = true;
  }

  if (escaped) current += '\\';
  push();

  return tokens;
};

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
};

const parseHeader = (headerString) => {
  const separator = headerString.indexOf(':');
  if (separator === -1) return null;

  return {
    key: headerString.slice(0, separator).trim(),
    value: headerString.slice(separator + 1).trim(),
  };
};

const decodeBasicAuth = (value) => {
  try {
    const decoded = atob(value.trim());
    const separator = decoded.indexOf(':');
    return {
      username: separator === -1 ? decoded : decoded.slice(0, separator),
      password: separator === -1 ? '' : decoded.slice(separator + 1),
    };
  } catch {
    return { username: value.trim(), password: '' };
  }
};

const splitUrl = (rawUrl) => {
  const url = stripOuterQuotes(rawUrl).replace(/^`|`$/g, '');
  const params = [];

  if (!url) {
    return { baseUrl: '', params };
  }

  const hasProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
  const candidate = hasProtocol ? url : `http://${url}`;
  let parsed = null;

  try {
    parsed = new URL(candidate);
  } catch {
    parsed = null;
  }

  if (parsed) {
    parsed.searchParams.forEach((value, key) => {
      params.push({ key, value, enabled: true });
    });

    const hashless = hasProtocol
      ? `${parsed.origin}${parsed.pathname}${parsed.search}`
      : url;

    // Strip the query string from the base URL; the params editor owns it.
    const queryIndex = hashless.indexOf('?');
    const baseUrl = queryIndex === -1 ? hashless : hashless.slice(0, queryIndex);

    return { baseUrl, params };
  }

  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) {
    return { baseUrl: url, params };
  }

  const search = url.slice(queryIndex + 1).split('#')[0];
  search.split('&').forEach((pair) => {
    if (!pair) return;
    const separator = pair.indexOf('=');
    params.push({
      key: safeDecode(separator === -1 ? pair : pair.slice(0, separator)),
      value: safeDecode(separator === -1 ? '' : pair.slice(separator + 1)),
      enabled: true,
    });
  });

  return { baseUrl: url.slice(0, queryIndex), params };
};

const FLAGS_WITH_VALUE = new Set([
  '--request',
  '--header',
  '--data',
  '--data-raw',
  '--data-binary',
  '--data-ascii',
  '--data-urlencode',
  '--json',
  '--form',
  '--form-string',
  '--user',
  '--user-agent',
  '--referer',
  '--cookie',
  '--cookie-jar',
  '--url',
  '--max-time',
  '--connect-timeout',
  '--retry',
  '--output',
  '--write-out',
  '--proxy',
  '--proxy-user',
  '--cert',
  '--key',
  '--cacert',
  '--resolve',
  '--connect-to',
  '--request-target',
  '--upload-file',
  '--limit-rate',
  '--interface',
  '--ciphers',
  '--tlsv1.2',
]);

export const parseCurl = (curlString) => {
  if (!isCurlCommand(curlString)) return null;

  const clean = normalizeCurlInput(curlString);
  const tokens = tokenize(clean);

  let method = null;
  let url = '';
  let isJsonExplicit = false;
  let isFormExplicit = false;
  let sendDataAsQuery = false;
  const headers = [];
  const formParams = [];
  const dataParts = [];

  const auth = {
    authType: 'none',
    bearerToken: '',
    basicUsername: '',
    basicPassword: '',
    apiKeyHeader: 'X-API-Key',
    apiKeyValue: '',
  };

  for (let i = 0; i < tokens.length; i += 1) {
    let token = tokens[i];
    let inlineValue = null;

    if (token.startsWith('--')) {
      const equalsIndex = token.indexOf('=');
      if (equalsIndex > 2) {
        inlineValue = token.slice(equalsIndex + 1);
        token = token.slice(0, equalsIndex);
      }
    }

    // Support attached short values such as -XPOST or -H'X: y'.
    if (!inlineValue && token.length > 2 && token[0] === '-' && token[1] !== '-') {
      const short = token.slice(0, 2);
      if (['-X', '-H', '-d', '-F', '-u', '-A', '-e', '-b', '-m', '-o', '-w', '-T'].includes(short)) {
        inlineValue = token.slice(2);
        token = short;
      }
    }

    const takeValue = (fallback = '') => {
      if (inlineValue !== null) return inlineValue;
      if (i + 1 < tokens.length) {
        i += 1;
        return tokens[i];
      }
      return fallback;
    };

    switch (token) {
      case '-X':
      case '--request':
        method = takeValue(method || '').toUpperCase();
        break;

      case '-H':
      case '--header': {
        const parsedHeader = parseHeader(takeValue());
        if (!parsedHeader || !parsedHeader.key) break;

        const lowerKey = parsedHeader.key.toLowerCase();
        if (['content-length', 'host', 'connection'].includes(lowerKey)) break;

        if (lowerKey === 'authorization') {
          const value = parsedHeader.value;
          if (/^bearer\s+/i.test(value)) {
            auth.authType = 'bearer';
            auth.bearerToken = value.replace(/^bearer\s+/i, '').trim();
          } else if (/^basic\s+/i.test(value)) {
            const decoded = decodeBasicAuth(value.replace(/^basic\s+/i, ''));
            auth.authType = 'basic';
            auth.basicUsername = decoded.username;
            auth.basicPassword = decoded.password;
          } else {
            headers.push({ ...parsedHeader, enabled: true });
          }
        } else {
          headers.push({ ...parsedHeader, enabled: true });
        }
        break;
      }

      case '-A':
      case '--user-agent':
        headers.push({ key: 'User-Agent', value: takeValue(), enabled: true });
        break;

      case '-e':
      case '--referer':
        headers.push({ key: 'Referer', value: takeValue(), enabled: true });
        break;

      case '-b':
      case '--cookie':
        headers.push({ key: 'Cookie', value: takeValue(), enabled: true });
        break;

      case '-u':
      case '--user': {
        const credentials = takeValue();
        const separator = credentials.indexOf(':');
        auth.authType = 'basic';
        auth.basicUsername = separator === -1 ? credentials : credentials.slice(0, separator);
        auth.basicPassword = separator === -1 ? '' : credentials.slice(separator + 1);
        break;
      }

      case '-d':
      case '--data':
      case '--data-raw':
      case '--data-binary':
      case '--data-ascii':
      case '--data-urlencode':
        dataParts.push(takeValue());
        break;

      case '--json':
        dataParts.push(takeValue());
        isJsonExplicit = true;
        break;

      case '-F':
      case '--form':
      case '--form-string': {
        isFormExplicit = true;
        const formString = takeValue();
        const separator = formString.indexOf('=');

        if (separator === -1) {
          formParams.push({ key: formString, value: '', type: 'text', file: null, enabled: true });
        } else {
          const key = formString.slice(0, separator).trim();
          const value = formString.slice(separator + 1).trim();
          if (value.startsWith('@')) {
            formParams.push({ key, value: '', type: 'file', file: null, enabled: true });
          } else {
            formParams.push({
              key,
              value: value.replace(/^["']|["']$/g, ''),
              type: 'text',
              file: null,
              enabled: true,
            });
          }
        }
        break;
      }

      case '-I':
      case '--head':
        method = 'HEAD';
        break;

      case '-G':
      case '--get':
        sendDataAsQuery = true;
        if (!method) method = 'GET';
        break;

      case '--url':
        url = takeValue();
        break;

      case '--compressed':
      case '-L':
      case '--location':
      case '-k':
      case '--insecure':
      case '-s':
      case '--silent':
      case '-S':
      case '--show-error':
      case '-v':
      case '--verbose':
      case '-i':
      case '--include':
        break;

      default:
        if (token.startsWith('--')) {
          if (FLAGS_WITH_VALUE.has(token)) {
            takeValue();
          }
          break;
        }

        if (token.startsWith('-')) {
          if (FLAGS_WITH_VALUE.has(token)) {
            takeValue();
          }
          break;
        }

        if (!url) {
          url = token;
        }
    }
  }

  const { baseUrl, params } = splitUrl(url);

  // -G turns the data payload into query parameters.
  if (sendDataAsQuery && dataParts.length > 0) {
    dataParts.join('&').split('&').forEach((pair) => {
      if (!pair) return;
      const separator = pair.indexOf('=');
      params.push({
        key: safeDecode(separator === -1 ? pair : pair.slice(0, separator)),
        value: safeDecode(separator === -1 ? '' : pair.slice(separator + 1)),
        enabled: true,
      });
    });
    dataParts.length = 0;
  }

  let body = '';
  let bodyType = 'json';

  if (isFormExplicit || formParams.length > 0) {
    bodyType = 'form';
  } else if (dataParts.length > 0) {
    body = dataParts.join('&');
    const contentTypeHeader = headers.find((header) => header.key.toLowerCase() === 'content-type');
    const contentType = contentTypeHeader ? contentTypeHeader.value.toLowerCase() : '';

    if (isJsonExplicit || contentType.includes('application/json')) {
      bodyType = 'json';
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      bodyType = 'raw';
    } else {
      try {
        JSON.parse(body);
        bodyType = 'json';
      } catch {
        bodyType = 'raw';
      }
    }
  } else {
    bodyType = 'json';
  }

  if (isJsonExplicit) {
    const hasContentType = headers.some((header) => header.key.toLowerCase() === 'content-type');
    const hasAccept = headers.some((header) => header.key.toLowerCase() === 'accept');
    if (!hasContentType) headers.push({ key: 'Content-Type', value: 'application/json', enabled: true });
    if (!hasAccept) headers.push({ key: 'Accept', value: 'application/json', enabled: true });
  }

  if (!method) {
    method = dataParts.length > 0 || formParams.length > 0 || isFormExplicit ? 'POST' : 'GET';
  }

  if (bodyType === 'json' && body) {
    try {
      body = JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      // Keep invalid JSON intact so the user can fix it in the editor.
    }
  }

  if (params.length === 0) params.push({ key: '', value: '', enabled: true });
  if (headers.length === 0) headers.push({ key: '', value: '', enabled: true });
  if (formParams.length === 0) {
    formParams.push({ key: '', value: '', type: 'text', file: null, enabled: true });
  }

  return {
    method,
    url: baseUrl,
    params,
    headers,
    body,
    bodyType,
    formParams,
    auth,
  };
};
