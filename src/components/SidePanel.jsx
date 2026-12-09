import { useMemo, useState } from 'react';
import Icon from './Icon';
import {
  copyText,
  formatRelativeTime,
  getStatusClass,
  matchesQuery,
  normalizeProxyUrl,
} from '../utils/helpers';
import './SidePanel.css';

const Toggle = ({ checked, onChange, label, description }) => (
  <label className="switch-row">
    <span className="switch-copy">
      <span className="switch-label">{label}</span>
      {description && <span className="switch-description">{description}</span>}
    </span>
    <span className="switch">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
    </span>
  </label>
);

const EnvironmentPanel = ({ environment, settings, updateSetting, resetSettings, onNotify }) => {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const testProxy = async () => {
    const proxyUrl = normalizeProxyUrl(settings.proxyUrl);
    if (!proxyUrl) {
      onNotify('Add a proxy URL first', 'error');
      return;
    }

    if (proxyUrl !== settings.proxyUrl) {
      updateSetting('proxyUrl', proxyUrl);
    }

    setTesting(true);
    setTestResult(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);

    try {
      const response = await fetch(proxyUrl, {
        method: 'GET',
        headers: {
          'x-proxy-url': 'https://httpbin.org/get',
          'x-proxy-direct': '1',
        },
        signal: controller.signal,
      });

      if (response.headers.get('x-proxy-error') === 'true') {
        setTestResult({ ok: false, message: 'Worker responded, but rejected the test target.' });
      } else {
        setTestResult({ ok: true, message: `Worker responded with HTTP ${response.status}.` });
      }
    } catch {
      setTestResult({ ok: false, message: 'Worker did not respond. Is it running?' });
    } finally {
      clearTimeout(timeout);
      setTesting(false);
    }
  };

  return (
    <div className="side-panel-body">
      <section className="side-section">
        <div className="side-section-head">
          <div>
            <span className="eyebrow">VARIABLES</span>
            <h3>Environment</h3>
          </div>
          <span className="count-pill">{environment.activeCount}</span>
        </div>
        <p className="side-copy">
          Reference variables as <code className="inline-code">{'{{name}}'}</code> in URLs, headers, bodies and auth.
        </p>

        <div className="env-list">
          {environment.envVars.map((env, index) => (
            <div key={index} className="env-row">
              <input
                className="input env-key"
                value={env.key}
                placeholder="name"
                onChange={(event) => environment.updateEnvVar(index, 'key', event.target.value)}
                spellCheck={false}
              />
              <input
                className="input env-value"
                value={env.value}
                placeholder="value"
                onChange={(event) => environment.updateEnvVar(index, 'value', event.target.value)}
                spellCheck={false}
              />
              <button
                type="button"
                className="icon-btn"
                title="Copy {{name}}"
                onClick={async () => {
                  if (!env.key.trim()) {
                    onNotify('Give the variable a name first', 'error');
                    return;
                  }
                  const ok = await copyText(`{{${env.key.trim()}}}`);
                  onNotify(ok ? 'Variable token copied' : 'Clipboard access was blocked', ok ? 'success' : 'error');
                }}
              >
                <Icon name="braces" size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Delete variable"
                onClick={() => environment.removeEnvVar(index)}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
        </div>

        <button type="button" className="btn btn-secondary btn-sm" onClick={environment.addEnvVar}>
          <Icon name="plus" size={14} /> Add variable
        </button>
      </section>

      <section className="side-section">
        <div className="side-section-head">
          <div>
            <span className="eyebrow">NETWORK</span>
            <h3>Request routing</h3>
          </div>
          <span className={`status-chip small ${settings.useProxy ? 'is-on' : 'is-off'}`}>
            <span className="status-led" />
            {settings.useProxy ? 'PROXY' : 'DIRECT'}
          </span>
        </div>

        <Toggle
          checked={settings.useProxy}
          onChange={(value) => updateSetting('useProxy', value)}
          label="Use the proxy worker"
          description="Bypasses browser CORS restrictions by forwarding through Cloudflare Workers."
        />

        <label className="field">
          <span className="field-label">Proxy endpoint</span>
          <input
            className="input"
            value={settings.proxyUrl}
            onChange={(event) => updateSetting('proxyUrl', event.target.value)}
            onBlur={(event) => {
              const normalized = normalizeProxyUrl(event.target.value);
              if (normalized && normalized !== event.target.value) {
                updateSetting('proxyUrl', normalized);
              }
            }}
            placeholder="https://your-worker.workers.dev/proxy"
            spellCheck={false}
          />
        </label>

        <div className="settings-actions">
          <button type="button" className="mini-btn" onClick={testProxy} disabled={testing}>
            <Icon name={testing ? 'refresh' : 'wifi'} size={13} />
            {testing ? 'Testing…' : 'Test worker'}
          </button>
          <button type="button" className="mini-btn" onClick={resetSettings}>
            <Icon name="refresh" size={13} /> Reset
          </button>
        </div>

        {testResult && (
          <p className={`inline-status ${testResult.ok ? 'is-ok' : 'is-bad'}`}>
            <Icon name={testResult.ok ? 'check' : 'alert'} size={13} />
            {testResult.message}
          </p>
        )}

        <Toggle
          checked={settings.followRedirects}
          onChange={(value) => updateSetting('followRedirects', value)}
          label="Follow redirects"
          description="Automatically follow 3xx responses upstream."
        />

        <Toggle
          checked={settings.fallbackToDirect}
          onChange={(value) => updateSetting('fallbackToDirect', value)}
          label="Fallback to direct"
          description="If the worker is unreachable or cannot validate an upstream certificate, retry the request directly from the browser."
        />

        <p className="side-note">
          <Icon name="info" size={14} />
          Direct mode only works when the target API allows CORS. The local worker starts with
          {' '}<code className="inline-code">npm run dev</code> in <code className="inline-code">api-tester-proxy/</code>.
        </p>
      </section>
    </div>
  );
};

const HistoryPanel = ({ history, onLoadHistory, onClearHistory, onRemoveHistory, onNotify }) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () =>
      history.filter(
        (item) =>
          !query.trim() ||
          matchesQuery(item.url, query) ||
          matchesQuery(item.method, query) ||
          matchesQuery(item.status, query)
      ),
    [history, query]
  );

  return (
    <div className="side-panel-body">
      <section className="side-section">
        <div className="side-section-head">
          <div>
            <span className="eyebrow">RUN LOG</span>
            <h3>Recent requests</h3>
          </div>
          <span className="count-pill">{history.length}</span>
        </div>

        <label className="search-box">
          <Icon name="search" size={14} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by URL, method or status…"
            aria-label="Filter history"
          />
        </label>

        <div className="history-list">
          {filtered.length === 0 ? (
            <div className="side-empty">
              <span className="side-empty-icon">
                <Icon name="history" size={22} />
              </span>
              <p>{history.length === 0 ? 'No requests sent yet.' : 'No history entries match that filter.'}</p>
            </div>
          ) : (
            filtered.map((item) => (
              <div key={item.timestamp} className="history-card">
                <button type="button" className="history-main" onClick={() => onLoadHistory(item)}>
                  <span className={`method-tag method-${String(item.method || 'get').toLowerCase()}`}>{item.method}</span>
                  <span className={`status-mini ${getStatusClass(item.status)}`}>{item.status || 'ERR'}</span>
                  <span className="history-url">{item.url}</span>
                  <span className="history-meta">
                    {formatRelativeTime(item.timestamp)} · {item.duration ?? '—'} ms
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn history-remove"
                  title="Remove from history"
                  onClick={() => {
                    onRemoveHistory(item.timestamp);
                    onNotify('History entry removed');
                  }}
                >
                  <Icon name="x" size={13} />
                </button>
              </div>
            ))
          )}
        </div>

        {history.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              onClearHistory();
              onNotify('History cleared', 'success');
            }}
          >
            <Icon name="trash" size={14} /> Clear all history
          </button>
        )}
      </section>
    </div>
  );
};

const SidePanel = ({
  panel,
  onClose,
  environment,
  settings,
  updateSetting,
  resetSettings,
  history,
  onLoadHistory,
  onClearHistory,
  onRemoveHistory,
  onNotify = () => {},
}) => {
  if (!panel) return null;

  return (
    <div className="drawer-overlay" onMouseDown={onClose}>
      <aside className="side-panel" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-label={panel === 'env' ? 'Environment settings' : 'Request history'}>
        <div className="side-panel-head">
          <div>
            <span className="eyebrow">{panel === 'env' ? 'WORKSPACE' : 'ACTIVITY'}</span>
            <h2>{panel === 'env' ? 'Environment' : 'History'}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close panel">
            <Icon name="x" />
          </button>
        </div>

        {panel === 'env' ? (
          <EnvironmentPanel
            environment={environment}
            settings={settings}
            updateSetting={updateSetting}
            resetSettings={resetSettings}
            onNotify={onNotify}
          />
        ) : (
          <HistoryPanel
            history={history}
            onLoadHistory={onLoadHistory}
            onClearHistory={onClearHistory}
            onRemoveHistory={onRemoveHistory}
            onNotify={onNotify}
          />
        )}
      </aside>
    </div>
  );
};

export default SidePanel;
