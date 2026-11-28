// Shared helpers for the review, team and landing pages.
(function () {
  const C = window.VR;
  const H = { apikey: C.key, Authorization: 'Bearer ' + C.key, 'Content-Type': 'application/json' };
  async function rpc(fn, args) {
    const r = await fetch(C.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H, body: JSON.stringify(args || {}) });
    if (!r.ok) throw new Error('Request failed (' + r.status + ')');
    return r.json();
  }
  const fileUrl = (p) => C.url + '/storage/v1/object/public/' + C.bucket + '/' + p.split('/').map(encodeURIComponent).join('/');
  function upload(path, file, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', C.url + '/storage/v1/object/' + C.bucket + '/' + path);
      x.setRequestHeader('apikey', C.key); x.setRequestHeader('Authorization', 'Bearer ' + C.key);
      x.setRequestHeader('Content-Type', file.type || 'video/mp4'); x.setRequestHeader('x-upsert', 'false');
      x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(x.status === 413 ? 'too_big' : 'upload_' + x.status)));
      x.onerror = () => reject(new Error('network'));
      x.send(file);
    });
  }
  const clock = (t) => { if (t == null) return 'General'; t = Math.max(0, Math.floor(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const day = (s) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const el = (tag, attrs, kids) => {
    const n = document.createElement(tag);
    for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue;
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v); }
    for (const c of [].concat(kids || [])) if (c != null) n.append(c);
    return n;
  };
  let toastTimer;
  function toast(msg) {
    let t = document.getElementById('toast');
    if (!t) { t = el('div', { id: 'toast', role: 'status' }); document.body.append(t); }
    t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const a = el('textarea', { style: 'position:fixed;opacity:0' }); a.value = text; document.body.append(a); a.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {} a.remove(); return ok;
    }
  }
  const store = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const STATUS = { waiting: 'Waiting for review', approved: 'Approved', changes: 'Changes requested' };
  window.vr = { rpc, fileUrl, upload, clock, day, el, toast, copy, store, STATUS };
})();
