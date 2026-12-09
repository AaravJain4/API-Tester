import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import RequestTabs from './components/RequestTabs';
import ResponseViewer from './components/ResponseViewer';
import SidePanel from './components/SidePanel';
import CommandPalette from './components/CommandPalette';
import CurlImportModal from './components/CurlImportModal';
import ShortcutsModal from './components/ShortcutsModal';
import Icon from './components/Icon';
import {
  useAuth,
  useCollections,
  useEnvironment,
  useHistory,
  useRequest,
  useSettings,
} from './hooks';
import { buildAuthHeaders } from './hooks/useAuth';
import { HTTP_METHODS } from './utils/constants';
import { buildUrl, isTypingTarget } from './utils/helpers';
import { runPreRequestScript, runTests, sendApiRequest } from './services/apiService';
import { generateCode } from './utils/codeGenerator';
import { isCurlCommand, parseCurl } from './utils/curlParser';

const EMPTY_ROW = () => ({ key: '', value: '', enabled: true });
const EMPTY_FORM_ROW = () => ({ key: '', value: '', type: 'text', file: null, enabled: true });
const BODY_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

const blankRequest = (overrides = {}) => ({
  method: 'GET',
  url: '',
  params: [EMPTY_ROW()],
  headers: [EMPTY_ROW()],
  body: '',
  bodyType: 'json',
  formParams: [EMPTY_FORM_ROW()],
  ...overrides,
});

