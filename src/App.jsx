import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import RequestTabBar from './components/RequestTabBar';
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
import { buildUrl, isTypingTarget, uniqueId } from './utils/helpers';
import { runPreRequestScript, runTests, sendApiRequest } from './services/apiService';
import { generateCode } from './utils/codeGenerator';
import { isCurlCommand, parseCurl } from './utils/curlParser';

const EMPTY_ROW = () => ({ key: '', value: '', enabled: true });
const EMPTY_FORM_ROW = () => ({ key: '', value: '', type: 'text', file: null, enabled: true });
const BODY_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
const SIDEBAR_BREAKPOINT = 980;

const wideViewport = () =>
  typeof window === 'undefined' ? true : window.innerWidth > SIDEBAR_BREAKPOINT;
const compactViewport = () =>
  typeof window === 'undefined' ? false : window.innerWidth <= SIDEBAR_BREAKPOINT;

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

const blankAuth = () => ({
  authType: 'none',
  bearerToken: '',
  basicUsername: '',
  basicPassword: '',
  apiKeyHeader: 'X-API-Key',
  apiKeyValue: '',
});

// Saved requests store auth fields at the top level; pasted cURL commands keep
// them under `auth`. Accept either shape.
const authFromRequest = (source = {}) => {
  const nested = source.auth || {};
  return {
    authType: source.authType || nested.authType || 'none',
    bearerToken: source.bearerToken || nested.bearerToken || '',
    basicUsername: source.basicUsername || nested.basicUsername || '',
    basicPassword: source.basicPassword || nested.basicPassword || '',
    apiKeyHeader: source.apiKeyHeader || nested.apiKeyHeader || 'X-API-Key',
    apiKeyValue: source.apiKeyValue || nested.apiKeyValue || '',
  };
};

const requestFromSaved = (saved = {}) => ({
  method: saved.method || 'GET',
  url: saved.url || '',
  params: Array.isArray(saved.params) ? saved.params : [EMPTY_ROW()],
  headers: Array.isArray(saved.headers) ? saved.headers : [EMPTY_ROW()],
  body: saved.body || '',
  bodyType: saved.bodyType || 'json',
  formParams: Array.isArray(saved.formParams) ? saved.formParams : [EMPTY_FORM_ROW()],
});

const titleFromRequest = (data = {}) => {
  if (data.savedRequestName) return data.savedRequestName;

  const url = String(data.request?.url || '').trim();
  if (!url) return 'New request';

  const label = url
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split('?')[0]
    .replace(/\/$/, '');

  return label.length > 44 ? `${label.slice(0, 44)}…` : label;
};

const findSavedRequest = (collections, requestId) => {
  if (!requestId) return null;

  for (const collection of collections) {
    const direct = (collection.requests || []).find((item) => item.id === requestId);
    if (direct) return { collection, folder: null, request: direct };

    for (const folder of collection.folders || []) {
      const nested = (folder.requests || []).find((item) => item.id === requestId);
      if (nested) return { collection, folder, request: nested };
    }
  }

  return null;
};

