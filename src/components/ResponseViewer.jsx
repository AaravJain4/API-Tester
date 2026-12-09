import { useState } from 'react';
import Icon from './Icon';
import {
  copyText,
  downloadBlob,
  downloadText,
  formatBytes,
  formatJSON,
  getStatusClass,
  isJsonText,
} from '../utils/helpers';
import './ResponseViewer.css';

const EXAMPLES = [
  {
    method: 'GET',
    url: 'https://jsonplaceholder.typicode.com/posts/1',
    label: 'JSONPlaceholder',
    hint: 'GET /posts/1',
  },
  {
    method: 'GET',
    url: 'https://httpbin.org/get?source=signal',
    label: 'httpbin echo',
    hint: 'GET /get',
  },
  {
    method: 'POST',
    url: 'https://httpbin.org/post',
    body: '{\n  "hello": "signal",\n  "from": "workbench"\n}',
    bodyType: 'json',
    label: 'POST echo',
    hint: 'POST /post',
  },
];

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const highlightJson = (value) => {
  const escaped = escapeHtml(value);

  return escaped.replace(
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (match) => {
      let tokenClass = 'tok-number';

      if (match.startsWith('"')) {
        tokenClass = /:$/.test(match) ? 'tok-key' : 'tok-string';
      } else if (match === 'true' || match === 'false') {
        tokenClass = 'tok-boolean';
      } else if (match === 'null') {
        tokenClass = 'tok-null';
      }

      return `<span class="${tokenClass}">${match}</span>`;
    }
  );
};

