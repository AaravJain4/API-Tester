import Icon from './Icon';
import { getMethodClass } from '../utils/helpers';
import './Header.css';

const Header = ({
  envCount,
  proxyOn,
  selectedName,
  selectedMethod,
  onOpenEnv,
  onOpenHistory,
  onOpenCurl,
  onOpenPalette,
  onOpenShortcuts,
  onToggleSidebar,
}) => (
  <header className="topbar">
    <div className="topbar-left">
      <button
        type="button"
        className="icon-btn topbar-menu"
        onClick={onToggleSidebar}
        title="Toggle collections"
        aria-label="Toggle collections"
      >
        <Icon name="layers" />
      </button>

      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </span>
        <span className="brand-copy">
          <span className="brand-word">SIGNAL</span>
          <span className="brand-sub">HTTP WORKBENCH</span>
        </span>
      </div>
    </div>

    <div className="topbar-route" aria-live="polite">
      {selectedName ? (
        <>
          <span className={`method-tag ${getMethodClass(selectedMethod)}`}>{selectedMethod}</span>
          <span className="topbar-route-name">{selectedName}</span>
        </>
      ) : (
        <span className="topbar-route-empty">UNSAVED REQUEST</span>
      )}
    </div>

    <div className="topbar-actions">
      <button
        type="button"
        className={`status-chip ${proxyOn ? 'is-on' : 'is-off'}`}
        onClick={onOpenEnv}
        title="Environment variables and network settings"
      >
        <span className="status-led" />
        <span className="status-chip-label">{proxyOn ? 'PROXY' : 'DIRECT'}</span>
        <span className="status-chip-meta">{envCount} VARS</span>
      </button>

      <button type="button" className="text-btn" onClick={onOpenCurl} title="Import a cURL command">
        <Icon name="terminal" size={15} />
        <span className="btn-label">Import cURL</span>
      </button>

      <button type="button" className="icon-btn" onClick={onOpenHistory} title="Request history" aria-label="Request history">
        <Icon name="history" />
      </button>

      <button
        type="button"
        className="palette-trigger"
        onClick={onOpenPalette}
        title="Open command palette"
      >
        <Icon name="search" size={14} />
        <span className="palette-trigger-label">Jump to…</span>
        <kbd>⌘K</kbd>
      </button>

      <button
        type="button"
        className="icon-btn topbar-help"
        onClick={onOpenShortcuts}
        title="Keyboard shortcuts"
        aria-label="Keyboard shortcuts"
      >
        ?
      </button>
    </div>
  </header>
);

export default Header;
