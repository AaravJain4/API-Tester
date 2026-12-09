import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import { flattenRequests, getMethodClass, matchesQuery } from '../utils/helpers';
import './CommandPalette.css';

const CommandPalette = ({ open, onClose, collections = [], onLoadRequest, actions = [] }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  const items = useMemo(() => {
    const requestItems = flattenRequests(collections).map((item) => ({
      id: item.key,
      label: item.label,
      hint: item.path,
      icon: 'arrowRight',
      group: 'Requests',
      method: item.request.method,
      run: () => onLoadRequest(item.collection, item.folder, item.request),
    }));

    const all = [...actions, ...requestItems];

    if (!query.trim()) return all;

    return all.filter((item) =>
      [item.label, item.hint, item.group, item.method].filter(Boolean).some((value) => matchesQuery(value, query))
    );
  }, [actions, collections, onLoadRequest, query]);

  const safeActiveIndex = Math.min(activeIndex, Math.max(items.length - 1, 0));

  useEffect(() => {
    if (!open) return undefined;

    const handleKey = (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => (items.length === 0 ? 0 : (index + 1) % items.length));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => (items.length === 0 ? 0 : (index - 1 + items.length) % items.length));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const item = items[safeActiveIndex];
        if (item) {
          item.run();
          onClose();
        }
      } else if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, items, safeActiveIndex, onClose]);

  if (!open) return null;

  let lastGroup = null;

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-label="Command palette">
        <div className="palette-input-row">
          <Icon name="search" size={17} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search requests or run an action…"
            aria-label="Search commands"
            spellCheck={false}
          />
          <kbd>ESC</kbd>
        </div>

        <div className="palette-list">
          {items.length === 0 ? (
            <p className="palette-empty">No commands or requests match “{query}”.</p>
          ) : (
            items.map((item, index) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;

              return (
                <div key={item.id}>
                  {showGroup && <span className="palette-group">{item.group}</span>}
                  <button
                    type="button"
                    className={`palette-item ${index === safeActiveIndex ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                  >
                    <span className="palette-icon">
                      <Icon name={item.icon || 'arrowRight'} size={15} />
                    </span>
                    {item.method && (
                      <span className={`method-tag ${getMethodClass(item.method)}`}>{item.method}</span>
                    )}
                    <span className="palette-copy">
                      <span className="palette-label">{item.label}</span>
                      {item.hint && <span className="palette-hint">{item.hint}</span>}
                    </span>
                    {item.shortcut && <kbd>{item.shortcut}</kbd>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> run</span>
          <span><kbd>⌘K</kbd> toggle</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
