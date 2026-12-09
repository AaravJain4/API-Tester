import { useState } from 'react';

const emptyRow = () => ({ key: '', value: '', enabled: true });
const emptyFormRow = () => ({ key: '', value: '', type: 'text', file: null, enabled: true });

const normalizeRows = (rows, factory) => {
  const list = Array.isArray(rows) && rows.length > 0 ? rows : [factory()];
  return list.map((row) => ({ ...factory(), ...row }));
};

export const useRequest = () => {
  const [method, setMethod] = useState('GET');
  const [url, setUrl] = useState('');
  const [params, setParams] = useState([emptyRow()]);
  const [headers, setHeaders] = useState([emptyRow()]);
  const [body, setBody] = useState('');
  const [bodyType, setBodyType] = useState('json');
  const [formParams, setFormParams] = useState([emptyFormRow()]);

  const patchRows = (setter, factory) => (index, field, value) => {
    setter((previous) => {
      const next = previous.map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: value } : row
      );

      const last = next[next.length - 1];
      const touchedValueField = ['key', 'value', 'file'].includes(field);
      const hasContent = last && (String(last.key || '').trim() || String(last.value || '').trim() || last.file);

      if (touchedValueField && hasContent) {
        next.push(factory());
      }

      return next;
    });
  };

  const removeRow = (setter, factory) => (index) => {
    setter((previous) => {
      const next = previous.filter((_, rowIndex) => rowIndex !== index);
      return next.length > 0 ? next : [factory()];
    });
  };

  return {
    method,
    setMethod,
    url,
    setUrl,
    params,
    setParams,
    headers,
    setHeaders,
    body,
    setBody,
    bodyType,
    setBodyType,
    formParams,
    setFormParams,
    addParam: () => setParams((previous) => [...previous, emptyRow()]),
    updateParam: patchRows(setParams, emptyRow),
    removeParam: removeRow(setParams, emptyRow),
    addHeader: () => setHeaders((previous) => [...previous, emptyRow()]),
    updateHeader: patchRows(setHeaders, emptyRow),
    removeHeader: removeRow(setHeaders, emptyRow),
    addFormParam: () => setFormParams((previous) => [...previous, emptyFormRow()]),
    updateFormParam: patchRows(setFormParams, emptyFormRow),
    removeFormParam: removeRow(setFormParams, emptyFormRow),
    resetRequest: () => {
      setMethod('GET');
      setUrl('');
      setParams([emptyRow()]);
      setHeaders([emptyRow()]);
      setBody('');
      setBodyType('json');
      setFormParams([emptyFormRow()]);
    },
    loadRequest: (request) => {
      setMethod(request.method || 'GET');
      setUrl(request.url || '');
      setParams(normalizeRows(request.params, emptyRow));
      setHeaders(normalizeRows(request.headers, emptyRow));
      setBody(request.body || '');
      setBodyType(request.bodyType || 'json');
      setFormParams(normalizeRows(request.formParams, emptyFormRow));
    },
    getRequestData: () => ({
      method,
      url,
      params,
      headers,
      body,
      bodyType,
      formParams,
    }),
  };
};