const createTab = (requestData, authData = blankAuth(), overrides = {}) => ({
  id: uniqueId(),
  title: 'New request',
  savedRequestId: null,
  savedRequestName: '',
  collectionId: null,
  folderId: null,
  request: requestData || blankRequest(),
  auth: authData || blankAuth(),
  preRequestScript: '',
  testScript: '',
  response: null,
  testResults: [],
  loading: false,
  editorTab: 'params',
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
  const [showSidebar, setShowSidebar] = useState(wideViewport);
  const [isCompact, setIsCompact] = useState(compactViewport);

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

  // Open request tabs. The live hooks above always reflect the active tab; each
  // tab keeps a snapshot so switching back restores its own edits and response.
  const [requestTabs, setRequestTabs] = useState(() => [createTab(blankRequest(), blankAuth())]);
  const [activeRequestTabId, setActiveRequestTabId] = useState(() => requestTabs[0].id);
  const activeRequestTabIdRef = useRef(requestTabs[0].id);

  // Toast
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const request = useRequest();
  const auth = useAuth();
  const collections = useCollections();
  const environment = useEnvironment();
  const history = useHistory();
  const { settings, updateSetting } = useSettings();

  const notify = useCallback((message, tone = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ message, tone, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Open the collections rail on desktop and tuck it away on narrow screens.
  // Resizing across the breakpoint flips it automatically; staying on the same
  // side keeps whatever the user chose.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let wasWide = wideViewport();

    const handleResize = () => {
      const wide = wideViewport();
      setIsCompact(!wide);

      if (wide !== wasWide) {
        wasWide = wide;
        setShowSidebar(wide);
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    activeRequestTabIdRef.current = activeRequestTabId;
  }, [activeRequestTabId]);

  // Update one tab's snapshot. Live editor state is only touched when that tab
  // is still active, so late responses never leak into another tab.
  const patchTab = (tabId, patch) => {
    setRequestTabs((previous) =>
      previous.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab))
    );

    if (tabId !== activeRequestTabIdRef.current) return;
    if ('response' in patch) setResponse(patch.response);
    if ('testResults' in patch) setTestResults(patch.testResults);
    if ('loading' in patch) setLoading(patch.loading);
  };

  const captureActiveTab = () => {
    const tabId = activeRequestTabIdRef.current;
    const data = {
      request: request.getRequestData(),
      auth: auth.getAuthData(),
      preRequestScript,
      testScript,
      response,
      testResults,
      loading,
      editorTab: activeTab,
      savedRequestId: collections.selectedRequest?.id || null,
      savedRequestName: collections.selectedRequest?.name || '',
      collectionId: collections.selectedCollection?.id || null,
      folderId: collections.selectedFolder?.id || null,
    };

    data.title = titleFromRequest(data);
    setRequestTabs((previous) =>
      previous.map((tab) => (tab.id === tabId ? { ...tab, ...data } : tab))
    );
    return data;
  };

  const loadTab = (tab) => {
    if (!tab) return;

    const located = findSavedRequest(collections.collections, tab.savedRequestId);
    const collection =
      located?.collection ||
      collections.collections.find((item) => item.id === tab.collectionId) ||
      null;
    const folder =
      located?.folder ||
      (collection?.folders || []).find((item) => item.id === tab.folderId) ||
      null;

    request.loadRequest(tab.request);
    auth.loadAuth(tab.auth);
    setPreRequestScript(tab.preRequestScript || '');
    setTestScript(tab.testScript || '');
    setResponse(tab.response ?? null);
    setTestResults(tab.testResults || []);
    setLoading(Boolean(tab.loading));
    setActiveTab(tab.editorTab || 'params');
    collections.setSelectedCollection(collection);
    collections.setSelectedFolder(folder);
    collections.setSelectedRequest(located?.request || null);

    activeRequestTabIdRef.current = tab.id;
    setActiveRequestTabId(tab.id);
  };

  const switchRequestTab = (tabId) => {
    if (!tabId || tabId === activeRequestTabIdRef.current) return;

    const target = requestTabs.find((tab) => tab.id === tabId);
    if (!target) return;

    captureActiveTab();
    loadTab(target);
  };

  const closeRequestTab = (tabId) => {
    const index = requestTabs.findIndex((tab) => tab.id === tabId);
    if (index === -1) return;

    // Keep one tab open at all times, like Postman. Closing the last one resets
    // it to a fresh request instead of leaving an empty workspace.
    if (requestTabs.length === 1) {
      const tab = createTab(blankRequest(), blankAuth(), { id: tabId });
      setRequestTabs([tab]);
      loadTab(tab);
      return;
    }

    const remaining = requestTabs.filter((tab) => tab.id !== tabId);
    setRequestTabs(remaining);

    if (tabId === activeRequestTabIdRef.current) {
      loadTab(remaining[Math.min(index, remaining.length - 1)]);
    }
  };

  const editorIsBlank = () => {
    const data = request.getRequestData();
    const hasRowContent = (rows = []) =>
      rows.some((row) => String(row.key || '').trim() || String(row.value || '').trim());

    return (
      !response &&
      testResults.length === 0 &&
      !preRequestScript.trim() &&
      !testScript.trim() &&
      !collections.selectedRequest &&
      auth.authType === 'none' &&
      data.method === 'GET' &&
      !data.url.trim() &&
      !data.body.trim() &&
      !hasRowContent(data.params) &&
      !hasRowContent(data.headers) &&
      !hasRowContent(data.formParams)
    );
  };

  const bodyCapable = BODY_METHODS.includes(request.method);

  // Methods without a body keep showing Params even if the previous tab was
  // Body; deriving it avoids an extra state update in an effect.
  const editorTab = !bodyCapable && activeTab === 'body' ? 'params' : activeTab;

  const sendRequest = async (overrides = {}) => {
    const tabId = activeRequestTabIdRef.current;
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

    patchTab(tabId, { loading: true, response: null, testResults: [] });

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
        followRedirects: settings.followRedirects,
        ignoreSslErrors: settings.ignoreSslErrors,
      });

      const results = runTests(responseData, snapshot.testScript);
      patchTab(tabId, { response: responseData, testResults: results, loading: false });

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
      const errorResponse = {
        error: true,
        message: error.message,
        timestamp: new Date().toISOString(),
        requestMethod: snapshot.method,
        requestUrl: finalUrl,
      };

      patchTab(tabId, { response: errorResponse, testResults: [], loading: false });
      history.addToHistory({
        method: snapshot.method,
        url: finalUrl,
        timestamp: new Date().toISOString(),
        status: null,
        duration: null,
      });
      notify(error.message, 'error');
    }
  };

  const applyCurl = (parsed, { send = false } = {}) => {
    const requestData = requestFromSaved(parsed);
    const authData = authFromRequest(parsed);
    const title = titleFromRequest({ request: requestData });
    const reuseBlankTab = editorIsBlank();

    let tab;
    if (reuseBlankTab) {
      tab = createTab(requestData, authData, {
        id: activeRequestTabIdRef.current,
        title,
      });
      setRequestTabs((previous) =>
        previous.map((item) => (item.id === tab.id ? tab : item))
      );
    } else {
      tab = createTab(requestData, authData, { title });
      captureActiveTab();
      setRequestTabs((previous) => [...previous, tab]);
    }

    loadTab(tab);
    notify(`cURL parsed · ${parsed.method} ${parsed.url || ''}`.trim(), 'success');

    if (send) {
      sendRequest({ ...requestData, auth: authData, preRequestScript: '', testScript: '' });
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

    const tab = createTab(payload, blankAuth(), {
      title: titleFromRequest({ request: payload }),
    });

    captureActiveTab();
    setRequestTabs((previous) => [...previous, tab]);
    loadTab(tab);
    sendRequest({ ...payload, auth: blankAuth(), preRequestScript: '', testScript: '' });
  };

  const handleLoadRequest = (savedRequest, context = {}) => {
    if (!savedRequest) return;

    // Reuse an already-open tab for the same saved request instead of stacking
    // duplicates of the same collection entry.
    const existing = requestTabs.find((tab) => tab.savedRequestId === savedRequest.id);
    if (existing) {
      switchRequestTab(existing.id);
      return;
    }

    const collection = context.collection || collections.selectedCollection || null;
    const folder = context.folder ?? collections.selectedFolder ?? null;

    const tab = createTab(requestFromSaved(savedRequest), authFromRequest(savedRequest), {
      title: savedRequest.name || 'Untitled request',
      savedRequestId: savedRequest.id,
      savedRequestName: savedRequest.name || '',
      collectionId: collection?.id || null,
      folderId: folder?.id || null,
      preRequestScript: savedRequest.preRequestScript || '',
      testScript: savedRequest.testScript || '',
    });

    captureActiveTab();
    setRequestTabs((previous) => [...previous, tab]);
    loadTab(tab);
  };

  const handlePaletteRequest = (collection, folder, savedRequest) => {
    handleLoadRequest(savedRequest, { collection, folder });
  };

  const handleNewRequest = () => {
    const tab = createTab(blankRequest(), blankAuth());

    captureActiveTab();
    setRequestTabs((previous) => [...previous, tab]);
    loadTab(tab);
    notify('New request tab ready', 'info');
  };

  const handleLoadHistory = (item) => {
    const method = item.method || 'GET';
    request.setMethod(method);
    request.setUrl(item.url || '');
    setResponse(null);
    setTestResults([]);
    collections.setSelectedRequest(null);
    setSidePanel(null);

    const tabId = activeRequestTabIdRef.current;
    setRequestTabs((previous) =>
      previous.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              response: null,
              testResults: [],
              loading: false,
              savedRequestId: null,
              savedRequestName: '',
              title: titleFromRequest({ request: { ...tab.request, method, url: item.url || '' } }),
            }
          : tab
      )
    );
    notify(`Loaded ${method} from history`, 'info');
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
      setRequestTabs((previous) =>
        previous.map((tab) =>
          tab.id === activeRequestTabIdRef.current
            ? {
                ...tab,
                savedRequestId: collections.selectedRequest.id,
                savedRequestName: name,
                title: name,
                collectionId,
                folderId,
              }
            : tab
        )
      );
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
    setRequestTabs((previous) =>
      previous.map((tab) =>
        tab.id === activeRequestTabIdRef.current
          ? {
              ...tab,
              savedRequestId: saved.id,
              savedRequestName: saved.name,
              title: saved.name,
              collectionId: targetCollection.id,
              folderId,
            }
          : tab
      )
    );
    notify(`Saved “${name}”`, 'success');
    setShowSaveModal(false);
  };

  // Central keyboard shortcuts
  const stateRef = useRef({});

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

  useEffect(() => {
    stateRef.current = {
      sendRequest,
      openSaveModal,
      handleNewRequest,
      switchRequestTab,
      requestTabs,
      tabs,
    };
  });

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
        const tab = current.requestTabs[Number(event.key) - 1];
        if (tab) {
          event.preventDefault();
          current.switchRequestTab(tab.id);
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

  const activeRequestTitle = titleFromRequest({
    request: request.getRequestData(),
    savedRequestName: collections.selectedRequest?.name || '',
  });

  const requestTabBarItems = requestTabs.map((tab) =>
    tab.id === activeRequestTabId
      ? { id: tab.id, method: request.method, title: activeRequestTitle }
      : {
          id: tab.id,
          method: tab.request?.method || 'GET',
          title: tab.title || 'New request',
        }
  );

  const paletteActions = [
    {
      id: 'action-new',
      label: 'New request',
      hint: 'Open a new request tab',
      icon: 'plus',
      group: 'Actions',
      shortcut: 'Ctrl N',
      run: handleNewRequest,
    },
    {
      id: 'action-env',
      label: 'Environment variables',
      hint: 'Variables and request behavior',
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
        selectedName={activeRequestTitle}
        selectedMethod={request.method}
        onOpenEnv={() => setSidePanel('env')}
        onOpenHistory={() => setSidePanel('history')}
        onOpenCurl={() => setCurlModalOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onToggleSidebar={() => setShowSidebar((visible) => !visible)}
      />

      <div className="app-body">
        {showSidebar && isCompact && (
          <button
            type="button"
            className="sidebar-scrim"
            aria-label="Close collections"
            onClick={() => setShowSidebar(false)}
          />
        )}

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
            onNotify={notify}
            onCloseMobile={() => {
              if (isCompact) setShowSidebar(false);
            }}
          />
        )}

        <div className="workspace">
          <RequestTabBar
            tabs={requestTabBarItems}
            activeId={activeRequestTabId}
            onSelect={switchRequestTab}
            onClose={closeRequestTab}
            onNew={handleNewRequest}
          />

          <main className="workbench">
            <section className="request-pane pane">
              <div className="pane-head request-head">
                <div className="request-head-copy">
                  <span className="eyebrow">REQUEST</span>
                  <h2>{activeRequestTitle}</h2>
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
                    className={`request-tab ${editorTab === tab.id ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(tab.id)}
                    aria-selected={editorTab === tab.id}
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
                activeTab={editorTab}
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
                  <span>awaiting response headers</span>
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
      </div>

      <SidePanel
        panel={sidePanel}
        onClose={() => setSidePanel(null)}
        environment={environment}
        settings={settings}
        updateSetting={updateSetting}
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
