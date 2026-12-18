(() => {
  const $ = (id) => document.getElementById(id);
  const loginView = $('login-view');
  const adminView = $('admin-view');
  const loginForm = $('login-form');
  const passwordInput = $('password');
  const loginStatus = $('login-status');
  const adminStatus = $('admin-status');
  const adminGrid = $('admin-grid');
  const adminCount = $('admin-count');
  const adminMore = $('admin-more');

  const PAGE = 100;
  let offset = 0;
  let total = 0;

  function setAdminStatus(msg, kind = 'info') {
    adminStatus.textContent = msg;
    adminStatus.className = `status ${kind}`;
  }

  function show(view) {
    loginView.hidden = view !== 'login';
    adminView.hidden = view !== 'admin';
  }

  async function api(url, options = {}) {
    const res = await fetch(url, { credentials: 'same-origin', ...options });
    if (res.status === 401) {
      show('login');
      throw new Error('Not logged in');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function fmtBytes(n) {
    if (!n) return '';
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function setBadge(wrap, photo) {
    let badge = wrap.querySelector('.badge');
    const labels = [];
    if (!photo.visible) labels.push('Hidden');
    if (photo.expired) labels.push('Expired');
    else if (photo.temporary) labels.push('Temp');
    if (labels.length === 0) {
      badge?.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'badge';
      wrap.append(badge);
    }
    badge.className = `badge${photo.expired ? ' expired' : photo.temporary ? ' temp' : ''}`;
    badge.textContent = labels.join(' \u00b7 ');
  }

  function item(p) {
    const photo = { ...p };
    const el = document.createElement('article');
    el.className = 'admin-item' + (p.visible ? '' : ' hidden-photo');

    const imageWrap = document.createElement('div');
    imageWrap.className = 'image-wrap';
    const img = document.createElement('img');
    img.src = p.thumbUrl || p.url;
    img.alt = p.title || 'Photo';
    img.loading = 'lazy';
    img.decoding = 'async';
    imageWrap.append(img);
    setBadge(imageWrap, photo);

    const body = document.createElement('div');
    body.className = 'body';

    const title = document.createElement('input');
    title.type = 'text';
    title.value = p.title || '';
    title.placeholder = 'Untitled';
    title.maxLength = 120;
    title.setAttribute('aria-label', `Title for photo ${p.id}`);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const tempMeta = p.temporary
      ? ` \u00b7 ${p.expired ? 'Expired' : 'Temp until'} ${new Date(p.expiresAt).toLocaleString()}`
      : '';
    meta.textContent = `#${p.id} \u00b7 ${p.width}x${p.height} \u00b7 ${fmtBytes(p.bytes)} \u00b7 ${new Date(p.createdAt).toLocaleString()}${tempMeta} \u00b7 \u{1F6B2} ${p.likeCount || 0} \u00b7 \u{1F4AC} ${p.commentCount || 0}`;

    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'toggle';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = p.visible;
    toggleLabel.append(toggle, document.createTextNode('Show on frame'));

    const actions = document.createElement('div');
    actions.className = 'actions';

    const saveBtn = document.createElement('button');
    saveBtn.textContent = 'Save';
    const delBtn = document.createElement('button');
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';

    async function save() {
      saveBtn.disabled = true;
      try {
        const payload = { title: title.value };
        if (!photo.expired) payload.visible = toggle.checked;
        await api(`/api/admin/photos/${p.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!photo.expired) {
          photo.visible = toggle.checked;
          el.classList.toggle('hidden-photo', !toggle.checked);
          setBadge(imageWrap, photo);
        }
        setAdminStatus(`Saved #${p.id}`, 'ok');
      } catch (e) {
        setAdminStatus(e.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    }

    saveBtn.addEventListener('click', save);
    title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveBtn.click(); }
    });

    delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete photo #${p.id}? This cannot be undone.`)) return;
      delBtn.disabled = true;
      try {
        await api(`/api/admin/photos/${p.id}`, { method: 'DELETE' });
        el.remove();
        total -= 1;
        offset -= 1;
        renderCount();
        setAdminStatus(`Deleted #${p.id}`, 'ok');
      } catch (e) {
        delBtn.disabled = false;
        setAdminStatus(e.message, 'error');
      }
    });

    actions.append(saveBtn, delBtn);
    body.append(title, meta);
    if (!photo.expired) body.append(toggleLabel);
    body.append(actions);
    el.append(imageWrap, body);
    return el;
  }

  function renderCount() {
    adminCount.textContent = total === 1 ? '1 photo' : `${total} photos`;
  }

  async function load(reset = false) {
    if (reset) {
      offset = 0;
      adminGrid.innerHTML = '';
    }
    const data = await api(`/api/admin/photos?offset=${offset}&limit=${PAGE}`);
    total = data.total;
    for (const p of data.photos) adminGrid.append(item(p));
    offset += data.photos.length;
    adminMore.hidden = offset >= total;
    renderCount();
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginStatus.textContent = '';
    try {
      await api('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput.value }),
      });
      passwordInput.value = '';
      show('admin');
      await load(true);
    } catch (err) {
      loginStatus.textContent = err.message;
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
    show('login');
  });

  $('refresh-btn').addEventListener('click', () => {
    load(true).catch((e) => setAdminStatus(e.message, 'error'));
  });

  adminMore.addEventListener('click', () => {
    load(false).catch((e) => setAdminStatus(e.message, 'error'));
  });

  const header = $('site-header');
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  (async () => {
    try {
      const me = await (await fetch('/api/admin/me', { credentials: 'same-origin' })).json();
      if (me.authenticated) {
        show('admin');
        await load(true);
      } else {
        show('login');
      }
    } catch {
      show('login');
    }
  })();
})();
