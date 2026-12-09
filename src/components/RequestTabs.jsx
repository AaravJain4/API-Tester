import { useState } from 'react';
import Icon from './Icon';
import { CODE_LANGUAGES } from '../utils/constants';
import { copyText, getMethodClass } from '../utils/helpers';
import './RequestTabs.css';

const emptyRow = () => ({ key: '', value: '', enabled: true });
const emptyFormRow = () => ({ key: '', value: '', type: 'text', file: null, enabled: true });

const CopyButton = ({ value, label = 'Copy', className = 'btn btn-secondary btn-sm', onNotify = () => {} }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyText(value);
    if (!ok) {
      onNotify('Clipboard access was blocked by the browser', 'error');
      return;
    }
    setCopied(true);
    onNotify('Copied to clipboard', 'success');
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <button type="button" className={className} onClick={handleCopy}>
      <Icon name={copied ? 'check' : 'copy'} size={14} />
      {copied ? 'Copied' : label}
    </button>
  );
};

const KeyValueEditor = ({
  rows,
  onUpdate,
  onRemove,
  onAdd,
  onReplace,
  keyPlaceholder = 'Key',
  valuePlaceholder = 'Value',
  addLabel = 'Add row',
  formMode = false,
  onNotify = () => {},
}) => {
  const [bulk, setBulk] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const factory = formMode ? emptyFormRow : emptyRow;
  const enabledCount = rows.filter((row) => row.enabled && row.key.trim()).length;

  const startBulk = () => {
    setBulkText(
      rows
        .filter((row) => row.key || row.value)
        .map((row) => `${row.key}=${row.value}`)
        .join('\n')
    );
    setBulk(true);
  };

  const applyBulk = () => {
    const parsed = bulkText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => {
        const separator = line.indexOf('=');
        return {
          ...factory(),
          key: separator === -1 ? line : line.slice(0, separator).trim(),
          value: separator === -1 ? '' : line.slice(separator + 1),
          enabled: true,
        };
      });

    onReplace(parsed.length > 0 ? parsed : [factory()]);
    setBulk(false);
    onNotify(`${parsed.length} row${parsed.length === 1 ? '' : 's'} applied`, 'success');
  };

  if (bulk) {
    return (
      <div className="kv-editor">
        <div className="kv-toolbar">
          <span className="eyebrow">BULK EDIT</span>
          <div className="kv-toolbar-actions">
            <button type="button" className="mini-btn" onClick={() => setBulk(false)}>
              <Icon name="x" size={13} /> Cancel
            </button>
            <button type="button" className="mini-btn is-accent" onClick={applyBulk}>
              <Icon name="check" size={13} /> Apply
            </button>
          </div>
        </div>
        <textarea
          className="textarea code-area bulk-editor"
          value={bulkText}
          onChange={(event) => setBulkText(event.target.value)}
          placeholder={`key=value\n# comments are ignored\nAuthorization=Bearer {{token}}`}
          spellCheck={false}
        />
        <p className="kv-hint">One `key=value` pair per line. Lines starting with # are ignored.</p>
      </div>
    );
  }

  return (
    <div className="kv-editor">
      <div className="kv-toolbar">
        <span className="eyebrow">
          {enabledCount} ACTIVE / {rows.length} ROWS
        </span>
        <div className="kv-toolbar-actions">
          <button type="button" className="mini-btn" onClick={startBulk}>
            <Icon name="format" size={13} /> Bulk edit
          </button>
          <button type="button" className="mini-btn is-accent" onClick={onAdd}>
            <Icon name="plus" size={13} /> {addLabel}
          </button>
        </div>
      </div>

      <div className="kv-list">
        {rows.map((row, index) => (
          <div key={index} className={`kv-row ${row.enabled ? '' : 'is-disabled'} ${formMode ? 'is-form' : ''}`}>
            <label className="check">
              <input
                type="checkbox"
                checked={row.enabled}
                onChange={(event) => onUpdate(index, 'enabled', event.target.checked)}
              />
              <span className="check-box" />
            </label>

            <input
              className="input kv-key"
              value={row.key}
              placeholder={keyPlaceholder}
              onChange={(event) => onUpdate(index, 'key', event.target.value)}
              spellCheck={false}
            />

            {formMode && (
              <select
                className="select kv-type"
                value={row.type || 'text'}
                onChange={(event) => onUpdate(index, 'type', event.target.value)}
              >
                <option value="text">text</option>
                <option value="file">file</option>
              </select>
            )}

            {formMode && row.type === 'file' ? (
              <label className="file-pick">
                <input
                  type="file"
                  onChange={(event) => onUpdate(index, 'file', event.target.files?.[0] || null)}
                />
                <Icon name="upload" size={14} />
                <span>{row.file?.name || 'Choose file'}</span>
              </label>
            ) : (
              <input
                className="input kv-value"
                value={row.value}
                placeholder={valuePlaceholder}
                onChange={(event) => onUpdate(index, 'value', event.target.value)}
                spellCheck={false}
              />
            )}

            <button
              type="button"
              className="icon-btn kv-remove"
              onClick={() => onRemove(index)}
              title="Remove row"
              aria-label="Remove row"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

const Segmented = ({ options, value, onChange, className = '' }) => (
  <div className={`segmented ${className}`}>
    {options.map((option) => (
      <button
        type="button"
        key={option.value}
        className={`segment ${value === option.value ? 'is-active' : ''}`}
        onClick={() => onChange(option.value)}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const HEADER_PRESETS = [
  { key: 'Accept', value: 'application/json' },
  { key: 'Content-Type', value: 'application/json' },
  { key: 'Authorization', value: 'Bearer {{token}}' },
  { key: 'User-Agent', value: 'Signal/2.0' },
  { key: 'X-API-Key', value: '{{apiKey}}' },
  { key: 'Cache-Control', value: 'no-cache' },
];

const REQUEST_SNIPPETS = [
  "const token = '…';",
  "console.log(request.url);",
];

const TEST_SNIPPETS = [
  "expect(response.status).toBe(200);",
  "expect(response.body).toContain('id');",
  "expect(response.duration).toBeLessThan(1000);",
  "expect(response.headers['content-type']).toContain('json');",
];

const RequestTabs = ({
  activeTab,
  request,
  auth,
  preRequestScript,
  setPreRequestScript,
  testScript,
  setTestScript,
  codeLanguage,
  setCodeLanguage,
  generatedCode,
  onNotify = () => {},
}) => {
  const [formatNote, setFormatNote] = useState('');
  const bodyCapable = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);

  const addHeaderPreset = (presetKey) => {
    const preset = HEADER_PRESETS.find((item) => item.key === presetKey);
    if (!preset) return;

    request.setHeaders((previous) => {
      const next = previous.filter((row) => row.key.trim() || row.value.trim());
      next.push({ ...preset, enabled: true });
      next.push(emptyRow());
      return next;
    });
    onNotify(`${preset.key} header added`, 'success');
  };

  const formatBody = () => {
    if (!request.body.trim()) return;
    try {
      const formatted = JSON.stringify(JSON.parse(request.body), null, 2);
      request.setBody(formatted);
      setFormatNote('Formatted');
      setTimeout(() => setFormatNote(''), 1800);
    } catch (error) {
      setFormatNote('Invalid JSON');
      onNotify(`JSON error: ${error.message}`, 'error');
      setTimeout(() => setFormatNote(''), 2600);
    }
  };

  const insertSnippet = (snippet, current, setter) => {
    const next = current.trim() ? `${current.replace(/\s+$/, '')}\n${snippet}` : snippet;
    setter(next);
  };

  const authHeaderPreview = (() => {
    if (auth.authType === 'bearer') return `Authorization: Bearer ${auth.bearerToken || '…'}`;
    if (auth.authType === 'basic') return 'Authorization: Basic ••••••';
    if (auth.authType === 'apikey') return `${auth.apiKeyHeader || 'X-API-Key'}: ${auth.apiKeyValue || '…'}`;
    return 'No authorization header is added.';
  })();

  return (
    <div className="tab-content">
      {activeTab === 'params' && (
        <div className="pane-stack">
          <div className="pane-intro">
            <div>
              <span className="eyebrow">QUERY STRING</span>
              <p>Enabled rows are URL-encoded and appended when you run the request.</p>
            </div>
            <span className="mini-readout">{request.params.filter((param) => param.enabled && param.key).length} active</span>
          </div>

          <KeyValueEditor
            rows={request.params}
            onUpdate={request.updateParam}
            onRemove={request.removeParam}
            onAdd={request.addParam}
            onReplace={request.setParams}
            keyPlaceholder="parameter"
            valuePlaceholder="value"
            addLabel="Add parameter"
            onNotify={onNotify}
          />
        </div>
      )}

      {activeTab === 'authorization' && (
        <div className="pane-stack">
          <div className="pane-intro">
            <div>
              <span className="eyebrow">AUTHENTICATION</span>
              <p>Authorization headers are generated automatically when the request runs.</p>
            </div>
          </div>

          <Segmented
            value={auth.authType}
            onChange={auth.setAuthType}
            options={[
              { value: 'none', label: 'None' },
              { value: 'bearer', label: 'Bearer' },
              { value: 'basic', label: 'Basic' },
              { value: 'apikey', label: 'API key' },
            ]}
            className="auth-segmented"
          />

          {auth.authType === 'bearer' && (
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Bearer token</span>
                <input
                  className="input"
                  value={auth.bearerToken}
                  onChange={(event) => auth.setBearerToken(event.target.value)}
                  placeholder="eyJhbGciOi… or {{token}}"
                  spellCheck={false}
                />
              </label>
            </div>
          )}

          {auth.authType === 'basic' && (
            <div className="form-grid two-col">
              <label className="field">
                <span className="field-label">Username</span>
                <input
                  className="input"
                  value={auth.basicUsername}
                  onChange={(event) => auth.setBasicUsername(event.target.value)}
                  placeholder="username"
                  autoComplete="off"
                />
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <input
                  className="input"
                  type="password"
                  value={auth.basicPassword}
                  onChange={(event) => auth.setBasicPassword(event.target.value)}
                  placeholder="password"
                  autoComplete="new-password"
                />
              </label>
            </div>
          )}

          {auth.authType === 'apikey' && (
            <div className="form-grid two-col">
              <label className="field">
                <span className="field-label">Header name</span>
                <input
                  className="input"
                  value={auth.apiKeyHeader}
                  onChange={(event) => auth.setApiKeyHeader(event.target.value)}
                  placeholder="X-API-Key"
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span className="field-label">Key value</span>
                <input
                  className="input"
                  value={auth.apiKeyValue}
                  onChange={(event) => auth.setApiKeyValue(event.target.value)}
                  placeholder="{{apiKey}}"
                  spellCheck={false}
                />
              </label>
            </div>
          )}

          <div className="auth-preview">
            <span className="eyebrow">GENERATED HEADER</span>
            <code>{authHeaderPreview}</code>
          </div>
        </div>
      )}

      {activeTab === 'headers' && (
        <div className="pane-stack">
          <div className="pane-intro">
            <div>
              <span className="eyebrow">REQUEST HEADERS</span>
              <p>Values support environment variables like <code className="inline-code">{'{{token}}'}</code>.</p>
            </div>
            <label className="preset-picker">
              <span className="eyebrow">PRESETS</span>
              <select
                className="select select-sm"
                value=""
                onChange={(event) => {
                  addHeaderPreset(event.target.value);
                  event.target.value = '';
                }}
              >
                <option value="" disabled>Add preset…</option>
                {HEADER_PRESETS.map((preset) => (
                  <option key={preset.key} value={preset.key}>{preset.key}</option>
                ))}
              </select>
            </label>
          </div>

          <KeyValueEditor
            rows={request.headers}
            onUpdate={request.updateHeader}
            onRemove={request.removeHeader}
            onAdd={request.addHeader}
            onReplace={request.setHeaders}
            keyPlaceholder="Header-Name"
            valuePlaceholder="value"
            addLabel="Add header"
            onNotify={onNotify}
          />
        </div>
      )}

      {activeTab === 'body' && (
        <div className="pane-stack">
          <div className="pane-intro">
            <div>
              <span className="eyebrow">REQUEST BODY</span>
              <p>{bodyCapable ? 'Pick a body format and send it with the request.' : 'This method usually has no body.'}</p>
            </div>
            <Segmented
              value={request.bodyType}
              onChange={request.setBodyType}
              options={[
                { value: 'json', label: 'JSON' },
                { value: 'form', label: 'Form' },
                { value: 'raw', label: 'Raw' },
              ]}
            />
          </div>

          {(request.bodyType === 'json' || request.bodyType === 'raw') && (
            <div className="editor-block">
              <div className="editor-toolbar">
                <span className="eyebrow">
                  {request.bodyType === 'json' ? 'APPLICATION/JSON' : 'RAW TEXT'}
                </span>
                <div className="editor-toolbar-actions">
                  <span className="mini-readout">{request.body.length} chars</span>
                  {request.bodyType === 'json' && (
                    <button type="button" className="mini-btn" onClick={formatBody}>
                      <Icon name="format" size={13} /> {formatNote || 'Format'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => request.setBody('')}
                    disabled={!request.body}
                  >
                    <Icon name="trash" size={13} /> Clear
                  </button>
                </div>
              </div>
              <textarea
                className="textarea code-area body-editor"
                value={request.body}
                onChange={(event) => request.setBody(event.target.value)}
                placeholder={
                  request.bodyType === 'json'
                    ? '{\n  "name": "Arav",\n  "role": "developer"\n}'
                    : 'Paste any raw payload here…'
                }
                spellCheck={false}
              />
            </div>
          )}

          {request.bodyType === 'form' && (
            <KeyValueEditor
              rows={request.formParams}
              onUpdate={request.updateFormParam}
              onRemove={request.removeFormParam}
              onAdd={request.addFormParam}
              onReplace={request.setFormParams}
              keyPlaceholder="field"
              valuePlaceholder="value"
              addLabel="Add field"
              formMode
              onNotify={onNotify}
            />
          )}
        </div>
      )}

      {activeTab === 'tests' && (
        <div className="pane-stack tests-grid">
          <div className="editor-block">
            <div className="editor-toolbar">
              <span className="eyebrow">PRE-REQUEST SCRIPT</span>
              <div className="snippet-row">
                {REQUEST_SNIPPETS.map((snippet) => (
                  <button
                    type="button"
                    key={snippet}
                    className="snippet-chip"
                    onClick={() => insertSnippet(snippet, preRequestScript, setPreRequestScript)}
                  >
                    + {snippet.replace(/;$/, '')}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              className="textarea code-area script-editor"
              value={preRequestScript}
              onChange={(event) => setPreRequestScript(event.target.value)}
              placeholder={"// Runs before the request\nconsole.log('sending…');"}
              spellCheck={false}
            />
          </div>

          <div className="editor-block">
            <div className="editor-toolbar">
              <span className="eyebrow">POST-RESPONSE TESTS</span>
              <div className="snippet-row">
                {TEST_SNIPPETS.map((snippet) => (
                  <button
                    type="button"
                    key={snippet}
                    className="snippet-chip"
                    onClick={() => insertSnippet(snippet, testScript, setTestScript)}
                  >
                    + {snippet.replace(/^expect\(response\./, '').replace(/\);$/, '')}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              className="textarea code-area script-editor"
              value={testScript}
              onChange={(event) => setTestScript(event.target.value)}
              placeholder={"expect(response.status).toBe(200);\nexpect(response.body).toContain('id');"}
              spellCheck={false}
            />
          </div>

          <div className="assertion-card">
            <span className="eyebrow">ASSERTIONS</span>
            <div className="assertion-list">
              <code>expect(value).toBe(x)</code>
              <code>expect(value).toEqual(x)</code>
              <code>expect(value).toContain(x)</code>
              <code>expect(value).toBeLessThan(x)</code>
              <code>expect(value).toBeGreaterThan(x)</code>
              <code>expect(value).toMatch(/regex/)</code>
              <code>expect(obj).toHaveProperty('a.b')</code>
              <code>expect(value).not.toBe(x)</code>
            </div>
            <p>Tests run against <code className="inline-code">response.status</code>, <code className="inline-code">response.body</code>, <code className="inline-code">response.headers</code>, <code className="inline-code">response.duration</code> and <code className="inline-code">response.size</code>.</p>
          </div>
        </div>
      )}

      {activeTab === 'code' && (
        <div className="pane-stack">
          <div className="code-head">
            <div>
              <span className="eyebrow">GENERATED CODE</span>
              <p>Environment variables are resolved. Auth and headers are included.</p>
            </div>
            <CopyButton value={generatedCode} label="Copy snippet" onNotify={onNotify} />
          </div>

          <div className="language-tabs">
            {CODE_LANGUAGES.map((language) => (
              <button
                type="button"
                key={language.value}
                className={`language-tab ${codeLanguage === language.value ? 'is-active' : ''}`}
                onClick={() => setCodeLanguage(language.value)}
              >
                {language.label}
              </button>
            ))}
          </div>

          <pre className="code-output">
            <code>{generatedCode}</code>
          </pre>

          <div className="code-foot">
            <span className={`method-tag ${getMethodClass(request.method)}`}>{request.method}</span>
            <span>{request.url || 'No URL set'}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default RequestTabs;
