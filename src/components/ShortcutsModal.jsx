import Icon from './Icon';
import './Modal.css';

const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], label: 'Open the command palette' },
  { keys: ['Ctrl', 'Enter'], label: 'Send the current request' },
  { keys: ['Ctrl', 'S'], label: 'Save the current request' },
  { keys: ['Ctrl', 'N'], label: 'Open a new request tab' },
  { keys: ['Ctrl', 'B'], label: 'Toggle the collections sidebar' },
  { keys: ['Ctrl', 'Shift', 'C'], label: 'Import a cURL command' },
  { keys: ['Alt', '1…6'], label: 'Jump between request tabs' },
  { keys: ['Esc'], label: 'Close overlays and drawers' },
];

const ShortcutsModal = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        className="dialog shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="dialog-head">
          <span className="eyebrow">REFERENCE / KEYS</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>

        <h2>Keyboard shortcuts</h2>
        <p className="dialog-description">
          Every action is reachable without leaving the keyboard. On macOS, use ⌘ instead of Ctrl.
        </p>

        <div className="shortcut-list">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label} className="shortcut-row">
              <span className="shortcut-keys">
                {shortcut.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </span>
              <span className="shortcut-label">{shortcut.label}</span>
            </div>
          ))}
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};

export default ShortcutsModal;
