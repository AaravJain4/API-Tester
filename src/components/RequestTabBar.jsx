import Icon from './Icon';
import { getMethodClass } from '../utils/helpers';
import './RequestTabBar.css';

const RequestTabBar = ({ tabs, activeId, onSelect, onClose, onNew }) => (
  <div className="request-tabbar">
    <div className="request-tabbar-scroll" role="tablist" aria-label="Open requests">
      {tabs.map((tab) => {
        const active = tab.id === activeId;

        return (
          <div key={tab.id} className={`request-tabbar-item ${active ? 'is-active' : ''}`}>
            <button
              type="button"
              role="tab"
              aria-selected={active}
              className="request-tabbar-main"
              title={tab.title}
              onClick={() => onSelect(tab.id)}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  onClose(tab.id);
                }
              }}
            >
              <span className={`method-tag ${getMethodClass(tab.method)}`}>{tab.method}</span>
              <span className="request-tabbar-label">{tab.title}</span>
            </button>

            <button
              type="button"
              className="request-tabbar-close"
              aria-label={`Close ${tab.title}`}
              title="Close tab"
              onClick={(event) => {
                event.stopPropagation();
                onClose(tab.id);
              }}
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        );
      })}
    </div>

    <button
      type="button"
      className="request-tabbar-new"
      onClick={onNew}
      title="New request tab (Ctrl/Cmd+N)"
      aria-label="New request tab"
    >
      <Icon name="plus" size={15} strokeWidth={2.4} />
    </button>
  </div>
);

export default RequestTabBar;
