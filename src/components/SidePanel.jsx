import { useMemo, useState } from 'react';
import Icon from './Icon';
import {
  copyText,
  formatRelativeTime,
  getStatusClass,
  matchesQuery,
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

const EnvironmentPanel = ({ environment, settings, updateSetting, onNotify }) => {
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
            <h3>Request behavior</h3>
          </div>
        </div>

        <Toggle
          checked={settings.followRedirects}
          onChange={(value) => updateSetting('followRedirects', value)}
          label="Follow redirects"
          description="Automatically follow 3xx responses upstream."
        />

        <Toggle
          checked={settings.ignoreSslErrors}
          onChange={(value) => updateSetting('ignoreSslErrors', value)}
          label="Ignore SSL certificate errors"
          description="If a certificate check fails, retry the request from your browser instead of stopping at the error. Useful for expired or self-signed certificates."
        />

        <p className="side-note">
          <Icon name="info" size={14} />
          Requests are routed automatically, so there is nothing to configure here. Cross-origin
          APIs and certificate failures are retried where possible.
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