const ResponseViewer = ({ response, testResults = [], onTryExample = () => {}, onNotify = () => {} }) => {
  const [tab, setTab] = useState('body');
  const [wrap, setWrap] = useState(false);

  if (!response) {
    return (
      <section className="response-pane pane">
        <div className="pane-head response-empty-head">
          <div>
            <span className="eyebrow">RESPONSE</span>
            <h2>Nothing sent yet</h2>
          </div>
          <span className="mini-readout">IDLE</span>
        </div>

        <div className="response-empty">
          <div className="empty-orbit" aria-hidden="true">
            <span className="orbit-ring" />
            <span className="orbit-dot" />
            <Icon name="zap" size={24} />
          </div>
          <p className="response-empty-title">Send a request to inspect the wire.</p>
          <p className="response-empty-copy">
            Status, timing, headers, body and test results will land here. Try one of these endpoints:
          </p>
          <div className="example-grid">
            {EXAMPLES.map((example) => (
              <button
                type="button"
                key={example.url}
                className="example-card"
                onClick={() => onTryExample(example)}
              >
                <span className={`method-tag method-${example.method.toLowerCase()}`}>{example.method}</span>
                <span className="example-copy">
                  <strong>{example.label}</strong>
                  <span>{example.hint}</span>
                </span>
                <Icon name="arrowRight" size={15} />
              </button>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (response.error) {
    const isProxyHint = /proxy|CORS|fetch|network/i.test(response.message || '');
    return (
      <section className="response-pane pane">
        <div className="pane-head">
          <div>
            <span className="eyebrow">RESPONSE</span>
            <h2 className="response-error-title">Request failed</h2>
          </div>
          <span className="status-pill is-error">ERROR</span>
        </div>

        <div className="response-error">
          <span className="error-glyph">
            <Icon name="alert" size={22} />
          </span>
          <div>
            <p className="response-error-message">{response.message}</p>
            {isProxyHint && (
              <p className="response-error-help">
                The proxy lives in <code className="inline-code">api-tester-proxy/</code>. Start it with
                {' '}<code className="inline-code">npm run dev</code> there, or switch to direct mode in
                {' '}<strong>Environment → Network</strong>. Direct mode only works for APIs that allow CORS.
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  const isObjectBody = typeof response.body === 'object' && response.body !== null;
  const prettyBody = isObjectBody ? JSON.stringify(response.body, null, 2) : formatJSON(response.body);
  const rawBody = typeof response.body === 'string' ? response.body : JSON.stringify(response.body, null, 2);
  const jsonBody = isObjectBody || isJsonText(response.body);
  const headerCount = Object.keys(response.headers || {}).length;
  const passedTests = testResults.filter((result) => result.passed).length;

  const copyBody = async () => {
    const ok = await copyText(rawBody);
    onNotify(ok ? 'Response body copied' : 'Clipboard access was blocked', ok ? 'success' : 'error');
  };

  const downloadResponse = () => {
    if (response.isBinary && response.binaryBlob) {
      downloadBlob(response.binaryBlob, response.binaryFileName || 'response.bin');
      onNotify('Binary response downloaded', 'success');
      return;
    }

    const extension = jsonBody ? 'json' : 'txt';
    const contentType = response.contentType || (jsonBody ? 'application/json' : 'text/plain');
    downloadText(rawBody, `response-${Date.now()}.${extension}`, contentType);
    onNotify('Response downloaded', 'success');
  };

  return (
    <section className="response-pane pane">
      <div className="pane-head response-head">
        <div className="response-status-block">
          <span className={`status-pill ${getStatusClass(response.status)}`}>
            {response.status || '—'}
            <small>{response.statusText || ''}</small>
          </span>
          <div className="response-title-copy">
            <span className="eyebrow">RESPONSE</span>
            <h2 className="response-title-truncate">{response.requestMethod} {response.requestUrl}</h2>
          </div>
        </div>

        <div className="response-metrics">
          <span className="metric">
            <Icon name="clock" size={13} />
            <strong>{response.duration}</strong> ms
          </span>
          <span className="metric">
            <Icon name="box" size={13} />
            <strong>{formatBytes(response.size)}</strong>
          </span>
          <span className={`metric via-chip ${response.via === 'direct' ? 'is-direct' : ''}`} title={response.fallbackReason || ''}>
            <Icon name={response.via === 'direct' ? 'globe' : 'plug'} size={13} />
            {response.via === 'direct' ? 'direct' : 'proxy'}
          </span>
          <div className="metric-actions">
            <button type="button" className="icon-btn" onClick={copyBody} title="Copy response body" aria-label="Copy response body">
              <Icon name="copy" size={15} />
            </button>
            <button type="button" className="icon-btn" onClick={downloadResponse} title="Download response" aria-label="Download response">
              <Icon name="download" size={15} />
            </button>
          </div>
        </div>
      </div>

      <div className="response-tabs">
        <button type="button" className={`resp-tab ${tab === 'body' ? 'is-active' : ''}`} onClick={() => setTab('body')}>
          Body
          <span className="tab-count">{jsonBody ? 'JSON' : 'TEXT'}</span>
        </button>
        <button type="button" className={`resp-tab ${tab === 'raw' ? 'is-active' : ''}`} onClick={() => setTab('raw')}>
          Raw
        </button>
        <button type="button" className={`resp-tab ${tab === 'headers' ? 'is-active' : ''}`} onClick={() => setTab('headers')}>
          Headers <span className="tab-count">{headerCount}</span>
        </button>
        {testResults.length > 0 && (
          <button type="button" className={`resp-tab ${tab === 'tests' ? 'is-active' : ''}`} onClick={() => setTab('tests')}>
            Tests
            <span className={`tab-count ${passedTests === testResults.length ? 'is-pass' : 'is-fail'}`}>
              {passedTests}/{testResults.length}
            </span>
          </button>
        )}
        <div className="response-tabs-spacer" />
        {(tab === 'body' || tab === 'raw') && (
          <button type="button" className={`mini-btn response-wrap ${wrap ? 'is-accent' : ''}`} onClick={() => setWrap((value) => !value)}>
            <Icon name="wrap" size={13} /> {wrap ? 'Wrapped' : 'Wrap'}
          </button>
        )}
      </div>

      <div className="response-content">
        {tab === 'body' && (
          <pre className={`response-body ${wrap ? 'is-wrapped' : ''}`}>
            {jsonBody ? (
              <code dangerouslySetInnerHTML={{ __html: highlightJson(prettyBody) }} />
            ) : (
              <code>{prettyBody}</code>
            )}
          </pre>
        )}

        {tab === 'raw' && (
          <pre className={`response-body ${wrap ? 'is-wrapped' : ''}`}>
            <code>{rawBody}</code>
          </pre>
        )}

        {tab === 'headers' && (
          <div className="response-headers">
            <div className="response-headers-toolbar">
              <span className="eyebrow">{headerCount} HEADERS</span>
              <button
                type="button"
                className="mini-btn"
                onClick={async () => {
                  const ok = await copyText(
                    Object.entries(response.headers)
                      .map(([key, value]) => `${key}: ${value}`)
                      .join('\n')
                  );
                  onNotify(ok ? 'Headers copied' : 'Clipboard access was blocked', ok ? 'success' : 'error');
                }}
              >
                <Icon name="copy" size={13} /> Copy all
              </button>
            </div>
            <div className="header-list">
              {Object.entries(response.headers).map(([key, value]) => (
                <div key={key} className="header-row">
                  <span className="header-key">{key}</span>
                  <span className="header-value">{value}</span>
                </div>
              ))}
              {headerCount === 0 && <p className="side-empty-copy">No response headers.</p>}
            </div>
          </div>
        )}

        {tab === 'tests' && (
          <div className="test-results">
            <div className="test-summary">
              <div>
                <span className="eyebrow">TEST RUN</span>
                <strong>{passedTests} of {testResults.length} assertions passed</strong>
              </div>
              <span className={`status-pill ${passedTests === testResults.length ? 'status-2xx' : 'status-5xx'}`}>
                {passedTests === testResults.length ? 'PASS' : 'FAIL'}
              </span>
            </div>
            {testResults.map((result, index) => (
              <div key={index} className={`test-result ${result.passed ? 'is-pass' : 'is-fail'}`}>
                <span className="test-icon">
                  <Icon name={result.passed ? 'check' : 'x'} size={13} strokeWidth={2.4} />
                </span>
                <span>{result.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default ResponseViewer;
