(() => {
  const $ = (id) => document.getElementById(id);
  const dropzone = $('dropzone');
  const fileInput = $('file-input');
  const fileSummary = $('file-summary');
  const selection = $('selection');
  const selectionTools = $('selection-tools');
  const selectionCount = $('selection-count');
  const clearSelectionBtn = $('clear-selection');
  const tempToggle = $('temp-upload');
  const uploadBtn = $('upload-btn');
  const pasteInput = $('paste-input');
  const statusEl = $('status');
  const progress = $('progress');
  const progressBar = $('progress-bar');
  const gallery = $('gallery');
  const emptyEl = $('empty');
  const loadMoreBtn = $('load-more');
  const photoCount = $('photo-count');
  const lightbox = $('lightbox');
  const lightboxImg = $('lightbox-img');
  const lightboxCaption = $('lightbox-caption');
  const lightboxPrev = $('lightbox-prev');
  const lightboxNext = $('lightbox-next');
  const newPhotos = $('new-photos');
  const likeBtn = $('like-btn');
  const likeLabel = $('like-label');
  const likeCountEl = $('like-count');
  const commentCountLabel = $('comment-count-label');
  const commentList = $('comment-list');
  const commentForm = $('comment-form');
  const commentAuthor = $('comment-author');
  const commentBody = $('comment-body');
  const commentStatus = $('comment-status');

  const PAGE = 60;
  const MAX_FILES = 10;
  let offset = 0;
  let total = 0;
  let knownTotal = 0;
  let selectedFiles = [];
  let objectUrls = [];
  let items = [];
  let currentIndex = -1;
  let uploading = false;

  function setStatus(msg, kind = 'info') {
    statusEl.textContent = msg;
    statusEl.className = `status ${kind}`;
  }

  function fmtDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function captionFor(p) {
    return [p.title, p.uploader ? `by ${p.uploader}` : '', fmtDate(p.createdAt)]
      .filter(Boolean).join(' \u00b7 ');
  }

  function countsText(p) {
    return `\u{1F6B2} ${p.likeCount || 0} \u00b7 \u{1F4AC} ${p.commentCount || 0}`;
  }

  function updateCounts(p, index) {
    const el = gallery.querySelector(`figure[data-index="${index}"] .counts`);
    if (el) el.textContent = countsText(p);
  }

  function renderComments(comments) {
    commentList.innerHTML = '';
    if (!comments.length) {
      const empty = document.createElement('div');
      empty.className = 'comment-empty';
      empty.textContent = 'No comments yet. Be the first to say hi.';
      commentList.append(empty);
      return;
    }
    for (const c of comments) {
      const wrap = document.createElement('div');
      wrap.className = 'comment';
      const author = document.createElement('strong');
      author.className = 'comment-author';
      author.textContent = c.author || 'Someone';
      const date = document.createElement('span');
      date.className = 'comment-date';
      date.textContent = fmtDate(c.createdAt);
      const body = document.createElement('p');
      body.textContent = c.body;
      wrap.append(author, date, body);
      commentList.append(wrap);
    }
  }

  function syncSocial(p, data) {
    if (typeof data.likeCount === 'number') p.likeCount = data.likeCount;
    if (typeof data.commentCount === 'number') p.commentCount = data.commentCount;
    likeCountEl.textContent = p.likeCount || 0;
    commentCountLabel.textContent = p.commentCount
      ? `${p.commentCount} comment${p.commentCount === 1 ? '' : 's'}`
      : '';
    if (typeof data.likedByMe === 'boolean') {
      likeBtn.setAttribute('aria-pressed', String(data.likedByMe));
      likeLabel.textContent = data.likedByMe ? 'Liked' : 'Like';
    }
    updateCounts(p, currentIndex);
  }

  async function loadSocial(p) {
    const myIndex = currentIndex;
    try {
      const res = await fetch(`/api/photos/${p.id}/comments`);
      if (!res.ok) return;
      const data = await res.json();
      if (currentIndex !== myIndex) return;
      syncSocial(p, data);
      renderComments(data.comments || []);
    } catch { /* comments are a nice-to-have if offline */ }
  }

  function openLightbox(index) {
    const p = items[index];
    if (!p) return;
    currentIndex = index;
    lightboxImg.src = p.url;
    lightboxImg.alt = p.title || 'Photo';
    lightboxCaption.textContent = captionFor(p) || 'A moment on the wall';
    const many = items.length > 1;
    lightboxPrev.hidden = !many;
    lightboxNext.hidden = !many;
    likeCountEl.textContent = p.likeCount || 0;
    likeLabel.textContent = 'Like';
    likeBtn.setAttribute('aria-pressed', 'false');
    commentCountLabel.textContent = p.commentCount ? `${p.commentCount} comment${p.commentCount === 1 ? '' : 's'}` : '';
    commentList.innerHTML = '<div class="comment-empty">Loading comments\u2026</div>';
    commentStatus.textContent = '';
    commentStatus.className = 'comment-status';
    if (!lightbox.open) lightbox.showModal();
    loadSocial(p);
  }

  function step(delta) {
    if (items.length === 0) return;
    currentIndex = (currentIndex + delta + items.length) % items.length;
    openLightbox(currentIndex);
  }

  function photoCard(p, index) {
    const fig = document.createElement('figure');
    fig.dataset.index = String(index);
    const img = document.createElement('img');
    img.src = p.thumbUrl || p.url;
    img.alt = p.title || 'Photo';
    img.loading = index > 5 ? 'lazy' : 'eager';
    img.decoding = 'async';
    if (p.width) img.width = p.width;
    if (p.height) img.height = p.height;
    img.addEventListener('click', () => openLightbox(index));
    const cap = document.createElement('figcaption');
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = p.title || p.uploader || 'A moment';
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = fmtDate(p.createdAt);
    cap.append(title, meta);
    const counts = document.createElement('div');
    counts.className = 'counts';
    counts.textContent = countsText(p);
    fig.append(img, cap, counts);
    return fig;
  }

  async function loadPhotos(reset = false) {
    if (reset) {
      offset = 0;
      gallery.innerHTML = '';
      items = [];
    }
    const res = await fetch(`/api/photos?offset=${offset}&limit=${PAGE}`);
    if (!res.ok) return;
    const data = await res.json();
    total = data.total;
    knownTotal = total;
    for (const p of data.photos) {
      items.push(p);
      gallery.append(photoCard(p, items.length - 1));
    }
    offset += data.photos.length;
    emptyEl.hidden = total !== 0;
    loadMoreBtn.hidden = offset >= total;
    photoCount.textContent = total === 1 ? '1 photo' : `${total} photos`;
  }

  let collageTimer = null;
  let collagePicks = [];
  let collageVisible = true;
  const collageEl = document.getElementById('collage');
  const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  if ('IntersectionObserver' in window && collageEl) {
    new IntersectionObserver((entries) => {
      collageVisible = entries[0].isIntersecting;
    }, { threshold: 0.15 }).observe(collageEl);
  }

  function pickCollage() {
    if (items.length === 0) return [];
    const count = Math.min(3, items.length);
    const pool = items.map((_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let picks = pool.slice(0, count);
    const sameTrio = picks.length === collagePicks.length && picks.every((v) => collagePicks.includes(v));
    if (sameTrio && items.length > count) {
      picks = [...picks.slice(1), pool[count]];
    }
    collagePicks = picks;
    return picks;
  }

  function applyCollage(picks, animate) {
    const figures = document.querySelectorAll('#collage .polaroid');
    figures.forEach((fig, i) => {
      const p = items[picks[i]];
      if (!p) return;
      const img = fig.querySelector('img');
      const cap = fig.querySelector('figcaption');
      const swap = () => {
        img.src = p.thumbUrl || p.url;
        img.alt = '';
        cap.textContent = p.title || (p.uploader ? `from ${p.uploader}` : 'a recent moment');
      };
      if (animate && !reduceMotionQuery.matches) {
        fig.classList.remove('swap');
        void fig.offsetWidth;
        fig.style.setProperty('--swap-delay', `${i * 120}ms`);
        fig.classList.add('swap');
        setTimeout(swap, 270 + i * 120);
        setTimeout(() => fig.classList.remove('swap'), 1000 + i * 120);
      } else {
        swap();
      }
    });
  }

  function refreshCollage() {
    if (items.length === 0) return;
    applyCollage(pickCollage(), false);
    if (!collageTimer) {
      collageTimer = setInterval(() => {
        if (document.hidden || !collageVisible || items.length === 0) return;
        applyCollage(pickCollage(), true);
      }, 15000);
    }
  }

  loadMoreBtn.addEventListener('click', () => {
    loadPhotos(false).catch(() => setStatus('Could not load more photos.', 'error'));
  });

  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) lightbox.close();
  });
  $('lightbox-close').addEventListener('click', () => lightbox.close());
  lightboxPrev.addEventListener('click', () => step(-1));
  lightboxNext.addEventListener('click', () => step(1));

  likeBtn.addEventListener('click', async () => {
    const p = items[currentIndex];
    if (!p) return;
    likeBtn.disabled = true;
    try {
      const res = await fetch(`/api/photos/${p.id}/like`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save your like.');
      syncSocial(p, { ...data, likedByMe: data.liked });
    } catch (e) {
      commentStatus.textContent = e.message;
      commentStatus.className = 'comment-status error';
    } finally {
      likeBtn.disabled = false;
    }
  });

  commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = items[currentIndex];
    const body = commentBody.value.trim();
    if (!p || !body) return;
    const submitBtn = commentForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    commentStatus.textContent = '';
    commentStatus.className = 'comment-status';
    try {
      const res = await fetch(`/api/photos/${p.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author: commentAuthor.value.trim(), body }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not post your comment.');
      commentBody.value = '';
      syncSocial(p, data);
      loadSocial(p);
    } catch (err) {
      commentStatus.textContent = err.message;
      commentStatus.className = 'comment-status error';
    } finally {
      submitBtn.disabled = false;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!lightbox.open) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  });

  function clearObjectUrls() {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls = [];
  }

  function fileKey(file) {
    return `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
  }

  function renderSelection() {
    clearObjectUrls();
    selection.innerHTML = '';
    const count = selectedFiles.length;
    uploadBtn.disabled = uploading || count === 0;
    selectionTools.hidden = count === 0;
    selectionCount.textContent = count === 0 ? '' : `${count} of ${MAX_FILES} selected`;
    clearSelectionBtn.disabled = uploading;
    if (count === 0) {
      fileSummary.textContent = '';
      return;
    }
    for (let index = 0; index < selectedFiles.length; index += 1) {
      const file = selectedFiles[index];
      const url = URL.createObjectURL(file);
      objectUrls.push(url);
      const wrap = document.createElement('span');
      wrap.className = 'thumb-wrap';
      const thumb = document.createElement('img');
      thumb.className = 'thumb';
      thumb.src = url;
      thumb.alt = file.name;
      thumb.title = file.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'thumb-remove';
      remove.textContent = '\u00d7';
      remove.title = `Remove ${file.name}`;
      remove.setAttribute('aria-label', `Remove ${file.name}`);
      remove.disabled = uploading;
      remove.addEventListener('click', () => {
        selectedFiles.splice(index, 1);
        renderSelection();
        if (selectedFiles.length === 0) setStatus('', 'info');
      });
      wrap.append(thumb, remove);
      selection.append(wrap);
    }
    fileSummary.textContent = count === 1
      ? selectedFiles[0].name
      : `${count} photos ready to upload`;
  }

  function addFiles(fileList) {
    if (uploading) return;
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;
    const keys = new Set(selectedFiles.map(fileKey));
    let added = 0;
    let duplicates = 0;
    let notImages = 0;
    let overLimit = 0;
    for (const file of incoming) {
      if (!file.type || !file.type.startsWith('image/')) {
        notImages += 1;
        continue;
      }
      const key = fileKey(file);
      if (keys.has(key)) {
        duplicates += 1;
        continue;
      }
      if (selectedFiles.length >= MAX_FILES) {
        overLimit += 1;
        continue;
      }
      selectedFiles.push(file);
      keys.add(key);
      added += 1;
    }
    renderSelection();
    const parts = [];
    if (added) parts.push(`Added ${added} photo${added === 1 ? '' : 's'}.`);
    if (overLimit) parts.push(`The limit is ${MAX_FILES} photos at a time; remove some to add the rest.`);
    if (notImages) parts.push(`${notImages} file${notImages === 1 ? ' was' : 's were'} not an image.`);
    if (duplicates) parts.push(`${duplicates} photo${duplicates === 1 ? ' was' : 's were'} already selected.`);
    if (parts.length) {
      setStatus(parts.join(' '), (overLimit || notImages) && !added ? 'error' : 'info');
    }
  }

  function clearSelectedFiles(clearStatus = false) {
    selectedFiles = [];
    fileInput.value = '';
    renderSelection();
    if (clearStatus) setStatus('', 'info');
  }

  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  });

  clearSelectionBtn.addEventListener('click', () => clearSelectedFiles(true));

  ['dragenter', 'dragover'].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    }));
  ['dragleave', 'drop'].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    }));
  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });

  // Paste images from the clipboard anywhere on the page (desktop Ctrl+V /
  // Cmd+V, and mobile browsers that fire paste events). Text-only pastes
  // (e.g. into the name/comment fields) are left alone.
  let lastPasteKey = '';
  let lastPasteAt = 0;
  document.addEventListener('paste', (e) => {
    const clip = e.clipboardData;
    // Prefer clipboardData.files; only fall back to items when a mobile
    // browser populates items but not files. Consulting both can yield the
    // same image twice as two different File objects.
    let files = Array.from(clip?.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0 && clip?.items) {
      for (const item of Array.from(clip.items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
    }
    const inPasteBox = pasteInput.contains(e.target);
    if (files.length === 0) {
      if (inPasteBox) {
        e.preventDefault();
        pasteInput.innerHTML = '';
        setStatus('That paste did not contain an image. Copy a photo first, then paste here.', 'info');
      }
      return;
    }
    e.preventDefault();
    // Guard against browsers firing the paste event twice for one Ctrl+V.
    const key = files.map((f) => `${f.name}:${f.size}:${f.type}`).sort().join('|');
    const now = Date.now();
    if (key && key === lastPasteKey && now - lastPasteAt < 2000) {
      if (inPasteBox) pasteInput.innerHTML = '';
      return;
    }
    lastPasteKey = key;
    lastPasteAt = now;
    addFiles(files);
    if (inPasteBox) pasteInput.innerHTML = '';
  });

  uploadBtn.addEventListener('click', () => {
    if (selectedFiles.length === 0) return;

    const form = new FormData();
    for (const f of selectedFiles) form.append('photos', f);
    const name = $('uploader-name').value.trim();
    if (name) form.append('uploader', name);
    const wasTemporary = tempToggle.checked;
    if (wasTemporary) form.append('temporary', 'true');

    uploading = true;
    uploadBtn.disabled = true;
    clearSelectionBtn.disabled = true;
    tempToggle.disabled = true;
    selection.querySelectorAll('.thumb-remove').forEach((btn) => { btn.disabled = true; });
    progress.classList.add('active');
    progressBar.style.width = '0%';
    setStatus('Sending your photos to the frame\u2026', 'info');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/photos');
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) progressBar.style.width = `${Math.round((e.loaded / e.total) * 100)}%`;
    });
    xhr.addEventListener('loadend', () => {
      progress.classList.remove('active');
      uploading = false;
      tempToggle.disabled = false;
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }

      if (xhr.status === 201) {
        const n = data.saved?.length ?? 0;
        const failed = data.failed?.length ?? 0;
        const note = failed ? ` ${failed} could not be added.` : '';
        const tempNote = wasTemporary ? ' Temp photos hide after 7 days.' : '';
        setStatus(`Added ${n} photo${n === 1 ? '' : 's'}.${note} ${data.remaining} left today.${tempNote}`, 'ok');
        tempToggle.checked = false;
        clearSelectedFiles();
        newPhotos.hidden = true;
        loadPhotos(true).then(refreshCollage).catch(() => {});
      } else if (xhr.status === 429) {
        renderSelection();
        setStatus(data.error || 'Daily limit reached.', 'error');
      } else {
        renderSelection();
        setStatus(data.error || 'Upload failed. Please try again.', 'error');
      }
    });
    xhr.send(form);
  });

  $('new-photos-btn').addEventListener('click', () => {
    newPhotos.hidden = true;
    loadPhotos(true).then(refreshCollage).catch(() => {});
  });

  async function pollForNewPhotos() {
    try {
      const res = await fetch(`/api/photos?offset=0&limit=1`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.total > knownTotal) newPhotos.hidden = false;
    } catch { /* offline, try later */ }
  }

  const header = $('site-header');
  const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  loadPhotos(true)
    .then(refreshCollage)
    .catch(() => setStatus('Could not load photos. Please refresh.', 'error'));
  setInterval(pollForNewPhotos, 45 * 1000);
})();
