import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import { getMethodClass } from '../utils/helpers';
import { isCurlCommand, parseCurl } from '../utils/curlParser';
import './Modal.css';

const EXAMPLE = `curl 'https://jsonplaceholder.typicode.com/posts/1' \\
  -H 'Accept: application/json'`;

const CurlImportModal = ({ open = true, onClose, onImport = () => {} }) => {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const textareaRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => textareaRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, []);

  const parsed = useMemo(() => {
    if (!value.trim() || !isCurlCommand(value)) return null;
    try {
      return parseCurl(value);
    } catch {
      return null;
    }
  }, [value]);

  if (!open) return null;

  const submit = (send) => {
    if (!value.trim()) {
      setError('Paste a cURL command first.');
      return;
    }

    if (!isCurlCommand(value)) {
      setError('That does not start with "curl". Copy the full command and try again.');
      return;
    }

    let result = null;
    try {
      result = parseCurl(value);
    } catch (parseError) {
      setError(parseError.message);
      return;
    }

    if (!result || !result.url) {
      setError('Could not find a URL in that command.');
      return;
    }

    onImport(result, { send });
  };

  const readClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError('The clipboard is empty.');
        return;
      }
      setValue(text);
      setError('');
    } catch {
      setError('Clipboard access was blocked. Paste with Ctrl/Cmd+V instead.');
    }
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="dialog curl-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Import cURL command"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="dialog-head">
          <span className="eyebrow">IMPORT / CURL</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        <h2>Paste a cURL command</h2>
        <p className="dialog-description">
          Bash, PowerShell and cmd line continuations are cleaned automatically, including stray
          {' '}<code className="inline-code">^</code> and <code className="inline-code">`</code> characters.
        </p>

        <div className="curl-input-wrap">
          <textarea
            ref={textareaRef}
            className="textarea code-area curl-input"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              if (error) setError('');
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                submit(false);
              }
            }}
            placeholder={EXAMPLE}
            spellCheck={false}
            aria-label="cURL command"
          />
          <div className="curl-input-tools">
            <button type="button" className="mini-btn" onClick={readClipboard}>
              <Icon name="copy" size={13} /> Paste clipboard
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => {
                setValue('');
                setError('');
              }}
              disabled={!value}
            >
              <Icon name="x" size={13} /> Clear
            </button>
          </div>
        </div>

        {error && (
          <p className="inline-status is-bad">
            <Icon name="alert" size={13} />
            {error}
          </p>
        )}

        {parsed && !error && (
          <div className="curl-preview">
            <span className={`method-tag ${getMethodClass(parsed.method)}`}>{parsed.method}</span>
            <span className="curl-preview-url">{parsed.url || 'No URL found'}</span>
            <span className="curl-preview-meta">
              {parsed.headers.filter((header) => header.key).length} headers · {parsed.bodyType}
            </span>
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => submit(false)}
            disabled={!value.trim()}
          >
            Autofill
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => submit(true)}
            disabled={!value.trim()}
          >
            <Icon name="send" size={14} /> Autofill &amp; send
          </button>
        </div>
      </div>
    </div>
  );
};

export default CurlImportModal;
