import { useState } from 'react';
import { uniqueId } from '../utils/helpers';

const STORAGE_KEY = 'apiCollections';

const normalizeRequest = (request) => ({
  ...request,
  id: request.id || uniqueId(),
  name: request.name || 'Untitled Request',
  params: Array.isArray(request.params) ? request.params : [],
  headers: Array.isArray(request.headers) ? request.headers : [],
  formParams: Array.isArray(request.formParams) ? request.formParams : [],
});

const normalizeFolder = (folder) => ({
  ...folder,
  id: folder.id || uniqueId(),
  name: folder.name || 'Untitled Folder',
  requests: Array.isArray(folder.requests) ? folder.requests.map(normalizeRequest) : [],
});

const normalizeCollection = (collection) => ({
  ...collection,
  id: collection.id || uniqueId(),
  name: collection.name || 'Untitled Collection',
  folders: Array.isArray(collection.folders) ? collection.folders.map(normalizeFolder) : [],
  requests: Array.isArray(collection.requests) ? collection.requests.map(normalizeRequest) : [],
});

const loadCollections = () => {
  if (typeof window === 'undefined') return [];
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.map(normalizeCollection) : [];
  } catch {
    // A corrupt localStorage entry should not prevent the app from loading.
    return [];
  }
};

export const useCollections = () => {
  const [collections, setCollections] = useState(loadCollections);
  const [selectedCollection, setSelectedCollection] = useState(null);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [selectedRequest, setSelectedRequest] = useState(null);

  const commit = (updater) => {
    setCollections((previous) => {
      const next = updater(previous);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const createCollection = (name) => {
    const newCollection = {
      id: uniqueId(),
      name: name.trim() || 'Untitled Collection',
      folders: [],
      requests: [],
      createdAt: new Date().toISOString(),
    };
    commit((previous) => [...previous, newCollection]);
    return newCollection;
  };

  const renameCollection = (collectionId, name) => {
    commit((previous) =>
      previous.map((collection) =>
        collection.id === collectionId ? { ...collection, name: name.trim() || collection.name } : collection
      )
    );
  };

  const deleteCollection = (collectionId) => {
    commit((previous) => previous.filter((collection) => collection.id !== collectionId));
    if (selectedCollection?.id === collectionId) {
      setSelectedCollection(null);
      setSelectedFolder(null);
      setSelectedRequest(null);
    }
  };

  const createFolder = (collectionId, name) => {
    const newFolder = {
      id: uniqueId(),
      name: name.trim() || 'Untitled Folder',
      requests: [],
      createdAt: new Date().toISOString(),
    };

    commit((previous) =>
      previous.map((collection) =>
        collection.id === collectionId
          ? { ...collection, folders: [...collection.folders, newFolder] }
          : collection
      )
    );

    return newFolder;
  };

  const renameFolder = (collectionId, folderId, name) => {
    commit((previous) =>
      previous.map((collection) =>
        collection.id === collectionId
          ? {
              ...collection,
              folders: collection.folders.map((folder) =>
                folder.id === folderId ? { ...folder, name: name.trim() || folder.name } : folder
              ),
            }
          : collection
      )
    );
  };

  const deleteFolder = (collectionId, folderId) => {
    commit((previous) =>
      previous.map((collection) =>
        collection.id === collectionId
          ? { ...collection, folders: collection.folders.filter((folder) => folder.id !== folderId) }
          : collection
      )
    );

    if (selectedFolder?.id === folderId) {
      setSelectedFolder(null);
      setSelectedRequest(null);
    }
  };

  const saveRequest = (collectionId, folderId, requestData) => {
    const newRequest = normalizeRequest({
      ...requestData,
      id: uniqueId(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    commit((previous) =>
      previous.map((collection) => {
        if (collection.id !== collectionId) return collection;

        if (folderId) {
          return {
            ...collection,
            folders: collection.folders.map((folder) =>
              folder.id === folderId
                ? { ...folder, requests: [...folder.requests, newRequest] }
                : folder
            ),
          };
        }

        return { ...collection, requests: [...collection.requests, newRequest] };
      })
    );

    return newRequest;
  };

  const updateRequest = (collectionId, folderId, requestId, requestData) => {
    const patch = { ...requestData, updatedAt: new Date().toISOString() };

    commit((previous) =>
      previous.map((collection) => {
        if (collection.id !== collectionId) return collection;

        if (folderId) {
          return {
            ...collection,
            folders: collection.folders.map((folder) =>
              folder.id === folderId
                ? {
                    ...folder,
                    requests: folder.requests.map((request) =>
                      request.id === requestId ? { ...request, ...patch } : request
                    ),
                  }
                : folder
            ),
          };
        }

        return {
          ...collection,
          requests: collection.requests.map((request) =>
            request.id === requestId ? { ...request, ...patch } : request
          ),
        };
      })
    );

    if (selectedRequest?.id === requestId) {
      setSelectedRequest((previous) => (previous ? { ...previous, ...patch } : previous));
    }
  };

  const renameRequest = (collectionId, folderId, requestId, name) => {
    const nextName = name.trim() || 'Untitled Request';
    updateRequest(collectionId, folderId, requestId, { name: nextName });

    if (selectedRequest?.id === requestId) {
      setSelectedRequest((previous) => (previous ? { ...previous, name: nextName } : previous));
    }
  };

  const deleteRequest = (collectionId, folderId, requestId) => {
    commit((previous) =>
      previous.map((collection) => {
        if (collection.id !== collectionId) return collection;

        if (folderId) {
          return {
            ...collection,
            folders: collection.folders.map((folder) =>
              folder.id === folderId
                ? { ...folder, requests: folder.requests.filter((request) => request.id !== requestId) }
                : folder
            ),
          };
        }

        return {
          ...collection,
          requests: collection.requests.filter((request) => request.id !== requestId),
        };
      })
    );

    if (selectedRequest?.id === requestId) {
      setSelectedRequest(null);
    }
  };

  const duplicateRequest = (collectionId, folderId, requestId) => {
    const collection = collections.find((item) => item.id === collectionId);
    const folder = folderId ? collection?.folders.find((item) => item.id === folderId) : null;
    const source = folder
      ? folder.requests.find((request) => request.id === requestId)
      : collection?.requests.find((request) => request.id === requestId);

    if (!source) return null;

    const duplicated = normalizeRequest({
      ...source,
      id: uniqueId(),
      name: `${source.name || 'Request'} copy`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    commit((previous) =>
      previous.map((item) => {
        if (item.id !== collectionId) return item;

        if (folderId) {
          return {
            ...item,
            folders: item.folders.map((folderItem) =>
              folderItem.id === folderId
                ? { ...folderItem, requests: [...folderItem.requests, duplicated] }
                : folderItem
            ),
          };
        }

        return { ...item, requests: [...item.requests, duplicated] };
      })
    );

    return duplicated;
  };

  const importCollection = (data) => {
    const incoming = Array.isArray(data) ? data : [data];
    const imported = incoming
      .filter((item) => item && typeof item === 'object' && item.name)
      .map(normalizeCollection);

    if (imported.length === 0) {
      throw new Error('The selected file does not contain a collection.');
    }

    commit((previous) => [...previous, ...imported]);
    return imported;
  };

  const exportCollection = (collectionId) =>
    collections.find((collection) => collection.id === collectionId) || null;

  return {
    collections,
    selectedCollection,
    setSelectedCollection,
    selectedFolder,
    setSelectedFolder,
    selectedRequest,
    setSelectedRequest,
    createCollection,
    renameCollection,
    deleteCollection,
    createFolder,
    renameFolder,
    deleteFolder,
    saveRequest,
    updateRequest,
    renameRequest,
    deleteRequest,
    duplicateRequest,
    importCollection,
    exportCollection,
  };
};