function App() {
  // Navigation / overlay state
  const [activeTab, setActiveTab] = useState('params');
  const [codeLanguage, setCodeLanguage] = useState('curl');
  const [sidePanel, setSidePanel] = useState(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [curlModalOpen, setCurlModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showSidebar, setShowSidebar] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth > 980
  );

  // Save flow
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveCollectionId, setSaveCollectionId] = useState('');
  const [saveFolderId, setSaveFolderId] = useState('');

  // Request / response state
  const [response, setResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [testResults, setTestResults] = useState([]);
  const [preRequestScript, setPreRequestScript] = useState('');
  const [testScript, setTestScript] = useState('');

  // Toast
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const request = useRequest();
  const auth = useAuth();
  const collections = useCollections();
  const environment = useEnvironment();
  const history = useHistory();
  const { settings, updateSetting, resetSettings } = useSettings();

  const notify = useCallback((message, tone = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ message, tone, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const bodyCapable = BODY_METHODS.includes(request.method);

  useEffect(() => {
    if (!bodyCapable && activeTab === 'body') setActiveTab('params');
  }, [bodyCapable, activeTab]);

  const sendRequest = async (overrides = {}) => {
    const snapshot = {
      method: overrides.method || request.method,
      url: overrides.url ?? request.url,
      params: overrides.params ?? request.params,
      headers: overrides.headers ?? request.headers,
      body: overrides.body ?? request.body,
      bodyType: overrides.bodyType ?? request.bodyType,
      formParams: overrides.formParams ?? request.formParams,
      authData: overrides.auth ?? auth.getAuthData(),
      preRequestScript: overrides.preRequestScript ?? preRequestScript,
      testScript: overrides.testScript ?? testScript,
    };

    const finalUrl = buildUrl(snapshot.url, snapshot.params, environment.replaceEnvVars);

    if (!finalUrl) {
      notify('Add a URL before sending a request.', 'error');
      return;
    }

    setLoading(true);
    setResponse(null);
    setTestResults([]);

    try {
      if (snapshot.preRequestScript.trim()) {
        runPreRequestScript(snapshot.preRequestScript, {
          request: {
            method: snapshot.method,
            url: finalUrl,
            headers: snapshot.headers,
            body: snapshot.body,
          },
          console,
        });
      }

      const responseData = await sendApiRequest({
        method: snapshot.method,
        url: finalUrl,
        headers: snapshot.headers,
        body: snapshot.body,
        bodyType: snapshot.bodyType,
        formParams: snapshot.formParams,
        authHeaders: buildAuthHeaders(snapshot.authData, environment.replaceEnvVars),
        replaceEnvVars: environment.replaceEnvVars,
        proxyUrl: settings.proxyUrl,
        useProxy: settings.useProxy,
        followRedirects: settings.followRedirects,
        fallbackToDirect: settings.fallbackToDirect,
      });

      setResponse(responseData);

      const results = runTests(responseData, snapshot.testScript);
      setTestResults(results);

      history.addToHistory({
        method: snapshot.method,
        url: finalUrl,
        timestamp: responseData.timestamp || new Date().toISOString(),
        status: responseData.status,
        duration: responseData.duration,
      });

      const testNote = results.length
        ? ` · ${results.filter((result) => result.passed).length}/${results.length} tests`
        : '';
      notify(
        `${snapshot.method} ${responseData.status} in ${responseData.duration} ms${testNote}`,
        results.length && results.some((result) => !result.passed) ? 'warn' : 'success'
      );
    } catch (error) {
      setResponse({
        error: true,
        message: error.message,
        timestamp: new Date().toISOString(),
        requestMethod: snapshot.method,
        requestUrl: finalUrl,
      });
      history.addToHistory({
        method: snapshot.method,
        url: finalUrl,
        timestamp: new Date().toISOString(),
        status: null,
        duration: null,
      });
      notify(error.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const applyCurl = (parsed, { send = false } = {}) => {
    request.loadRequest(parsed);
    auth.loadAuth(parsed.auth);
    setPreRequestScript('');
    setTestScript('');
    setResponse(null);
    setTestResults([]);
    setActiveTab('params');
    collections.setSelectedRequest(null);
    notify(`cURL parsed · ${parsed.method} ${parsed.url || ''}`.trim(), 'success');

    if (send) {
      sendRequest({ ...parsed, preRequestScript: '', testScript: '' });
    }
  };

  const handleCurlImport = (parsed, options = {}) => {
    applyCurl(parsed, options);
    setCurlModalOpen(false);
  };

  const handleUrlChange = (event) => {
    const value = event.target.value;

    if (value.includes('\n') && isCurlCommand(value)) {
      const parsed = parseCurl(value);
      if (parsed?.url) {
        applyCurl(parsed);
        return;
      }
    }

    request.setUrl(value);
  };

  const handleUrlPaste = (event) => {
    const text = event.clipboardData?.getData('text') || '';
    if (!isCurlCommand(text)) return;

    const parsed = parseCurl(text);
    if (parsed?.url) {
      event.preventDefault();
      applyCurl(parsed);
    }
  };

  const handleUrlBlur = () => {
    if (!isCurlCommand(request.url)) return;
    const parsed = parseCurl(request.url);
    if (parsed?.url) applyCurl(parsed);
  };

  const handleTryExample = (example) => {
    const payload = blankRequest({
      method: example.method,
      url: example.url,
      body: example.body || '',
      bodyType: example.bodyType || 'json',
    });

    request.loadRequest(payload);
    auth.resetAuth();
    setPreRequestScript('');
    setTestScript('');
    setResponse(null);
    setTestResults([]);
    collections.setSelectedRequest(null);
    sendRequest({ ...payload, auth: { authType: 'none' }, preRequestScript: '', testScript: '' });
  };

  const handleLoadRequest = (savedRequest) => {
    request.loadRequest(savedRequest);
    auth.loadAuth(savedRequest);
    setPreRequestScript(savedRequest.preRequestScript || '');
    setTestScript(savedRequest.testScript || '');
    setResponse(null);
    setTestResults([]);
    setActiveTab('params');
  };

  const handlePaletteRequest = (collection, folder, savedRequest) => {
    collections.setSelectedCollection(collection);
    collections.setSelectedFolder(folder);
    collections.setSelectedRequest(savedRequest);
    handleLoadRequest(savedRequest);
  };

  const handleNewRequest = () => {
    request.resetRequest();
    auth.resetAuth();
    setPreRequestScript('');
    setTestScript('');
    setResponse(null);
    setTestResults([]);
    setActiveTab('params');
    collections.setSelectedRequest(null);
    notify('New request ready', 'info');
  };

  const handleLoadHistory = (item) => {
    request.setMethod(item.method || 'GET');
    request.setUrl(item.url || '');
    setResponse(null);
    setTestResults([]);
    collections.setSelectedRequest(null);
    setSidePanel(null);
    notify(`Loaded ${item.method || 'GET'} from history`, 'info');
  };

  const openSaveModal = () => {
    const editing = Boolean(collections.selectedRequest);
    setSaveName(collections.selectedRequest?.name || 'Untitled request');
    setSaveCollectionId(
      collections.selectedCollection?.id || collections.collections[0]?.id || ''
    );
    setSaveFolderId(editing ? collections.selectedFolder?.id || '' : '');
    setShowSaveModal(true);
  };

  const handleSaveRequest = (event) => {
    event?.preventDefault();
    const name = saveName.trim() || 'Untitled request';
    const requestData = {
      name,
      ...request.getRequestData(),
      ...auth.getAuthData(),
      preRequestScript,
      testScript,
    };

    if (collections.selectedRequest) {
      const collectionId = collections.selectedCollection?.id;
      if (!collectionId) {
        notify('Select a collection before updating the request.', 'error');
        return;
      }

      const folderId = collections.selectedFolder?.id || null;
      collections.updateRequest(
        collectionId,
        folderId,
        collections.selectedRequest.id,
        requestData
      );
      collections.setSelectedRequest({ ...collections.selectedRequest, ...requestData });
      notify(`Updated “${name}”`, 'success');
      setShowSaveModal(false);
      return;
    }

    const targetCollection =
      collections.collections.find((collection) => collection.id === saveCollectionId) ||
      collections.selectedCollection;

    if (!targetCollection) {
      notify('Create a collection from the sidebar first.', 'error');
      return;
    }

    const folderId = saveFolderId || null;
    const saved = collections.saveRequest(targetCollection.id, folderId, requestData);
    const targetFolder = folderId
      ? targetCollection.folders.find((folder) => folder.id === folderId) || null
      : null;

    collections.setSelectedCollection(targetCollection);
    collections.setSelectedFolder(targetFolder);
    collections.setSelectedRequest(saved);
    notify(`Saved “${name}”`, 'success');
    setShowSaveModal(false);
  };

  // Central keyboard shortcuts
  const stateRef = useRef({});
  stateRef.current = { sendRequest, openSaveModal, handleNewRequest, tabs: [] };

  const tabs = useMemo(() => {
    const list = [
      {
        id: 'params',
        label: 'Params',
        meta: request.params.filter((param) => param.enabled && param.key.trim()).length || '',
      },
      {
        id: 'authorization',
        label: 'Auth',
        meta: auth.authType === 'none' ? '' : auth.authType.toUpperCase(),
        accent: auth.authType !== 'none',
      },
      {
        id: 'headers',
        label: 'Headers',
        meta: request.headers.filter((header) => header.enabled && header.key.trim()).length || '',
      },
    ];

    if (bodyCapable) {
      const bodyHasContent =
        request.bodyType === 'form'
          ? request.formParams.some((param) => param.enabled && param.key.trim())
          : Boolean(request.body.trim());

      list.push({
        id: 'body',
        label: 'Body',
        meta: request.bodyType.toUpperCase(),
        accent: bodyHasContent,
      });
    }

    const testCount = testScript.split('\n').filter((line) => line.trim()).length;
    list.push({
      id: 'tests',
      label: 'Tests',
      meta: testCount || '',
      accent: testCount > 0,
    });
    list.push({ id: 'code', label: 'Code' });
    return list;
  }, [
    auth.authType,
    bodyCapable,
    request.body,
    request.bodyType,
    request.formParams,
    request.headers,
    request.params,
    testScript,
  ]);

  stateRef.current.tabs = tabs;

  useEffect(() => {
    const handleKeyDown = (event) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const current = stateRef.current;

      if (mod && key === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (mod && event.key === 'Enter') {
        event.preventDefault();
        current.sendRequest();
      } else if (mod && key === 's') {
        event.preventDefault();
        current.openSaveModal();
      } else if (mod && key === 'n') {
        event.preventDefault();
        current.handleNewRequest();
      } else if (mod && key === 'b') {
        event.preventDefault();
        setShowSidebar((visible) => !visible);
      } else if (mod && event.shiftKey && key === 'c') {
        event.preventDefault();
        setCurlModalOpen(true);
      } else if (event.altKey && /^[1-9]$/.test(event.key)) {
        const tab = current.tabs[Number(event.key) - 1];
        if (tab) {
          event.preventDefault();
          setActiveTab(tab.id);
        }
      } else if (event.key === '?' && !mod && !isTypingTarget(event.target)) {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (event.key === 'Escape') {
        setSidePanel(null);
        setCurlModalOpen(false);
        setShortcutsOpen(false);
        setShowSaveModal(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const generatedCode = generateCode({
    method: request.method,
    url: buildUrl(request.url, request.params, environment.replaceEnvVars),
    headers: request.headers,
    body: request.body,
    bodyType: request.bodyType,
    formParams: request.formParams,
    authHeaders: buildAuthHeaders(auth.getAuthData(), environment.replaceEnvVars),
    replaceEnvVars: environment.replaceEnvVars,
    language: codeLanguage,
  });

  const paletteActions = [
    {
      id: 'action-new',
      label: 'New request',
      hint: 'Reset the editor and start clean',
      icon: 'plus',
      group: 'Actions',
      shortcut: 'Ctrl N',
      run: handleNewRequest,
    },
    {
      id: 'action-curl',
      label: 'Import cURL command',
      hint: 'Autofill method, URL, headers and body',
      icon: 'terminal',
      group: 'Actions',
      shortcut: 'Ctrl ⇧ C',
      run: () => setCurlModalOpen(true),
    },
    {
      id: 'action-env',
      label: settings.useProxy ? 'Environment & proxy' : 'Environment variables',
      hint: 'Variables and request routing',
      icon: 'braces',
      group: 'Actions',
      run: () => setSidePanel('env'),
    },
    {
      id: 'action-history',
      label: 'Recent requests',
      hint: 'Open the run log',
      icon: 'history',
      group: 'Actions',
      run: () => setSidePanel('history'),
    },
    {
      id: 'action-routing',
      label: settings.useProxy ? 'Switch to direct mode' : 'Switch to proxy mode',
      hint: settings.useProxy
        ? 'Bypass the worker and let the browser call the API'
        : 'Route requests through the local worker',
      icon: 'wifi',
      group: 'Actions',
      run: () => {
        updateSetting('useProxy', !settings.useProxy);
        notify(settings.useProxy ? 'Direct mode enabled' : 'Proxy mode enabled', 'info');
      },
    },
    {
      id: 'action-save',
      label: 'Save current request',
      hint: 'Store it in a collection',
      icon: 'save',
      group: 'Actions',
      shortcut: 'Ctrl S',
      run: openSaveModal,
    },
  ];

  const selectedCollection = collections.selectedCollection;
  const saveCollection = collections.collections.find(
    (collection) => collection.id === saveCollectionId
  );
  const saveFolders = saveCollection?.folders || [];
  const toastIcon = toast?.tone === 'error' ? 'alert' : toast?.tone === 'warn' ? 'alert' : 'check';

  return (
    <div className="app">
      <Header
        envCount={environment.activeCount}
        proxyOn={settings.useProxy}
        selectedName={collections.selectedRequest?.name}
        selectedMethod={collections.selectedRequest?.method || request.method}
        onOpenEnv={() => setSidePanel('env')}
        onOpenHistory={() => setSidePanel('history')}
        onOpenCurl={() => setCurlModalOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onToggleSidebar={() => setShowSidebar((visible) => !visible)}
      />

      <div className="app-body">
        {showSidebar && (
          <Sidebar
            collections={collections.collections}
            selectedCollection={collections.selectedCollection}
            setSelectedCollection={collections.setSelectedCollection}
            selectedFolder={collections.selectedFolder}
            setSelectedFolder={collections.setSelectedFolder}
            selectedRequest={collections.selectedRequest}
            setSelectedRequest={collections.setSelectedRequest}
            createCollection={collections.createCollection}
            createFolder={collections.createFolder}
            renameCollection={collections.renameCollection}
            renameFolder={collections.renameFolder}
            deleteCollection={collections.deleteCollection}
            deleteFolder={collections.deleteFolder}
            deleteRequest={collections.deleteRequest}
            duplicateRequest={collections.duplicateRequest}
            renameRequest={collections.renameRequest}
            onLoadRequest={handleLoadRequest}
            onNewRequest={handleNewRequest}
            importCollection={collections.importCollection}
            exportCollection={collections.exportCollection}
            onImportCurl={() => setCurlModalOpen(true)}
            onNotify={notify}
            onCloseMobile={() => {
              if (window.innerWidth <= 980) setShowSidebar(false);
            }}
          />
        )}

        <main className="workbench">
          <section className="request-pane pane">
            <div className="pane-head request-head">
              <div className="request-head-copy">
                <span className="eyebrow">REQUEST</span>
                <h2>{collections.selectedRequest?.name || 'Untitled request'}</h2>
                <span className="request-location">
                  {selectedCollection ? selectedCollection.name : 'No collection'}
                  {collections.selectedFolder ? ` / ${collections.selectedFolder.name}` : ''}
                </span>
              </div>

              <div className="request-head-actions">
                <span className={`save-state ${collections.selectedRequest ? 'is-saved' : ''}`}>
                  <span className="save-state-dot" />
                  {collections.selectedRequest ? 'SAVED LOCALLY' : 'UNSAVED'}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={openSaveModal}
                  disabled={!request.url.trim()}
                >
                  <Icon name="save" size={14} /> Save
                </button>
              </div>
            </div>

            <div className="request-bar">
              <select
                className="select method-select"
                value={request.method}
                onChange={(event) => request.setMethod(event.target.value)}
                aria-label="HTTP method"
              >
                {HTTP_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>

              <div className="url-shell">
                <Icon name="link" size={15} className="url-icon" />
                <input
                  type="text"
                  className="input url-input"
                  placeholder="Enter a URL or paste a cURL command…"
                  value={request.url}
                  onChange={handleUrlChange}
                  onPaste={handleUrlPaste}
                  onBlur={handleUrlBlur}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') sendRequest();
                  }}
                  spellCheck={false}
                  aria-label="Request URL"
                />
              </div>

              <button
                type="button"
                className={`btn btn-primary send-btn ${loading ? 'is-loading' : ''}`}
                onClick={() => sendRequest()}
                disabled={!request.url.trim() || loading}
                aria-busy={loading}
              >
                {loading ? (
                  <>
                    <span className="send-spinner" />
                    Sending
                  </>
                ) : (
                  <>
                    <Icon name="send" size={15} strokeWidth={2.2} />
                    Send
                  </>
                )}
              </button>
            </div>

            <nav className="request-tabs" aria-label="Request editor">
              {tabs.map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  className={`request-tab ${activeTab === tab.id ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                  aria-selected={activeTab === tab.id}
                  role="tab"
                >
                  <span>{tab.label}</span>
                  {tab.meta !== '' && tab.meta !== undefined && (
                    <span className={`tab-count ${tab.accent ? 'is-accent' : ''}`}>{tab.meta}</span>
                  )}
                </button>
              ))}
            </nav>

            <RequestTabs
              activeTab={activeTab}
              request={request}
              auth={auth}
              preRequestScript={preRequestScript}
              setPreRequestScript={setPreRequestScript}
              testScript={testScript}
              setTestScript={setTestScript}
              codeLanguage={codeLanguage}
              setCodeLanguage={setCodeLanguage}
              generatedCode={generatedCode}
              onNotify={notify}
            />
          </section>

          {loading && !response ? (
            <section className="response-pane pane response-loading-pane" aria-busy="true">
              <div className="pane-head">
                <div>
                  <span className="eyebrow">RESPONSE</span>
                  <h2>Awaiting the wire</h2>
                </div>
                <span className="mini-readout">IN FLIGHT</span>
              </div>
              <div className="response-loading">
                <span className="signal-loader" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <p>Sending {request.method} request…</p>
                <span>{settings.useProxy ? 'routing through the proxy worker' : 'calling the API directly'}</span>
              </div>
            </section>
          ) : (
            <ResponseViewer
              response={response}
              testResults={testResults}
              onTryExample={handleTryExample}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <SidePanel
        panel={sidePanel}
        onClose={() => setSidePanel(null)}
        environment={environment}
        settings={settings}
        updateSetting={updateSetting}
        resetSettings={resetSettings}
        history={history.history}
        onLoadHistory={handleLoadHistory}
        onClearHistory={history.clearHistory}
        onRemoveHistory={history.removeHistoryItem}
        onNotify={notify}
      />

      {paletteOpen && (
        <CommandPalette
          open
          onClose={() => setPaletteOpen(false)}
          collections={collections.collections}
          onLoadRequest={handlePaletteRequest}
          actions={paletteActions}
        />
      )}

      {curlModalOpen && (
        <CurlImportModal
          onClose={() => setCurlModalOpen(false)}
          onImport={handleCurlImport}
        />
      )}

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {showSaveModal && (
        <div className="overlay" onMouseDown={() => setShowSaveModal(false)}>
          <form
            className="dialog save-dialog"
            onSubmit={handleSaveRequest}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="dialog-head">
              <span className="eyebrow">SAVE / REQUEST</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowSaveModal(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>

            <h2>{collections.selectedRequest ? 'Update request' : 'Save request'}</h2>
            <p className="dialog-description">
              {collections.selectedRequest
                ? 'The saved copy in your collection will be replaced with the current editor state.'
                : 'Store this request so you can run it again without rebuilding it.'}
            </p>

            <label className="field">
              <span className="field-label">Request name</span>
              <input
                className="input"
                value={saveName}
                onChange={(event) => setSaveName(event.target.value)}
                placeholder="e.g. Fetch latest posts"
                autoFocus
                spellCheck={false}
              />
            </label>

            {!collections.selectedRequest && (
              <>
                {collections.collections.length === 0 ? (
                  <p className="inline-status is-bad">
                    <Icon name="alert" size={13} />
                    Create a collection from the sidebar before saving.
                  </p>
                ) : (
                  <div className="form-grid two-col">
                    <label className="field">
                      <span className="field-label">Collection</span>
                      <select
                        className="select"
                        value={saveCollectionId}
                        onChange={(event) => {
                          setSaveCollectionId(event.target.value);
                          setSaveFolderId('');
                        }}
                      >
                        {collections.collections.map((collection) => (
                          <option key={collection.id} value={collection.id}>
                            {collection.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span className="field-label">Folder</span>
                      <select
                        className="select"
                        value={saveFolderId}
                        onChange={(event) => setSaveFolderId(event.target.value)}
                        disabled={saveFolders.length === 0}
                      >
                        <option value="">Collection root</option>
                        {saveFolders.map((folder) => (
                          <option key={folder.id} value={folder.id}>
                            {folder.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </>
            )}

            <div className="dialog-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowSaveModal(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!collections.selectedRequest && collections.collections.length === 0}
              >
                <Icon name="save" size={14} /> {collections.selectedRequest ? 'Update' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          <Icon name={toastIcon} size={15} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

export default App;
