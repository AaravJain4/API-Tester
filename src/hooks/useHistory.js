import { useState } from 'react';

const STORAGE_KEY = 'apiHistory';
const MAX_ITEMS = 80;

const loadHistory = () => {
  if (typeof window === 'undefined') return [];
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Ignore corrupt history storage.
    return [];
  }
};

export const useHistory = () => {
  const [history, setHistory] = useState(loadHistory);

  const persist = (next) => {
    setHistory(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  };

  const addToHistory = (historyItem) => {
    setHistory((previous) => {
      const withoutDuplicate = previous.filter(
        (item) =>
          !(
            item.method === historyItem.method &&
            item.url === historyItem.url &&
            item.status === historyItem.status &&
            Math.abs(new Date(item.timestamp).getTime() - new Date(historyItem.timestamp).getTime()) < 4000
          )
      );

      const next = [historyItem, ...withoutDuplicate].slice(0, MAX_ITEMS);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const removeHistoryItem = (timestamp) => {
    persist(history.filter((item) => item.timestamp !== timestamp));
  };

  const clearHistory = () => {
    setHistory([]);
    localStorage.removeItem(STORAGE_KEY);
  };

  return {
    history,
    addToHistory,
    removeHistoryItem,
    clearHistory,
  };
};
