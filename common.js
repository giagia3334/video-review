// Shared helpers for the review, team and landing pages.
(function () {
  const C = window.VR;
  const H = { apikey: C.key, Authorization: 'Bearer ' + C.key, 'Content-Type': 'application/json' };
  async function rpc(fn, args) {
    const r = await fetch(C.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: H, body: JSON.stringify(args || {}) });
    if (!r.ok) throw new Error('Request failed (' + r.status + ')');
    return r.json();
  }
  // Older test videos sit in the first storage; everything new is saved as "r2:<key>" in the video storage service.
  const fileUrl = (p) => p.startsWith('r2:') ? C.media + '/v/' + p.slice(3) : C.url + '/storage/v1/object/public/' + C.bucket + '/' + p.split('/').map(encodeURIComponent).join('/');
  const PART = 16 * 1024 * 1024, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function putPart(url, prefix, blob, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest(); x.open('PUT', url); x.setRequestHeader('x-prefix', prefix); x.timeout = 300000;
      x.upload.onprogress = (e) => onProgress(e.loaded);
      x.onload = () => { if (x.status >= 200 && x.status < 300) { try { resolve(JSON.parse(x.responseText)); } catch (e) { reject(new Error('bad_answer')); } } else reject(new Error('part_' + x.status)); };
      x.onerror = () => reject(new Error('network')); x.ontimeout = () => reject(new Error('timeout'));
      x.send(blob);
    });
  }
  // Sends the file in 16 MB parts. A part that fails is sent again (up to 5 times, waiting longer each time),
  // so a dropped connection does not restart the whole upload. Resolves with the path to save in the database.
  async function uploadBig(path, file, onProgress) {
    const prefix = path.split('/')[0], ext = path.split('.').pop(), api = C.media + '/api/upload/';
    const post = async (action, qs, body) => { const r = await fetch(api + action + qs, { method: 'POST', headers: { 'content-type': 'application/json', 'x-prefix': prefix }, body: JSON.stringify(body) });
      if (r.status === 413) throw new Error('too_big'); if (!r.ok) throw new Error('upload_' + r.status); return r.json(); };
    const { key, uploadId } = await post('start', '', { ext, size: file.size });
    const qs = '?key=' + encodeURIComponent(key) + '&uploadId=' + encodeURIComponent(uploadId), parts = [], total = Math.max(1, Math.ceil(file.size / PART));
    for (let n = 1; n <= total; n++) {
      const blob = file.slice((n - 1) * PART, n * PART);
      for (let attempt = 1; ; attempt++) {
        try { parts.push(await putPart(api + 'part' + qs + '&n=' + n, prefix, blob, (sent) => onProgress && onProgress(((n - 1) * PART + sent) / file.size))); break; }
        catch (e) { if (attempt >= 5) throw e; await sleep(1500 * attempt); }
      }
    }
    await post('done', qs, { parts });
    if (onProgress) onProgress(1);
    return 'r2:' + key;
  }
  function upload(path, file, onProgress) {
    if (C.media) return uploadBig(path, file, onProgress);
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', C.url + '/storage/v1/object/' + C.bucket + '/' + path);
      x.setRequestHeader('apikey', C.key); x.setRequestHeader('Authorization', 'Bearer ' + C.key);
      x.setRequestHeader('Content-Type', file.type || 'video/mp4'); x.setRequestHeader('x-upsert', 'false');
      x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? resolve(path) : reject(new Error(x.status === 413 ? 'too_big' : 'upload_' + x.status)));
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
  // Night mode: follows the device until the person picks one; the pick is remembered on this device.
  const root = document.documentElement, saved = store.get('vr_theme');
  if (saved === 'dark' || saved === 'light') root.setAttribute('data-theme', saved);
  const isDark = () => root.getAttribute('data-theme') ? root.getAttribute('data-theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  function addThemeButton() {
    const bar = document.querySelector('.brandbar'); if (!bar || bar.querySelector('.theme')) return;
    const b = el('button', { class: 'theme', type: 'button' });
    const paint = () => { b.textContent = isDark() ? 'Day mode' : 'Night mode'; };
    b.addEventListener('click', () => { const t = isDark() ? 'light' : 'dark'; root.setAttribute('data-theme', t); store.set('vr_theme', t); paint(); });
    paint();
    const right = el('div', { class: 'right' }); while (bar.children.length > 1) right.append(bar.children[1]); right.append(b); bar.append(right);
  }
  new MutationObserver(addThemeButton).observe(document.body, { childList: true, subtree: true }); addThemeButton();
  window.vr = { rpc, fileUrl, upload, clock, day, el, toast, copy, store, STATUS };
})();
