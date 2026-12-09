const hasHeader = (headers, name) =>
  Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());

const shellQuote = (value) => `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;

const phpQuote = (value) =>
  `'${String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

const isJson = (value) => {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
};

const headerEntries = (headers) => Object.entries(headers);

export const generateCode = ({
  method,
  url,
  headers = [],
  body = '',
  bodyType = 'json',
  formParams = [],
  authHeaders = {},
  replaceEnvVars = (value) => value,
  language = 'curl',
}) => {
  const allHeaders = {};

  Object.entries(authHeaders || {}).forEach(([key, value]) => {
    if (value) allHeaders[key] = replaceEnvVars(String(value));
  });

  headers
    .filter((header) => header.enabled && header.key.trim())
    .forEach((header) => {
      allHeaders[header.key.trim()] = replaceEnvVars(String(header.value ?? ''));
    });

  const methodHasBody = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const resolvedBody = replaceEnvVars(String(body ?? ''));
  const hasBody = methodHasBody && resolvedBody.trim() !== '' && (bodyType === 'json' || bodyType === 'raw');
  const enabledFormParams = (formParams || []).filter((param) => param.enabled && param.key);
  const hasFormBody = methodHasBody && bodyType === 'form' && enabledFormParams.length > 0;

  if ((hasBody || hasFormBody) && !hasHeader(allHeaders, 'content-type')) {
    allHeaders['Content-Type'] =
      bodyType === 'form'
        ? 'multipart/form-data'
        : bodyType === 'json'
          ? 'application/json'
          : 'text/plain';
  }

  switch (language) {
    case 'curl': {
      const lines = [`curl --request ${method} ${shellQuote(url)}`];

      headerEntries(allHeaders).forEach(([key, value]) => {
        lines.push(`  --header ${shellQuote(`${key}: ${value}`)}`);
      });

      if (hasBody) {
        lines.push(`  --data-raw ${shellQuote(resolvedBody)}`);
      }

      if (hasFormBody) {
        enabledFormParams.forEach((param) => {
          if (param.type === 'file') {
            lines.push(`  --form ${shellQuote(`${param.key}=@/path/to/file`)}`);
          } else {
            lines.push(
              `  --form-string ${shellQuote(`${param.key}=${replaceEnvVars(String(param.value ?? ''))}`)}`
            );
          }
        });
      }

      return lines.join(' \\\n');
    }

    case 'javascript': {
      const lines = ['const response = await fetch(' + JSON.stringify(url) + ', {'];
      lines.push(`  method: ${JSON.stringify(method)},`);

      if (Object.keys(allHeaders).length > 0) {
        lines.push('  headers: {');
        headerEntries(allHeaders).forEach(([key, value]) => {
          lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
        });
        lines.push('  },');
      }

      if (hasBody) {
        lines.push(`  body: ${JSON.stringify(resolvedBody)},`);
      } else if (hasFormBody) {
        lines.push('  body: formData, // build a FormData instance with the fields below,');
      }

      lines.push('});');
      lines.push('');
      lines.push('const data = await response.json();');
      lines.push('console.log(data);');

      if (hasFormBody) {
        const formLines = ['const formData = new FormData();'];
        enabledFormParams.forEach((param) => {
          if (param.type === 'file') {
            formLines.push(`formData.append(${JSON.stringify(param.key)}, fileInput.files[0]);`);
          } else {
            formLines.push(
              `formData.append(${JSON.stringify(param.key)}, ${JSON.stringify(
                replaceEnvVars(String(param.value ?? ''))
              )});`
            );
          }
        });
        return `${formLines.join('\n')}\n\n${lines.join('\n')}`;
      }

      return lines.join('\n');
    }

    case 'python': {
      const usesJson = hasBody && bodyType === 'json' && isJson(resolvedBody);
      const lines = ['import requests'];
      if (usesJson) lines.push('import json');
      if (hasFormBody) lines.push('');

      lines.push('');
      lines.push(`url = ${JSON.stringify(url)}`);

      if (Object.keys(allHeaders).length > 0) {
        lines.push('');
        lines.push('headers = {');
        headerEntries(allHeaders).forEach(([key, value]) => {
          lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
        });
        lines.push('}');
      }

      if (hasBody) {
        lines.push('');
        if (usesJson) {
          lines.push(`data = json.loads(${JSON.stringify(resolvedBody)})`);
        } else {
          lines.push(`data = ${JSON.stringify(resolvedBody)}`);
        }
      }

      if (hasFormBody) {
        lines.push('');
        lines.push('files = {');
        enabledFormParams.forEach((param) => {
          if (param.type === 'file') {
            lines.push(`    ${JSON.stringify(param.key)}: open('path/to/file', 'rb'),`);
          } else {
            lines.push(
              `    ${JSON.stringify(param.key)}: (None, ${JSON.stringify(
                replaceEnvVars(String(param.value ?? ''))
              )}),`
            );
          }
        });
        lines.push('}');
      }

      lines.push('');
      let call = `response = requests.${method.toLowerCase()}(url`;
      if (Object.keys(allHeaders).length > 0) call += ', headers=headers';
      if (hasBody) call += usesJson ? ', json=data' : ', data=data';
      if (hasFormBody) call += ', files=files';
      call += ')';
      lines.push(call);
      lines.push('print(response.status_code)');
      lines.push('print(response.text)');

      return lines.join('\n');
    }

    case 'nodejs': {
      const lines = ["import axios from 'axios';", ''];

      if (hasFormBody) {
        lines.push("import FormData from 'form-data';");
        lines.push("import fs from 'node:fs';");
        lines.push('');
      }

      lines.push('const response = await axios({');
      lines.push(`  method: ${JSON.stringify(method.toLowerCase())},`);
      lines.push(`  url: ${JSON.stringify(url)},`);

      if (Object.keys(allHeaders).length > 0) {
        lines.push('  headers: {');
        headerEntries(allHeaders).forEach(([key, value]) => {
          lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
        });
        lines.push('  },');
      }

      if (hasBody) {
        lines.push(`  data: ${JSON.stringify(resolvedBody)},`);
      } else if (hasFormBody) {
        lines.push('  data: formData,');
      }

      lines.push('});');
      lines.push('');
      lines.push('console.log(response.data);');

      if (hasFormBody) {
        const formLines = ['const formData = new FormData();'];
        enabledFormParams.forEach((param) => {
          if (param.type === 'file') {
            formLines.push(`formData.append(${JSON.stringify(param.key)}, fs.createReadStream('path/to/file'));`);
          } else {
            formLines.push(
              `formData.append(${JSON.stringify(param.key)}, ${JSON.stringify(
                replaceEnvVars(String(param.value ?? ''))
              )});`
            );
          }
        });
        return `${formLines.join('\n')}\n\n${lines.join('\n')}`;
      }

      return lines.join('\n');
    }

    case 'php': {
      const lines = ['<?php', '', `$url = ${phpQuote(url)};`, '$ch = curl_init($url);', ''];
      lines.push(`curl_setopt($ch, CURLOPT_CUSTOMREQUEST, ${phpQuote(method)});`);
      lines.push('curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);');

      if (Object.keys(allHeaders).length > 0) {
        lines.push('');
        lines.push('$headers = [');
        headerEntries(allHeaders).forEach(([key, value]) => {
          lines.push(`    ${phpQuote(`${key}: ${value}`)},`);
        });
        lines.push('];');
        lines.push('curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);');
      }

      if (hasBody) {
        lines.push('');
        lines.push(`$body = ${phpQuote(resolvedBody)};`);
        lines.push('curl_setopt($ch, CURLOPT_POSTFIELDS, $body);');
      } else if (hasFormBody) {
        lines.push('');
        lines.push('$fields = [');
        enabledFormParams.forEach((param) => {
          if (param.type === 'file') {
            lines.push(`    ${phpQuote(param.key)} => new CURLFile('path/to/file'),`);
          } else {
            lines.push(
              `    ${phpQuote(param.key)} => ${phpQuote(replaceEnvVars(String(param.value ?? '')))},`
            );
          }
        });
        lines.push('];');
        lines.push('curl_setopt($ch, CURLOPT_POSTFIELDS, $fields);');
      }

      lines.push('');
      lines.push('$response = curl_exec($ch);');
      lines.push('$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);');
      lines.push('curl_close($ch);');
      lines.push('');
      lines.push('echo $status . PHP_EOL . $response;');

      return lines.join('\n');
    }

    default:
      return 'Select a language to generate code.';
  }
};
