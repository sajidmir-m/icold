import React, { useState } from 'react';
import { api, downloadDoc } from '../api.js';
import { useLoad, useAction, Err, date } from './ui.jsx';

export default function Docs({ entity, id, types = ['Other'], canDelete = true }) {
  const [docs, reload] = useLoad(() => api.get(`/documents?entity_type=${entity}&entity_id=${id}`), [entity, id]);
  const [type, setType] = useState(types[0]);
  const { error, run } = useAction();
  const upload = (e) => {
    const input = e.target;
    const files = input.files;
    if (!files.length) return;
    run(async () => {
      const f = new FormData();
      f.set('entity_type', entity); f.set('entity_id', id); f.set('doc_type', type);
      for (const x of files) f.append('files', x);
      await api.post('/documents', f);
      input.value = '';
      reload();
    });
  };
  return (
    <div>
      <Err msg={error} />
      <div className="row wrap">
        <select value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t}>{t}</option>)}</select>
        <input type="file" multiple onChange={upload} />
      </div>
      {docs?.length ? (
        <ul className="doclist">{docs.map((d) => (
          <li key={d.id}>
            <button className="link" onClick={() => downloadDoc(d)}>{d.original_name}</button>
            <span className="muted"> {d.doc_type} · {d.uploaded_by_name || ''} {date(d.created_at)} </span>
            {canDelete && <button className="link danger" onClick={() => run(async () => { await api.del('/documents/' + d.id); reload(); })}>remove</button>}
          </li>))}
        </ul>
      ) : <p className="muted">No documents uploaded.</p>}
    </div>
  );
}
