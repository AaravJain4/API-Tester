import { useMemo, useState } from 'react';
import Icon from './Icon';
import { downloadJSON, flattenRequests, getMethodClass, matchesQuery, uploadJSON } from '../utils/helpers';
import './Sidebar.css';

const methodCount = (collection) =>
  (collection.requests?.length || 0) +
  (collection.folders || []).reduce((total, folder) => total + (folder.requests?.length || 0), 0);

const Dialog = ({ config, onClose }) => {
  const [value, setValue] = useState(config.initialValue || '');
  const hasInput = config.initialValue !== undefined;

  const submit = (event) => {
    event.preventDefault();
    if (hasInput && !value.trim()) return;
    config.onSubmit?.(value.trim());
    onClose();
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={onClose}>
      <form className={`dialog ${config.danger ? 'dialog-danger' : ''}`} onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <span className="eyebrow">{config.eyebrow || 'COLLECTIONS'}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <h2>{config.title}</h2>
        {config.description && <p className="dialog-description">{config.description}</p>}
        {hasInput && (
          <label className="field">
            <span className="field-label">{config.fieldLabel || 'Name'}</span>
            <input
              autoFocus
              className="input"
              value={value}
              placeholder={config.placeholder || ''}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={`btn ${config.danger ? 'btn-danger' : 'btn-primary'}`}>
            {config.confirmLabel || 'Save'}
          </button>
        </div>
      </form>
    </div>
  );
};

const Sidebar = ({
  collections,
  selectedCollection,
  setSelectedCollection,
  selectedFolder,
  setSelectedFolder,
  selectedRequest,
  setSelectedRequest,
  createCollection,
  createFolder,
  renameCollection,
  renameFolder,
  deleteCollection,
  deleteFolder,
  deleteRequest,
  duplicateRequest,
  renameRequest,
  onLoadRequest,
  onNewRequest,
  importCollection,
  exportCollection,
  onImportCurl,
  onNotify = () => {},
  onCloseMobile,
}) => {
  const [expandedCollections, setExpandedCollections] = useState(
    () => new Set(collections.map((collection) => collection.id))
  );
  const [expandedFolders, setExpandedFolders] = useState(
    () => new Set(collections.flatMap((collection) => (collection.folders || []).map((folder) => folder.id)))
  );
  const [collapsedCollections, setCollapsedCollections] = useState(() => new Set());
  const [collapsedFolders, setCollapsedFolders] = useState(() => new Set());
  const [dialog, setDialog] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [query, setQuery] = useState('');

  const allRequests = useMemo(() => flattenRequests(collections), [collections]);
  const totalRequests = allRequests.length;

  const isCollectionExpanded = (collectionId) =>
    !collapsedCollections.has(collectionId) &&
    (expandedCollections.has(collectionId) || selectedCollection?.id === collectionId);

  const isFolderExpanded = (folderId) =>
    !collapsedFolders.has(folderId) &&
    (expandedFolders.has(folderId) || selectedFolder?.id === folderId);

  const withoutId = (set, id) => {
    if (!set.has(id)) return set;
    const next = new Set(set);
    next.delete(id);
    return next;
  };

  const toggleCollection = (collectionId) => {
    if (isCollectionExpanded(collectionId)) {
      setCollapsedCollections((previous) => new Set(previous).add(collectionId));
      setExpandedCollections((previous) => withoutId(previous, collectionId));
    } else {
      setCollapsedCollections((previous) => withoutId(previous, collectionId));
      setExpandedCollections((previous) => new Set(previous).add(collectionId));
    }
  };

  const toggleFolder = (folderId) => {
    if (isFolderExpanded(folderId)) {
      setCollapsedFolders((previous) => new Set(previous).add(folderId));
      setExpandedFolders((previous) => withoutId(previous, folderId));
    } else {
      setCollapsedFolders((previous) => withoutId(previous, folderId));
      setExpandedFolders((previous) => new Set(previous).add(folderId));
    }
  };

  const openDialog = (config) => setDialog(config);

  const openContextMenu = (event, type, data) => {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu({
      x: Math.min(event.clientX, window.innerWidth - 200),
      y: Math.min(event.clientY, window.innerHeight - 220),
      type,
      data,
    });
  };

  const selectRequest = (collection, folder, request) => {
    setSelectedCollection(collection);
    setSelectedFolder(folder);
    setSelectedRequest(request);
    setCollapsedCollections((previous) => withoutId(previous, collection.id));
    if (folder) {
      setCollapsedFolders((previous) => withoutId(previous, folder.id));
    }
    onLoadRequest(request);
    onCloseMobile?.();
  };

  const handleImport = async () => {
    try {
      const data = await uploadJSON();
      const imported = importCollection(data);
      const ids = imported.map((collection) => collection.id);
      setExpandedCollections((previous) => new Set([...previous, ...ids]));
      onNotify(imported.length === 1 ? `Imported “${imported[0].name}”` : `Imported ${imported.length} collections`, 'success');
    } catch (error) {
      onNotify(error.message || 'Could not import that file', 'error');
    }
  };

  const handleExport = (collectionId) => {
    const collection = exportCollection(collectionId);
    if (!collection) {
      onNotify('Collection not found', 'error');
      return;
    }
    const safeName = (collection.name || 'collection').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    downloadJSON(collection, `${safeName}.json`);
    onNotify(`Exported “${collection.name}”`, 'success');
  };

  const openRenameCollection = (collection) =>
    openDialog({
      eyebrow: 'RENAME',
      title: 'Rename collection',
      fieldLabel: 'Collection name',
      initialValue: collection.name,
      confirmLabel: 'Rename',
      onSubmit: (name) => renameCollection(collection.id, name),
    });

  const openRenameFolder = (collection, folder) =>
    openDialog({
      eyebrow: 'RENAME',
      title: 'Rename folder',
      fieldLabel: 'Folder name',
      initialValue: folder.name,
      confirmLabel: 'Rename',
      onSubmit: (name) => renameFolder(collection.id, folder.id, name),
    });

  const openRenameRequest = (collection, folder, request) =>
    openDialog({
      eyebrow: 'RENAME',
      title: 'Rename request',
      fieldLabel: 'Request name',
      initialValue: request.name || '',
      confirmLabel: 'Rename',
      onSubmit: (name) => renameRequest(collection.id, folder?.id, request.id, name),
    });

  const confirmDeleteCollection = (collection) =>
    openDialog({
      eyebrow: 'DELETE',
      title: 'Delete this collection?',
      description: `“${collection.name}” and all of its folders and requests will be removed from this browser.`,
      confirmLabel: 'Delete collection',
      danger: true,
      onSubmit: () => {
        deleteCollection(collection.id);
        onNotify('Collection deleted', 'success');
      },
    });

  const confirmDeleteFolder = (collection, folder) =>
    openDialog({
      eyebrow: 'DELETE',
      title: 'Delete this folder?',
      description: `“${folder.name}” and its ${folder.requests?.length || 0} request(s) will be removed.`,
      confirmLabel: 'Delete folder',
      danger: true,
      onSubmit: () => deleteFolder(collection.id, folder.id),
    });

  const confirmDeleteRequest = (collection, folder, request) =>
    openDialog({
      eyebrow: 'DELETE',
      title: 'Delete this request?',
      description: `“${request.name || 'Untitled request'}” will be removed from the collection.`,
      confirmLabel: 'Delete request',
      danger: true,
      onSubmit: () => deleteRequest(collection.id, folder?.id, request.id),
    });

  const filteredRequests = useMemo(() => {
    if (!query.trim()) return [];
    return allRequests.filter((item) =>
      [item.label, item.path, item.request.method, item.request.url]
        .filter(Boolean)
        .some((value) => matchesQuery(value, query))
    );
  }, [allRequests, query]);

  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-actions">
          <button type="button" className="btn btn-primary sidebar-new" onClick={onNewRequest}>
            <Icon name="plus" size={15} strokeWidth={2.4} />
            New request
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Import cURL"
            aria-label="Import cURL"
            onClick={onImportCurl}
          >
            <Icon name="terminal" />
          </button>
        </div>

        <div className="sidebar-head">
          <div className="sidebar-title-row">
            <div>
              <span className="eyebrow">LIBRARY</span>
              <h2>Collections</h2>
            </div>
            <span className="count-pill">{totalRequests}</span>
          </div>

          <label className="search-box">
            <Icon name="search" size={14} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter requests…"
              aria-label="Filter requests"
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Clear filter">
                <Icon name="x" size={12} />
              </button>
            )}
          </label>

          <div className="sidebar-tools">
            <button
              type="button"
              className="mini-btn"
              onClick={() =>
                openDialog({
                  eyebrow: 'NEW',
                  title: 'Create a collection',
                  description: 'Group related requests into a workspace that stays in this browser.',
                  fieldLabel: 'Collection name',
                  initialValue: '',
                  placeholder: 'e.g. Payments API',
                  confirmLabel: 'Create',
                  onSubmit: (name) => {
                    const collection = createCollection(name);
                    setExpandedCollections((previous) => new Set(previous).add(collection.id));
                  },
                })
              }
            >
              <Icon name="folderPlus" size={14} />
              Collection
            </button>
            <button type="button" className="mini-btn" onClick={handleImport}>
              <Icon name="upload" size={14} />
              Import
            </button>
          </div>
        </div>

        <div className="sidebar-scroll">
          {query.trim() ? (
            <div className="search-results">
              <span className="eyebrow search-results-label">
                {filteredRequests.length} MATCH{filteredRequests.length === 1 ? '' : 'ES'}
              </span>
              {filteredRequests.length === 0 ? (
                <p className="sidebar-empty-copy">Nothing matched “{query}”.</p>
              ) : (
                filteredRequests.map((item) => (
                  <button
                    type="button"
                    key={item.key}
                    className="search-result"
                    onClick={() => selectRequest(item.collection, item.folder, item.request)}
                  >
                    <span className={`method-tag ${getMethodClass(item.request.method)}`}>{item.request.method}</span>
                    <span className="search-result-copy">
                      <span className="search-result-name">{item.label}</span>
                      <span className="search-result-path">{item.path}</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          ) : collections.length === 0 ? (
            <div className="sidebar-empty">
              <span className="sidebar-empty-icon">
                <Icon name="box" size={26} />
              </span>
              <p>No collections yet.</p>
              <span>Create one, or import a cURL command to start faster.</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  openDialog({
                    eyebrow: 'NEW',
                    title: 'Create a collection',
                    fieldLabel: 'Collection name',
                    initialValue: '',
                    placeholder: 'e.g. Payments API',
                    confirmLabel: 'Create',
                    onSubmit: (name) => createCollection(name),
                  })
                }
              >
                Create collection
              </button>
            </div>
          ) : (
            collections.map((collection) => {
              const isExpanded = isCollectionExpanded(collection.id);

              return (
                <div key={collection.id} className={`tree-collection ${isExpanded ? 'is-open' : ''}`}>
                  <div
                    className="tree-row tree-collection-row"
                    onClick={() => toggleCollection(collection.id)}
                    onContextMenu={(event) => openContextMenu(event, 'collection', collection)}
                  >
                    <span className={`tree-chevron ${isExpanded ? 'is-open' : ''}`}>
                      <Icon name="chevronRight" size={12} strokeWidth={2.4} />
                    </span>
                    <Icon name="folder" size={15} className="tree-icon" />
                    <span className="tree-name">{collection.name}</span>
                    <span className="tree-count">{methodCount(collection)}</span>
                    <button
                      type="button"
                      className="row-more"
                      title="Collection actions"
                      onClick={(event) => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        openContextMenu(
                          {
                            preventDefault() {},
                            stopPropagation() {},
                            clientX: rect.right,
                            clientY: rect.bottom + 4,
                          },
                          'collection',
                          collection
                        );
                      }}
                    >
                      <Icon name="more" size={14} />
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="tree-children">
                      {(collection.folders || []).map((folder) => {
                        const isFolderOpen = isFolderExpanded(folder.id);

                        return (
                          <div key={folder.id} className="tree-folder">
                            <div
                              className="tree-row tree-folder-row"
                              onClick={() => toggleFolder(folder.id)}
                              onContextMenu={(event) => openContextMenu(event, 'folder', { collection, folder })}
                            >
                              <span className={`tree-chevron ${isFolderOpen ? 'is-open' : ''}`}>
                                <Icon name="chevronRight" size={11} strokeWidth={2.4} />
                              </span>
                              <Icon name="folder" size={14} className="tree-icon tree-icon-folder" />
                              <span className="tree-name">{folder.name}</span>
                              <span className="tree-count">{folder.requests?.length || 0}</span>
                              <button
                                type="button"
                                className="row-more"
                                title="Folder actions"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  const rect = event.currentTarget.getBoundingClientRect();
                                  openContextMenu(
                                    {
                                      preventDefault() {},
                                      stopPropagation() {},
                                      clientX: rect.right,
                                      clientY: rect.bottom + 4,
                                    },
                                    'folder',
                                    { collection, folder }
                                  );
                                }}
                              >
                                <Icon name="more" size={13} />
                              </button>
                            </div>

                            {isFolderOpen && (
                              <div className="tree-children tree-children-deep">
                                {(folder.requests || []).map((request) => (
                                  <RequestRow
                                    key={request.id}
                                    request={request}
                                    selected={selectedRequest?.id === request.id}
                                    onClick={() => selectRequest(collection, folder, request)}
                                    onMenu={(event) => {
                                      const rect = event.currentTarget.getBoundingClientRect();
                                      openContextMenu(
                                        {
                                          preventDefault() {},
                                          stopPropagation() {},
                                          clientX: rect.right,
                                          clientY: rect.bottom + 4,
                                        },
                                        'request',
                                        { collection, folder, request }
                                      );
                                    }}
                                  />
                                ))}
                                {(folder.requests || []).length === 0 && (
                                  <p className="tree-empty">No requests in this folder</p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {(collection.requests || []).map((request) => (
                        <RequestRow
                          key={request.id}
                          request={request}
                          selected={selectedRequest?.id === request.id}
                          onClick={() => selectRequest(collection, null, request)}
                          onMenu={(event) => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            openContextMenu(
                              {
                                preventDefault() {},
                                stopPropagation() {},
                                clientX: rect.right,
                                clientY: rect.bottom + 4,
                              },
                              'request',
                              { collection, folder: null, request }
                            );
                          }}
                        />
                      ))}

                      {(collection.folders || []).length === 0 && (collection.requests || []).length === 0 && (
                        <p className="tree-empty">Empty collection — save a request here.</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="sidebar-foot">
          <span className="storage-dot" />
          <span>{totalRequests} requests stored locally</span>
        </div>
      </aside>

      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={() => setContextMenu(null)}
        >
          {contextMenu.type === 'collection' && (
            <>
              <button
                type="button"
                className="context-item"
                onClick={() => {
                  setSelectedCollection(contextMenu.data);
                  openDialog({
                    eyebrow: 'NEW',
                    title: 'Create a folder',
                    description: `Add a folder inside “${contextMenu.data.name}”.`,
                    fieldLabel: 'Folder name',
                    initialValue: '',
                    placeholder: 'e.g. Authentication',
                    confirmLabel: 'Create folder',
                    onSubmit: (name) => {
                      const folder = createFolder(contextMenu.data.id, name);
                      setExpandedCollections((previous) => new Set(previous).add(contextMenu.data.id));
                      setExpandedFolders((previous) => new Set(previous).add(folder.id));
                    },
                  });
                }}
              >
                <Icon name="folderPlus" size={14} /> New folder
              </button>
              <button type="button" className="context-item" onClick={() => openRenameCollection(contextMenu.data)}>
                <Icon name="pencil" size={14} /> Rename
              </button>
              <button type="button" className="context-item" onClick={() => handleExport(contextMenu.data.id)}>
                <Icon name="download" size={14} /> Export JSON
              </button>
              <div className="context-sep" />
              <button
                type="button"
                className="context-item is-danger"
                onClick={() => confirmDeleteCollection(contextMenu.data)}
              >
                <Icon name="trash" size={14} /> Delete
              </button>
            </>
          )}

          {contextMenu.type === 'folder' && (
            <>
              <button
                type="button"
                className="context-item"
                onClick={() => openRenameFolder(contextMenu.data.collection, contextMenu.data.folder)}
              >
                <Icon name="pencil" size={14} /> Rename
              </button>
              <div className="context-sep" />
              <button
                type="button"
                className="context-item is-danger"
                onClick={() => confirmDeleteFolder(contextMenu.data.collection, contextMenu.data.folder)}
              >
                <Icon name="trash" size={14} /> Delete
              </button>
            </>
          )}

          {contextMenu.type === 'request' && (
            <>
              <button
                type="button"
                className="context-item"
                onClick={() => selectRequest(contextMenu.data.collection, contextMenu.data.folder, contextMenu.data.request)}
              >
                <Icon name="arrowRight" size={14} /> Open
              </button>
              <button
                type="button"
                className="context-item"
                onClick={() => {
                  duplicateRequest(
                    contextMenu.data.collection.id,
                    contextMenu.data.folder?.id,
                    contextMenu.data.request.id
                  );
                  onNotify('Request duplicated', 'success');
                }}
              >
                <Icon name="copy" size={14} /> Duplicate
              </button>
              <button
                type="button"
                className="context-item"
                onClick={() =>
                  openRenameRequest(contextMenu.data.collection, contextMenu.data.folder, contextMenu.data.request)
                }
              >
                <Icon name="pencil" size={14} /> Rename
              </button>
              <div className="context-sep" />
              <button
                type="button"
                className="context-item is-danger"
                onClick={() =>
                  confirmDeleteRequest(contextMenu.data.collection, contextMenu.data.folder, contextMenu.data.request)
                }
              >
                <Icon name="trash" size={14} /> Delete
              </button>
            </>
          )}
        </div>
      )}

      {dialog && <Dialog key={`${dialog.title}-${dialog.initialValue || ''}`} config={dialog} onClose={() => setDialog(null)} />}
    </>
  );
};

const RequestRow = ({ request, selected, onClick, onMenu }) => (
  <div
    className={`tree-row request-row ${selected ? 'is-selected' : ''}`}
    onClick={onClick}
    onContextMenu={(event) => {
      event.preventDefault();
      event.stopPropagation();
      onMenu(event);
    }}
  >
    <span className={`method-tag ${getMethodClass(request.method)}`}>{request.method}</span>
    <span className="tree-name request-row-name">{request.name || 'Untitled request'}</span>
    <button
      type="button"
      className="row-more"
      title="Request actions"
      onClick={(event) => {
        event.stopPropagation();
        onMenu(event);
      }}
    >
      <Icon name="more" size={14} />
    </button>
  </div>
);

export default Sidebar;
