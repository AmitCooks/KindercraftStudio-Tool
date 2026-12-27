/* Carnations Studio – Photo Branding & Editing Tool
   All photo work happens in this browser tab. No photo is uploaded anywhere. */
(function () {
  'use strict';

  var Branding = window.CarnationsBranding;
  var ZipWriter = window.CarnationsZip.ZipWriter;

  var ADJUST_KEYS = ['brightness', 'exposure', 'contrast', 'highlights', 'shadows', 'vignette', 'saturation', 'warmth'];

  var STATUS_TEXT = { pending: 'Pending', processing: 'Processing', done: 'Done', error: 'Failed' };

  var ICONS = {
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5v.5"/></svg>',
    success: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.5"/></svg>',
    error: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5v.5"/></svg>'
  };

  var state = {
    photos: [],
    selectedId: null,
    settings: null,         // settings shared by all photos
    scope: 'all',           // 'all' | 'selected' – where settings changes go
    nextId: 1,
    processing: false,
    cancelRequested: false,
    adding: false,
    enhancing: false,
    zipping: false,
    exporting: false,
    exported: false,
    lastExport: '',
    clipboard: null,        // { settings, fromName }
    assetSeq: 0,
    previewBranding: true
  };

  var assets = {};          // id -> { id, kind, name, image, width, height, isDefault }
  var els = {};
  var steps = [];
  var previewCache = { id: null, opened: null };
  var previewToken = 0;
  var previewScheduled = false;
  var dragDepth = 0;
  var panDrag = null;

  /* ---------------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }

  function yieldToUI() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  function formatNum(v) {
    return String(Math.round(v * 10) / 10);
  }

  function formatSigned(v) {
    return (v > 0 ? '+' : '') + v;
  }

  function settingsKey(s) {
    var a = s.adjust || {};
    var c = s.crop || {};
    return [
      s.showLogo ? 1 : 0, s.logoPosition, s.logoSize, s.logoMargin, s.logoOpacity, s.logoAsset,
      s.showFooter ? 1 : 0, s.footerSize, s.footerMode, s.bannerAsset, s.format, s.quality,
      a.brightness, a.exposure, a.contrast, a.highlights, a.shadows, a.vignette, a.saturation, a.warmth,
      c.aspect, c.straighten, c.rotate, c.zoom, c.x, c.y
    ].join('|');
  }

  function clampNum(v, min, max) {
    v = Number(v) || 0;
    return v < min ? min : (v > max ? max : v);
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function panRange(settings, item) {
    var target = item || state.photos[0];
    if (!target) return { x: false, y: false };
    var f = Branding.computeFrame(target.width, target.height, settings);
    return { x: f.maxShiftX > 0.5, y: f.maxShiftY > 0.5 };
  }

  function formatBytes(n) {
    if (!n) return '0 KB';
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
    return (n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
  }

  function errorText(err) {
    return (err && err.message) ? err.message : String(err);
  }

  function isImageFile(file) {
    if (!file) return false;
    var type = (file.type || '').toLowerCase();
    if (type.indexOf('image/') === 0) return true;
    return /\.(jpe?g|png|webp|bmp|gif|avif)$/i.test(file.name || '');
  }

  function baseName(name) {
    var i = name.lastIndexOf('.');
    return i > 0 ? name.slice(0, i) : name;
  }

  function extName(name) {
    var i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1) : '';
  }

  function safeName(name) {
    var clean = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
    return clean || 'photo';
  }

  function outputName(originalName, format) {
    return safeName(baseName(originalName || 'photo')) + '_carnations.' + (format === 'png' ? 'png' : 'jpg');
  }

  function setPath(s, path, value) {
    var dot = path.indexOf('.');
    if (dot === -1) { s[path] = value; return; }
    var group = path.slice(0, dot);
    var key = path.slice(dot + 1);
    if (!s[group]) s[group] = {};
    s[group][key] = value;
  }

  /* ------------------------------------------------- per-photo settings view */

  function selectedItem() {
    for (var i = 0; i < state.photos.length; i++) {
      if (state.photos[i].id === state.selectedId) return state.photos[i];
    }
    return null;
  }

  /* A photo uses its own settings when it has them; otherwise the shared settings. */
  function effectiveSettings(item) {
    return (item && item.settings) ? item.settings : state.settings;
  }

  /* The settings that the controls show: the selected photo's view, or the shared ones. */
  function displayedSettings() {
    var item = selectedItem();
    return item ? effectiveSettings(item) : state.settings;
  }

  function effectiveAssets(s) {
    var logo = (s.showLogo !== false && assets[s.logoAsset]) ? assets[s.logoAsset] : null;
    var banner = (s.showFooter !== false && assets[s.bannerAsset]) ? assets[s.bannerAsset] : null;
    return { logo: logo, banner: banner };
  }

  function selectedReady() {
    var item = selectedItem();
    if (!item || state.processing) return false;
    return item.status === 'done' && item.resultKey === settingsKey(effectiveSettings(item));
  }

  /* ------------------------------------------------------------ image input */

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('The branding image could not be loaded.')); };
      img.src = src;
    });
  }

  function loadAssets() {
    var embedded = window.CARNATIONS_ASSETS || {};
    return Promise.all([
      loadImage(embedded.logo || 'assets/logo.png'),
      loadImage(embedded.banner || 'assets/banner.png')
    ]).then(function (imgs) {
      assets['default-logo'] = {
        id: 'default-logo', kind: 'logo', name: 'Carnations logo',
        image: imgs[0], width: imgs[0].naturalWidth, height: imgs[0].naturalHeight, isDefault: true
      };
      assets['default-banner'] = {
        id: 'default-banner', kind: 'banner', name: 'Carnations contact banner',
        image: imgs[1], width: imgs[1].naturalWidth, height: imgs[1].naturalHeight, isDefault: true
      };
    });
  }

  /* Load an image the user picked as a logo or footer. Keeps the image alive for the session. */
  function loadAssetImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        if (!img.naturalWidth || !img.naturalHeight) {
          URL.revokeObjectURL(url);
          reject(new Error('The image is empty.'));
          return;
        }
        resolve({ image: img, url: url, width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('This file could not be read as an image.'));
      };
      img.src = url;
    });
  }

  /* Decode a photo file (EXIF rotation is applied). Returns a drawable source. */
  async function openPhoto(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        var bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return { source: bmp, width: bmp.width, height: bmp.height, close: function () { if (bmp.close) bmp.close(); } };
      } catch (errA) { /* try without options below */ }
      try {
        var bmp2 = await createImageBitmap(file);
        return { source: bmp2, width: bmp2.width, height: bmp2.height, close: function () { if (bmp2.close) bmp2.close(); } };
      } catch (errB) { /* fall back to <img> below */ }
    }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.decoding = 'async';
    try {
      await new Promise(function (resolve, reject) {
        img.onload = resolve;
        img.onerror = function () { reject(new Error('This file could not be read as an image.')); };
        img.src = url;
      });
      if (img.decode) { try { await img.decode(); } catch (e) { /* ignore */ } }
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: function () { URL.revokeObjectURL(url); }
    };
  }

  function makeThumb(file) {
    return openPhoto(file).then(function (opened) {
      try {
        var ratio = Math.min(1, 160 / Math.max(opened.width, opened.height));
        var tw = Math.max(1, Math.round(opened.width * ratio));
        var th = Math.max(1, Math.round(opened.height * ratio));
        var c = document.createElement('canvas');
        c.width = tw;
        c.height = th;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, tw, th);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(opened.source, 0, 0, tw, th);
        return { width: opened.width, height: opened.height, thumb: c.toDataURL('image/jpeg', 0.78) };
      } finally {
        opened.close();
      }
    });
  }

  /* ------------------------------------------------------------- photo list */

  function appendRow(item) {
    var li = document.createElement('li');
    li.className = 'photo-item';
    li.dataset.id = String(item.id);
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    li.setAttribute('aria-label', 'Select ' + item.name);

    var img = document.createElement('img');
    img.className = 'photo-thumb';
    img.alt = '';
    img.draggable = false;
    img.src = item.thumb;

    var info = document.createElement('div');
    info.className = 'photo-info';
    var nameRow = document.createElement('div');
    nameRow.className = 'photo-name-row';
    var name = document.createElement('span');
    name.className = 'photo-name';
    name.textContent = item.name;
    var tag = document.createElement('span');
    tag.className = 'photo-tag';
    tag.textContent = 'Own edit';
    tag.title = 'This photo has its own settings.';
    tag.hidden = true;
    nameRow.appendChild(name);
    nameRow.appendChild(tag);
    var dims = document.createElement('span');
    dims.className = 'photo-dims';
    dims.textContent = item.width + ' × ' + item.height + ' px';
    info.appendChild(nameRow);
    info.appendChild(dims);

    var badge = document.createElement('span');
    badge.className = 'status-badge badge-pending';
    badge.textContent = STATUS_TEXT.pending;

    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-btn photo-remove';
    remove.dataset.action = 'remove';
    remove.setAttribute('aria-label', 'Remove ' + item.name);
    remove.title = 'Remove photo';
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

    li.appendChild(img);
    li.appendChild(info);
    li.appendChild(badge);
    li.appendChild(remove);
    els.photoList.appendChild(li);
  }

  function updateItemRow(item) {
    var row = els.photoList.querySelector('.photo-item[data-id="' + item.id + '"]');
    if (!row) return;
    var badge = row.querySelector('.status-badge');
    badge.className = 'status-badge badge-' + item.status;
    badge.textContent = STATUS_TEXT[item.status] || item.status;
    row.classList.toggle('is-error', item.status === 'error');
    if (item.status === 'error') {
      row.title = 'Failed: ' + (item.error || 'Unknown error');
      badge.title = item.error || 'Unknown error';
    } else {
      row.removeAttribute('title');
      badge.removeAttribute('title');
    }
    var tag = row.querySelector('.photo-tag');
    if (tag) tag.hidden = !item.settings;
    row.classList.toggle('is-customized', !!item.settings);
  }

  function markSelectedRow(scroll) {
    Array.prototype.forEach.call(els.photoList.children, function (row) {
      var on = Number(row.dataset.id) === state.selectedId;
      row.classList.toggle('is-selected', on);
      row.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on && scroll) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function selectedIndex() {
    if (state.selectedId === null) return -1;
    for (var i = 0; i < state.photos.length; i++) {
      if (state.photos[i].id === state.selectedId) return i;
    }
    return -1;
  }

  function selectPhoto(id) {
    if (state.selectedId === id) return;
    state.selectedId = id;
    if (state.scope === 'selected' && !selectedItem()) state.scope = 'all';
    markSelectedRow(true);
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
  }

  function stepPhoto(delta) {
    if (state.photos.length < 2) return;
    var idx = selectedIndex();
    if (idx === -1) idx = 0;
    var next = (idx + delta + state.photos.length) % state.photos.length;
    selectPhoto(state.photos[next].id);
  }

  function removePhoto(id) {
    if (state.processing) {
      showToast('Wait until processing finishes before removing photos.', 'info');
      return;
    }
    var idx = -1;
    for (var i = 0; i < state.photos.length; i++) {
      if (state.photos[i].id === id) { idx = i; break; }
    }
    if (idx === -1) return;
    state.photos.splice(idx, 1);
    if (previewCache.id === id) {
      if (previewCache.opened) previewCache.opened.close();
      previewCache = { id: null, opened: null };
    }
    var row = els.photoList.querySelector('.photo-item[data-id="' + id + '"]');
    if (row) row.remove();
    if (state.selectedId === id) {
      state.selectedId = null;
      if (state.photos.length) {
        state.selectedId = state.photos[Math.min(idx, state.photos.length - 1)].id;
      }
    }
    if (state.scope === 'selected' && !selectedItem()) state.scope = 'all';
    state.exported = false;
    markSelectedRow(false);
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
  }

  function clearAll() {
    if (state.processing) return;
    if (!state.photos.length) return;
    if (previewCache.opened) previewCache.opened.close();
    previewCache = { id: null, opened: null };
    state.photos = [];
    state.selectedId = null;
    state.scope = 'all';
    state.exported = false;
    state.lastExport = '';
    els.photoList.innerHTML = '';
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
    showToast('All photos removed.', 'info');
  }

  async function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    if (state.adding) {
      showToast('Please wait until the current photos are added.', 'info');
      return;
    }
    var images = [];
    var skipped = 0;
    files.forEach(function (f) {
      if (isImageFile(f)) images.push(f);
      else skipped++;
    });
    if (skipped) {
      showToast(skipped + (skipped === 1 ? ' file was' : ' files were') + ' skipped: not a supported image.', 'error');
    }
    if (!images.length) return;

    state.adding = true;
    refreshSummary();
    var firstAddedId = null;
    var failed = 0;

    for (var i = 0; i < images.length; i++) {
      var file = images[i];
      setUploadStatus(true, 'Reading photos… ' + (i + 1) + ' of ' + images.length);
      await yieldToUI();
      try {
        var info = await makeThumb(file);
        var item = {
          id: state.nextId++,
          file: file,
          name: file.name || 'photo',
          width: info.width,
          height: info.height,
          thumb: info.thumb,
          status: 'pending',
          error: null,
          resultBlob: null,
          resultName: null,
          resultKey: null,
          resultW: 0,
          resultH: 0,
          resultBytes: 0,
          settings: null
        };
        state.photos.push(item);
        appendRow(item);
        if (firstAddedId === null) firstAddedId = item.id;
        if ((i + 1) % 10 === 0) refreshSummary();
      } catch (err) {
        failed++;
      }
    }

    state.adding = false;
    setUploadStatus(false, '');
    state.exported = false;

    if (state.selectedId === null && firstAddedId !== null) {
      state.selectedId = firstAddedId;
      markSelectedRow(false);
    }
    var added = images.length - failed;
    if (failed) {
      showToast(failed + (failed === 1 ? ' photo' : ' photos') + ' could not be read and ' + (failed === 1 ? 'was' : 'were') + ' skipped.', 'error');
    }
    if (added) {
      showToast(added + (added === 1 ? ' photo added.' : ' photos added.'), 'success');
    }
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
  }

  function setUploadStatus(busy, text) {
    if (!text) {
      els.uploadStatus.hidden = true;
      els.uploadStatus.textContent = '';
      els.uploadStatus.classList.remove('is-busy');
      return;
    }
    els.uploadStatus.hidden = false;
    els.uploadStatus.textContent = text;
    els.uploadStatus.classList.toggle('is-busy', !!busy);
  }

  /* --------------------------------------------------------------- settings */

  function updateRangeFill(input) {
    var min = Number(input.min);
    var max = Number(input.max);
    var val = Number(input.value);
    var pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--fill', pct.toFixed(1) + '%');
  }

  function setRadio(name, value) {
    var list = document.querySelectorAll('input[name="' + name + '"]');
    Array.prototype.forEach.call(list, function (input) { input.checked = (input.value === value); });
  }

  function setControlDisabled(container, off) {
    container.classList.toggle('is-off', !!off);
    var inputs = container.querySelectorAll('input');
    Array.prototype.forEach.call(inputs, function (input) { input.disabled = !!off; });
  }

  function syncAssetRow(kind, s) {
    var isLogo = kind === 'logo';
    var assetId = isLogo ? s.logoAsset : s.bannerAsset;
    var fallback = isLogo ? 'default-logo' : 'default-banner';
    var asset = assets[assetId] || assets[fallback];
    var preview = isLogo ? els.logoAssetPreview : els.bannerAssetPreview;
    var nameEl = isLogo ? els.logoAssetName : els.bannerAssetName;
    var resetBtn = isLogo ? els.logoResetAssetBtn : els.bannerResetAssetBtn;
    if (asset) {
      if (preview.getAttribute('src') !== asset.image.src) preview.src = asset.image.src;
      preview.alt = asset.name;
      nameEl.textContent = asset.isDefault ? asset.name : ('Your ' + (isLogo ? 'logo' : 'footer') + ': ' + asset.name);
      preview.title = asset.name + ' (' + asset.width + ' × ' + asset.height + ' px)';
    }
    resetBtn.disabled = (assetId === fallback);
  }

  function syncSettingsUI() {
    var s = displayedSettings();
    var item = selectedItem();

    setRadio('scope', state.scope);
    setRadio('scopeEditor', state.scope);
    setRadio('logoPosition', s.logoPosition);
    setRadio('footerMode', s.footerMode);
    setRadio('format', s.format);
    setRadio('cropAspect', s.crop.aspect);

    els.showLogo.checked = s.showLogo;
    els.showFooter.checked = s.showFooter;

    syncAssetRow('logo', s);
    syncAssetRow('banner', s);

    els.logoSize.value = s.logoSize;
    els.logoSizeVal.textContent = s.logoSize + '%';
    els.logoMargin.value = s.logoMargin;
    els.logoMarginVal.textContent = formatNum(s.logoMargin) + '%';
    els.logoOpacity.value = s.logoOpacity;
    els.logoOpacityVal.textContent = s.logoOpacity + '%';
    els.footerSize.value = s.footerSize;
    els.footerSizeVal.textContent = s.footerSize + '%';
    els.quality.value = s.quality;
    els.qualityVal.textContent = s.quality + '%';

    updateRangeFill(els.logoSize);
    updateRangeFill(els.logoMargin);
    updateRangeFill(els.logoOpacity);
    updateRangeFill(els.footerSize);
    updateRangeFill(els.quality);

    setControlDisabled(els.logoControls, !s.showLogo);
    setControlDisabled(els.footerControls, !s.showFooter);

    els.quality.disabled = (s.format === 'png');
    els.qualityControl.classList.toggle('is-disabled', s.format === 'png');
    els.previewFormat.textContent = s.format === 'png' ? 'PNG · lossless' : 'JPEG · ' + s.quality + '%';

    // Editor panel
    els.cropStraighten.value = s.crop.straighten;
    els.cropStraightenVal.textContent = (s.crop.straighten > 0 ? '+' : '') + s.crop.straighten + '°';
    els.cropZoom.value = s.crop.zoom;
    els.cropZoomVal.textContent = s.crop.zoom + '%';
    updateRangeFill(els.cropStraighten);
    updateRangeFill(els.cropZoom);

    ADJUST_KEYS.forEach(function (key) {
      var input = els.adj[key];
      var out = els.adjVal[key];
      input.value = s.adjust[key];
      out.textContent = formatSigned(s.adjust[key]);
      updateRangeFill(input);
    });

    if (state.scope === 'selected' && item) {
      els.editTargetNote.textContent = 'Editing: ' + item.name + (item.settings ? ' (own edit)' : '');
    } else {
      els.editTargetNote.textContent = 'Editing: all photos';
    }
    els.editTargetNote.title = 'Use the “All photos / This photo only” buttons to change where your edits go.';

    // Crop position arrows work only when the crop is smaller than the photo.
    var pan = panRange(s, item);
    els.panLeftBtn.disabled = !pan.x;
    els.panRightBtn.disabled = !pan.x;
    els.panUpBtn.disabled = !pan.y;
    els.panDownBtn.disabled = !pan.y;
    els.centerCropBtn.disabled = !(pan.x || pan.y);
    els.panPad.classList.toggle('is-off', !(pan.x || pan.y));
  }

  function invalidateStale() {
    var changed = false;
    state.photos.forEach(function (it) {
      if (it.status !== 'done') return;
      var key = settingsKey(effectiveSettings(it));
      if (it.resultKey !== key) {
        it.status = 'pending';
        it.resultBlob = null;
        it.resultName = null;
        it.resultKey = null;
        it.resultW = 0;
        it.resultH = 0;
        it.resultBytes = 0;
        updateItemRow(it);
        changed = true;
      }
    });
    if (changed) {
      state.exported = false;
      state.lastExport = '';
    }
  }

  /* Change one setting. In "All photos" scope it goes to every photo (including photos
     with their own edits). In "This photo only" scope it goes only to the selected photo. */
  function applyField(path, value) {
    var item = selectedItem();
    if (state.scope === 'selected' && item) {
      if (!item.settings) item.settings = Branding.cloneSettings(state.settings);
      setPath(item.settings, path, value);
      item.settings = Branding.cloneSettings(item.settings);
      if (settingsKey(item.settings) === settingsKey(state.settings)) item.settings = null;
      updateItemRow(item);
    } else {
      if (state.scope === 'selected') state.scope = 'all';
      setPath(state.settings, path, value);
      state.settings = Branding.cloneSettings(state.settings);
      state.photos.forEach(function (it) {
        if (!it.settings) return;
        setPath(it.settings, path, value);
        it.settings = Branding.cloneSettings(it.settings);
        if (settingsKey(it.settings) === settingsKey(state.settings)) it.settings = null;
        updateItemRow(it);
      });
    }
    invalidateStale();
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
  }

  function handleSettingsInput(target) {
    if (!target) return;
    if (target.id === 'showBrandingPreview') {
      state.previewBranding = !!target.checked;
      schedulePreview();
      return;
    }
    var name = target.name || '';
    var id = target.id || '';
    var path = null;
    var value = null;

    if (name === 'scope' || name === 'scopeEditor') {
      var want = target.value === 'selected' ? 'selected' : 'all';
      if (want === 'selected' && !selectedItem()) {
        showToast('Select a photo in the list first.', 'info');
        syncSettingsUI();
        return;
      }
      state.scope = want;
      syncSettingsUI();
      refreshSummary();
      schedulePreview();
      return;
    }
    if (name === 'logoPosition' || name === 'footerMode' || name === 'format') { path = name; value = target.value; }
    else if (name === 'cropAspect') {
      path = 'crop.aspect'; value = target.value;
      if (value === 'original') {
        // No crop left: put the crop position back to the centre.
        var cs = displayedSettings();
        if (cs.crop.x) applyField('crop.x', 0);
        if (cs.crop.y) applyField('crop.y', 0);
      }
    }
    else if (id === 'showLogo' || id === 'showFooter') { path = id; value = !!target.checked; }
    else if (id === 'logoSize') { path = 'logoSize'; value = Number(target.value); }
    else if (id === 'logoMargin') { path = 'logoMargin'; value = Number(target.value); }
    else if (id === 'logoOpacity') { path = 'logoOpacity'; value = Number(target.value); }
    else if (id === 'footerSize') { path = 'footerSize'; value = Number(target.value); }
    else if (id === 'quality') { path = 'quality'; value = Number(target.value); }
    else if (id === 'cropStraighten') { path = 'crop.straighten'; value = Number(target.value); }
    else if (id === 'cropZoom') { path = 'crop.zoom'; value = Number(target.value); }
    else if (target.dataset && target.dataset.adjust) { path = 'adjust.' + target.dataset.adjust; value = Number(target.value); }

    if (!path) return;
    applyField(path, value);
  }

  function resetSettings() {
    if (state.processing) return;
    state.settings = Branding.cloneSettings(Branding.DEFAULTS);
    state.photos.forEach(function (it) {
      if (it.settings) { it.settings = null; updateItemRow(it); }
    });
    state.scope = 'all';
    state.exported = false;
    invalidateStale();
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
    showToast('Settings reset to default. Your own logo and footer images stay available in this session.', 'info');
  }

  function resetEdit() {
    if (state.processing || !state.photos.length) return;
    var d = Branding.cloneSettings(Branding.DEFAULTS);
    var item = selectedItem();
    if (state.scope === 'selected' && item) {
      if (!item.settings) item.settings = Branding.cloneSettings(state.settings);
      item.settings.adjust = Branding.cloneAdjust(d.adjust);
      item.settings.crop = Branding.cloneCrop(d.crop);
      if (settingsKey(item.settings) === settingsKey(state.settings)) item.settings = null;
      updateItemRow(item);
    } else {
      state.settings.adjust = Branding.cloneAdjust(d.adjust);
      state.settings.crop = Branding.cloneCrop(d.crop);
      state.photos.forEach(function (it) {
        if (!it.settings) return;
        it.settings.adjust = Branding.cloneAdjust(d.adjust);
        it.settings.crop = Branding.cloneCrop(d.crop);
        if (settingsKey(it.settings) === settingsKey(state.settings)) it.settings = null;
        updateItemRow(it);
      });
    }
    state.exported = false;
    invalidateStale();
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
    showToast('Crop and light reset.', 'info');
  }

  function rotatePhoto(delta) {
    if (state.processing) return;
    var s = displayedSettings();
    var next = (((s.crop.rotate + delta) % 360) + 360) % 360;
    if (s.crop.x) applyField('crop.x', 0);
    if (s.crop.y) applyField('crop.y', 0);
    applyField('crop.rotate', next);
  }

  /* Move the photo inside the crop frame. Positive dx/dy move the photo right/down. */
  function panCropBy(stepX, stepY) {
    if (state.processing || !state.photos.length) return;
    var s = displayedSettings();
    var pan = panRange(s, selectedItem());
    if (stepX && pan.x) {
      applyField('crop.x', round1(clampNum(s.crop.x - stepX, -100, 100)));
    }
    if (stepY && pan.y) {
      applyField('crop.y', round1(clampNum(s.crop.y - stepY, -100, 100)));
    }
  }

  function centerCrop() {
    if (state.processing) return;
    var s = displayedSettings();
    if (s.crop.x) applyField('crop.x', 0);
    if (s.crop.y) applyField('crop.y', 0);
  }

  /* ----------------------------------------------------- copy / paste edits */

  function copyEdit() {
    var item = selectedItem();
    if (!item) { showToast('Select a photo first.', 'info'); return; }
    state.clipboard = { settings: Branding.cloneSettings(effectiveSettings(item)), fromName: item.name };
    refreshSummary();
    showToast('Edit copied from ' + item.name + '. Select another photo and paste it.', 'info');
  }

  function pasteEdit() {
    var item = selectedItem();
    if (!state.clipboard || !item) return;
    if (state.processing) return;
    item.settings = Branding.cloneSettings(state.clipboard.settings);
    if (settingsKey(item.settings) === settingsKey(state.settings)) item.settings = null;
    updateItemRow(item);
    state.exported = false;
    invalidateStale();
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
    showToast('Edit pasted to ' + item.name + '.', 'success');
  }

  function pasteEditToAll() {
    if (!state.clipboard || !state.photos.length || state.processing) return;
    state.settings = Branding.cloneSettings(state.clipboard.settings);
    state.photos.forEach(function (it) {
      if (it.settings) { it.settings = null; updateItemRow(it); }
    });
    state.exported = false;
    invalidateStale();
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
    showToast('Edit pasted to all ' + state.photos.length + ' photos.', 'success');
  }

  function dropOverride() {
    var item = selectedItem();
    if (!item || !item.settings || state.processing) return;
    item.settings = null;
    updateItemRow(item);
    state.exported = false;
    invalidateStale();
    syncSettingsUI();
    refreshSummary();
    schedulePreview();
    showToast('“' + item.name + '” now uses the all-photo settings.', 'info');
  }

  /* ------------------------------------------------------- own logo / footer */

  function resetAsset(kind) {
    if (state.processing) return;
    applyField(kind === 'logo' ? 'logoAsset' : 'bannerAsset', kind === 'logo' ? 'default-logo' : 'default-banner');
    showToast('Default ' + (kind === 'logo' ? 'logo' : 'footer') + ' selected.', 'info');
  }

  async function handleAssetFile(kind, file) {
    if (!file) return;
    var label = kind === 'logo' ? 'logo' : 'footer';
    if (!isImageFile(file)) {
      showToast('Choose an image file for your ' + label + ' (PNG, JPG or WEBP).', 'error');
      return;
    }
    if (state.processing) {
      showToast('Wait until processing finishes before changing the ' + label + '.', 'info');
      return;
    }
    try {
      var info = await loadAssetImage(file);
      var id = 'own-' + kind + '-' + (++state.assetSeq);
      assets[id] = {
        id: id, kind: kind, name: file.name || ('My ' + label),
        image: info.image, width: info.width, height: info.height, isDefault: false
      };
      if (kind === 'logo') {
        applyField('showLogo', true);
        applyField('logoAsset', id);
      } else {
        applyField('showFooter', true);
        applyField('bannerAsset', id);
      }
      showToast('Your ' + label + ' is now used ' + (state.scope === 'selected' && selectedItem() ? 'for this photo.' : 'for all photos.') + ' Size: ' + info.width + ' × ' + info.height + ' px.', 'success');
    } catch (err) {
      showToast('Could not use that image: ' + errorText(err), 'error');
    }
  }

  /* ------------------------------------------------------------ auto enhance */

  async function autoEnhance() {
    if (state.processing || state.adding || state.enhancing) return;
    var item = (state.scope === 'selected') ? selectedItem() : (selectedItem() || state.photos[0]);
    if (state.scope === 'selected' && !item) {
      showToast('Select a photo in the list first.', 'info');
      return;
    }
    if (!item) return;
    state.enhancing = true;
    refreshSummary();
    var opened = null;
    try {
      opened = await openPhoto(item.file);
      var adj = Branding.autoAdjust(opened.source, opened.width, opened.height);
      var any = ADJUST_KEYS.some(function (k) { return adj[k]; });
      if (!any) {
        showToast('Auto enhance found nothing to change in “' + item.name + '”.', 'info');
      } else {
        ADJUST_KEYS.forEach(function (k) { applyField('adjust.' + k, adj[k]); });
        showToast('Auto enhance set the light and colour sliders. Drag any slider to fine-tune.', 'success');
      }
    } catch (err) {
      showToast('Auto enhance failed: ' + errorText(err), 'error');
    } finally {
      if (opened) opened.close();
      state.enhancing = false;
      refreshSummary();
    }
  }

  function switchEditorTab(tab) {
    Array.prototype.forEach.call(document.querySelectorAll('.editor-tab'), function (btn) {
      var on = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.editor-pane'), function (pane) {
      pane.hidden = pane.dataset.pane !== tab;
    });
  }

  /* ---------------------------------------------------------------- preview */

  function schedulePreview() {
    if (previewScheduled) return;
    previewScheduled = true;
    requestAnimationFrame(function () {
      previewScheduled = false;
      renderPreview();
    });
  }

  function updatePreviewChrome() {
    var idx = selectedIndex();
    var item = idx >= 0 ? state.photos[idx] : null;
    var count = state.photos.length;
    els.previewCounter.textContent = (item ? idx + 1 : 0) + ' / ' + count;
    els.prevBtn.disabled = count < 2;
    els.nextBtn.disabled = count < 2;
    if (item) {
      els.previewName.textContent = item.name + (item.settings ? ' · own edit' : '');
    } else {
      els.previewEmpty.hidden = false;
      els.previewCanvas.hidden = true;
      els.previewName.textContent = 'No photo selected';
      els.previewMeta.textContent = count ? 'Select a photo from the list.' : 'Upload photos to start.';
    }
  }

  async function renderPreview() {
    var token = ++previewToken;
    var idx = selectedIndex();
    var item = idx >= 0 ? state.photos[idx] : null;

    if (!item) {
      els.previewCanvas.hidden = true;
      els.previewEmpty.hidden = false;
      els.previewName.textContent = 'No photo selected';
      els.previewMeta.textContent = state.photos.length ? 'Select a photo from the list.' : 'Upload photos to start.';
      return;
    }
    if (!assets['default-logo'] || !assets['default-banner']) return;

    els.previewEmpty.hidden = true;
    els.previewName.textContent = item.name + (item.settings ? ' · own edit' : '');

    var opened;
    if (previewCache.id === item.id && previewCache.opened) {
      opened = previewCache.opened;
    } else {
      if (previewCache.opened) previewCache.opened.close();
      previewCache = { id: null, opened: null };
      try {
        opened = await openPhoto(item.file);
      } catch (err) {
        if (token === previewToken) {
          els.previewCanvas.hidden = true;
          els.previewEmpty.hidden = false;
          els.previewMeta.textContent = 'This photo could not be previewed.';
        }
        return;
      }
      if (token !== previewToken) { opened.close(); return; }
      previewCache = { id: item.id, opened: opened };
    }
    if (token !== previewToken) return;

    var s = Branding.cloneSettings(effectiveSettings(item));
    var a = effectiveAssets(s);

    var probeFrame = Branding.computeFrame(opened.width, opened.height, s);
    var probeLayout = Branding.computeLayout(probeFrame.outW, probeFrame.outH, s, a);
    var scale = Math.min(1, 1600 / probeLayout.outW, 1200 / probeLayout.outH);

    var edited;
    try {
      edited = Branding.renderEdited(opened.source, opened.width, opened.height, s, scale);
    } catch (err) {
      if (token === previewToken) {
        els.previewCanvas.hidden = true;
        els.previewEmpty.hidden = false;
        els.previewMeta.textContent = 'This photo could not be previewed: ' + errorText(err);
      }
      return;
    }

    var layout = Branding.computeLayout(edited.width, edited.height, s, a);
    var cw = Math.max(1, Math.round(layout.outW * scale));
    var ch = Math.max(1, Math.round(layout.outH * scale));
    var canvas = els.previewCanvas;
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    var ctx = canvas.getContext('2d');
    var drawAssets = state.previewBranding ? a : { logo: null, banner: null };
    Branding.draw(ctx, edited.source, edited.width, edited.height, drawAssets, s, scale, layout);
    if (edited.owned) { edited.source.width = 0; edited.source.height = 0; }
    canvas.hidden = false;
    var canPan = probeFrame.maxShiftX > 0.5 || probeFrame.maxShiftY > 0.5;
    canvas.classList.toggle('is-pannable', canPan);
    canvas.title = canPan ? 'Drag to choose which part of the photo stays in the crop.' : '';

    var meta = opened.width + ' × ' + opened.height + ' px';
    if (edited.width !== opened.width || edited.height !== opened.height) {
      meta += ' → crop ' + edited.width + ' × ' + edited.height + ' px';
    }
    meta += ' → export ' + layout.outW + ' × ' + layout.outH + ' px';
    els.previewMeta.textContent = meta;
  }

  /* --------------------------------------------------------------- exporting */

  async function renderPhotoToBlob(photo, photoW, photoH, runSettings, runAssets) {
    var probeFrame = Branding.computeFrame(photoW, photoH, runSettings);
    var probe = Branding.computeLayout(probeFrame.outW, probeFrame.outH, runSettings, runAssets);
    if (probe.outW > 65535 || probe.outH > 65535 || probe.outW * probe.outH > 268000000) {
      throw new Error('This photo is too large for the browser to export (' + probe.outW + ' × ' + probe.outH + ' px).');
    }

    var edited = Branding.renderEdited(photo, photoW, photoH, runSettings, 1);
    try {
      var layout = Branding.computeLayout(edited.width, edited.height, runSettings, runAssets);
      if (layout.outW > 65535 || layout.outH > 65535 || layout.outW * layout.outH > 268000000) {
        throw new Error('This photo is too large for the browser to export (' + layout.outW + ' × ' + layout.outH + ' px).');
      }
      var canvas = document.createElement('canvas');
      canvas.width = layout.outW;
      canvas.height = layout.outH;
      var ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('The browser could not create a drawing surface for this photo.');
      Branding.draw(ctx, edited.source, edited.width, edited.height, runAssets, runSettings, 1, layout);

      var isPng = runSettings.format === 'png';
      var mime = isPng ? 'image/png' : 'image/jpeg';
      var quality = isPng ? undefined : Math.min(1, Math.max(0.01, runSettings.quality / 100));
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, mime, quality); });
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) throw new Error('The browser could not encode this photo. Try PNG or a smaller photo.');
      return { blob: blob, width: layout.outW, height: layout.outH };
    } finally {
      if (edited.owned) { edited.source.width = 0; edited.source.height = 0; }
    }
  }

  function resultsValid() {
    if (state.processing || !state.photos.length) return false;
    return state.photos.every(function (it) {
      return it.status === 'done' && it.resultKey === settingsKey(effectiveSettings(it));
    });
  }

  function countDone() {
    var n = 0;
    state.photos.forEach(function (it) { if (it.status === 'done') n++; });
    return n;
  }

  async function processAll() {
    if (state.processing || !assets['default-logo']) return;
    var targets = state.photos.filter(function (it) {
      return !(it.status === 'done' && it.resultKey === settingsKey(effectiveSettings(it)));
    });
    if (!targets.length) {
      if (state.photos.length) showToast('All photos are already branded with their current edits.', 'info');
      return;
    }

    state.processing = true;
    state.cancelRequested = false;
    state.exported = false;
    els.settingsFields.disabled = true;
    els.editFields.disabled = true;
    refreshSummary();
    setBatchProgress(true, 0, targets.length, 'Starting…');
    await yieldToUI();

    for (var i = 0; i < targets.length; i++) {
      if (state.cancelRequested) break;
      var item = targets[i];
      item.status = 'processing';
      item.error = null;
      updateItemRow(item);
      setBatchProgress(true, i, targets.length, 'Processing ' + (i + 1) + ' of ' + targets.length + ' — ' + item.name);
      await yieldToUI();
      try {
        var run = Branding.cloneSettings(effectiveSettings(item));
        var runKey = settingsKey(run);
        var runAssets = effectiveAssets(run);
        var opened = await openPhoto(item.file);
        try {
          var res = await renderPhotoToBlob(opened.source, opened.width, opened.height, run, runAssets);
          item.resultBlob = res.blob;
          item.resultW = res.width;
          item.resultH = res.height;
          item.resultBytes = res.blob.size;
          item.resultName = outputName(item.name, run.format);
          item.resultKey = runKey;
          item.status = 'done';
        } finally {
          opened.close();
        }
      } catch (err) {
        item.status = 'error';
        item.error = errorText(err);
        item.resultBlob = null;
        item.resultName = null;
        item.resultKey = null;
        item.resultBytes = 0;
      }
      updateItemRow(item);
      setBatchProgress(true, i + 1, targets.length, null);
      refreshSummary();
      await yieldToUI();
    }

    var wasCancelled = state.cancelRequested;
    state.cancelRequested = false;
    state.processing = false;
    els.settingsFields.disabled = false;
    els.editFields.disabled = false;
    dedupeResultNames();
    syncSettingsUI();
    refreshSummary();
    setBatchProgress(false);

    if (wasCancelled) {
      showToast('Processing stopped. ' + countDone() + ' of ' + state.photos.length + ' photos are branded.', 'info');
    } else if (resultsValid()) {
      showToast('All ' + state.photos.length + ' photos are branded. Export them in step 5.', 'success');
    } else {
      showToast('Some photos could not be processed. Hover over “Failed” to see why, then click Process All Photos to retry.', 'error');
    }
  }

  function dedupeResultNames() {
    var used = Object.create(null);
    state.photos.forEach(function (it) {
      if (!it.resultName) return;
      var name = it.resultName;
      var lower = name.toLowerCase();
      if (!used[lower]) { used[lower] = true; return; }
      var base = baseName(name);
      var ext = extName(name);
      var n = 2;
      var candidate;
      do {
        candidate = base + ' (' + n + ').' + ext;
        n++;
      } while (used[candidate.toLowerCase()]);
      used[candidate.toLowerCase()] = true;
      it.resultName = candidate;
    });
  }

  /* ------------------------------------------------------------ ZIP + folder */

  function zipFileName(count) {
    var d = new Date();
    var pad = function (x) { return (x < 10 ? '0' : '') + x; };
    return 'carnations-branded-' + count + (count === 1 ? '-photo-' : '-photos-') +
      d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.zip';
  }

  function triggerDownload(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 60000);
  }

  async function downloadZip() {
    if (!resultsValid() || state.zipping || state.exporting) return;
    var items = state.photos.slice();
    state.zipping = true;
    state.exported = false;
    refreshSummary();
    els.zipProgressText.hidden = false;
    els.zipProgressText.textContent = 'Packing ZIP…';
    await yieldToUI();
    try {
      var zip = new ZipWriter();
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        els.zipProgressText.textContent = 'Packing ZIP… ' + (i + 1) + ' of ' + items.length;
        var stamp = (it.file && it.file.lastModified) ? new Date(it.file.lastModified) : new Date();
        await zip.add(it.resultName, it.resultBlob, stamp);
        if (i % 5 === 4) await yieldToUI();
      }
      els.zipProgressText.textContent = 'Finalising ZIP…';
      await yieldToUI();
      var blob = zip.generate();
      var name = zipFileName(items.length);
      triggerDownload(blob, name);
      state.exported = true;
      state.lastExport = 'Downloaded “' + name + '”.';
      showToast('ZIP downloaded: ' + name, 'success');
    } catch (err) {
      showToast('Could not build the ZIP: ' + errorText(err), 'error');
    } finally {
      state.zipping = false;
      els.zipProgressText.hidden = true;
      refreshSummary();
    }
  }

  /* Ask the browser for a folder, then write every branded photo into it. */
  async function saveAllToFolder() {
    if (!resultsValid() || state.zipping || state.exporting) return;
    if (typeof window.showDirectoryPicker !== 'function') {
      showToast('This browser cannot write to a folder. Use “Download ZIP” instead (Chrome and Edge can save to a folder).', 'error');
      return;
    }
    var dir;
    try {
      dir = await window.showDirectoryPicker({ id: 'carnations-output', mode: 'readwrite' });
    } catch (err) {
      if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
      showToast('Could not open a folder: ' + errorText(err) + ' You can still use “Download ZIP”.', 'error');
      return;
    }
    if (!dir) return;

    var items = state.photos.slice();
    var saved = 0;
    state.exporting = true;
    state.exported = false;
    refreshSummary();
    els.zipProgressText.hidden = false;
    els.zipProgressText.textContent = 'Saving…';
    await yieldToUI();
    try {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        els.zipProgressText.textContent = 'Saving ' + (i + 1) + ' of ' + items.length + ' — ' + it.resultName;
        await yieldToUI();
        var handle = await dir.getFileHandle(it.resultName, { create: true });
        var writable = await handle.createWritable();
        await writable.write(it.resultBlob);
        await writable.close();
        saved++;
      }
      state.exported = true;
      state.lastExport = 'Saved ' + saved + (saved === 1 ? ' photo' : ' photos') + ' to the folder “' + (dir.name || 'you chose') + '”.';
      showToast(saved + (saved === 1 ? ' photo saved' : ' photos saved') + ' to the folder “' + (dir.name || 'you chose') + '”.', 'success');
    } catch (err) {
      state.exported = saved > 0;
      state.lastExport = saved > 0 ? ('Saved ' + saved + ' photos, then stopped: ' + errorText(err)) : '';
      showToast('Could not save to the folder' + (saved ? ' after ' + saved + ' photos' : '') + ': ' + errorText(err) + ' You can still use “Download ZIP”.', 'error');
    } finally {
      state.exporting = false;
      els.zipProgressText.hidden = true;
      refreshSummary();
    }
  }

  /* Save only the selected photo. Uses the browser's save dialog when it is available. */
  async function saveSelectedPhoto() {
    var item = selectedItem();
    if (!item || state.zipping || state.exporting) return;
    if (!selectedReady()) {
      showToast('Process the selected photo first (step 4), then save it.', 'info');
      return;
    }
    var blob = item.resultBlob;
    var name = item.resultName;
    var isPng = /\.png$/i.test(name || '');

    if (typeof window.showSaveFilePicker === 'function') {
      try {
        var handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{
            description: isPng ? 'PNG image' : 'JPEG image',
            accept: isPng ? { 'image/png': ['.png'] } : { 'image/jpeg': ['.jpg', '.jpeg'] }
          }]
        });
        var writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        state.exported = true;
        state.lastExport = 'Saved the photo as “' + (handle.name || name) + '”.';
        refreshSummary();
        showToast('Photo saved as “' + (handle.name || name) + '”.', 'success');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        showToast('The save dialog did not open, so a normal download starts instead.', 'info');
      }
    }
    triggerDownload(blob, name);
    state.exported = true;
    state.lastExport = 'Downloaded “' + name + '”.';
    refreshSummary();
    showToast('Downloaded: ' + name, 'success');
  }

  /* --------------------------------------------------------------------- UI */

  function setBatchProgress(active, done, total, text) {
    if (!active) {
      els.batchProgressWrap.hidden = true;
      els.batchProgressWrap.classList.remove('is-active');
      return;
    }
    els.batchProgressWrap.hidden = false;
    els.batchProgressWrap.classList.add('is-active');
    var pct = total ? Math.round((done / total) * 100) : 0;
    els.batchProgressBar.style.width = pct + '%';
    els.batchProgressTrack.setAttribute('aria-valuenow', String(pct));
    els.batchProgressText.textContent = text || ('Processed ' + done + ' of ' + total);
  }

  function setStep(name, done) {
    steps.forEach(function (step) {
      if (step.dataset.step === name) step.classList.toggle('is-done', !!done);
    });
  }

  function updateDownloadUI(valid, currentDone, total, bytes) {
    var busy = state.zipping || state.exporting;
    els.saveFolderBtn.disabled = !valid || busy;
    els.downloadZipBtn.disabled = !valid || busy;
    els.saveSelectedBtn.disabled = busy || !selectedReady();
    els.saveFolderLabel.textContent = state.exporting ? 'Saving…' : 'Save all photos to a folder…';
    els.zipLabel.textContent = state.zipping ? 'Packing ZIP…' : 'Download ZIP';
    els.saveSelectedBtn.title = selectedReady() ? 'Save only the selected photo' : 'Process the selected photo first';

    if (!total) {
      els.zipSummary.textContent = 'No branded photos yet.';
      els.zipNote.textContent = 'Upload photos in step 1, then click “Process All Photos” in step 4.';
    } else if (state.processing) {
      els.zipSummary.textContent = 'Branding photos…';
      els.zipNote.textContent = 'The export buttons work when processing finishes.';
    } else if (!valid) {
      els.zipSummary.textContent = currentDone + ' of ' + total + (total === 1 ? ' photo' : ' photos') + ' branded.';
      els.zipNote.textContent = 'Click “Process All Photos” in step 4 to finish' +
        (selectedReady() ? ' — or use “Save this photo…” to save the selected photo now.' : '.');
    } else {
      els.zipSummary.textContent = 'Ready: ' + total + (total === 1 ? ' photo' : ' photos') + ' · about ' + formatBytes(bytes);
      if (state.exported && state.lastExport) {
        els.zipNote.textContent = state.lastExport + ' Click again to export a fresh copy.';
      } else {
        els.zipNote.textContent = '“Save all photos to a folder” asks you to pick a folder. “Download ZIP” makes one ZIP file. “Save this photo…” saves only the selected photo. Names keep the original filename and add “_carnations”.';
      }
    }
  }

  function refreshSummary() {
    var total = state.photos.length;
    var failed = 0;
    var currentDone = 0;
    var bytes = 0;
    state.photos.forEach(function (it) {
      if (it.status === 'done') {
        if (it.resultKey === settingsKey(effectiveSettings(it))) {
          currentDone++;
          bytes += it.resultBytes || 0;
        }
      } else if (it.status === 'error') {
        failed++;
      }
    });
    var valid = !state.processing && total > 0 && currentDone === total;
    var item = selectedItem();

    els.photoCount.textContent = total + (total === 1 ? ' photo' : ' photos');
    els.clearAllBtn.disabled = total === 0 || state.processing || state.adding;
    els.listEmpty.hidden = total > 0;

    els.statTotal.textContent = String(total);
    els.statDone.textContent = String(currentDone);
    els.statFailed.textContent = String(failed);

    els.processAllBtn.disabled = total === 0 || state.processing || state.adding;
    els.processLabel.textContent = state.processing ? 'Processing…' : 'Process All Photos';
    els.cancelBtn.hidden = !state.processing;
    els.cancelBtn.disabled = state.cancelRequested;
    els.cancelBtn.textContent = state.cancelRequested ? 'Stopping…' : 'Cancel';

    var customized = 0;
    state.photos.forEach(function (it) { if (it.settings) customized++; });

    var note;
    if (!total) note = 'Upload photos first. Then brand all of them in one click.';
    else if (state.processing) note = 'Branding photos with their current edits. Wait for it to finish before changing settings.';
    else if (valid) note = 'All ' + total + (total === 1 ? ' photo is' : ' photos are') + ' branded. Export them in step 5.';
    else if (failed && currentDone) note = currentDone + ' of ' + total + ' photos are branded. ' + failed + ' failed — click Process All Photos to retry.';
    else if (failed) note = failed + (failed === 1 ? ' photo' : ' photos') + ' failed to process. Click Process All Photos to retry.';
    else if (currentDone > 0) note = currentDone + ' of ' + total + ' photos are branded. Click Process All Photos to finish.';
    else note = total + (total === 1 ? ' photo is' : ' photos are') + ' ready. Click Process All Photos to brand ' + (total === 1 ? 'it' : 'them') + '.';
    if (customized && !state.processing) {
      note += ' ' + customized + (customized === 1 ? ' photo has' : ' photos have') + ' their own edit.';
    }
    els.batchNote.textContent = note;
    els.statFailed.parentNode.classList.toggle('is-hot', !!failed && !state.processing);

    updateDownloadUI(valid, currentDone, total, bytes);

    // Editor / clipboard buttons
    els.copyEditBtn.disabled = !item || state.processing;
    els.pasteEditBtn.disabled = !state.clipboard || !item || state.processing;
    els.pasteAllBtn.disabled = !state.clipboard || !total || state.processing;
    els.dropOverrideBtn.disabled = !item || !item.settings || state.processing;
    els.resetEditBtn.disabled = !total || state.processing;
    els.autoEnhanceBtn.disabled = !total || state.processing || state.adding || state.enhancing;
    if (state.clipboard) {
      els.clipboardNote.textContent = 'Copied from “' + state.clipboard.fromName + '”. Paste it to the selected photo or to all photos.';
    } else {
      els.clipboardNote.textContent = 'Copy the edits of one photo, then paste them to another photo or to all photos.';
    }

    setStep('upload', total > 0);
    setStep('settings', total > 0);
    setStep('preview', total > 0 && state.selectedId !== null);
    setStep('batch', valid);
    setStep('download', valid && state.exported);

    updatePreviewChrome();
  }

  function showToast(message, type) {
    var host = els.toasts;
    if (!host) return;
    var kind = type || 'info';
    var el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.setAttribute('role', 'status');

    var icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.innerHTML = ICONS[kind] || ICONS.info;

    var text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;

    el.appendChild(icon);
    el.appendChild(text);
    host.appendChild(el);
    while (host.children.length > 4) host.removeChild(host.firstChild);

    setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 4200);
  }

  /* ------------------------------------------------------------------ events */

  function hasDraggedFiles(e) {
    var dt = e.dataTransfer;
    if (!dt || !dt.types) return false;
    for (var i = 0; i < dt.types.length; i++) {
      if (dt.types[i] === 'Files') return true;
    }
    return false;
  }

  function onDragEnter(e) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    document.body.classList.add('is-dragging');
  }

  function onDragOver(e) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'copy'; } catch (err) { /* ignore */ }
  }

  function onDragLeave(e) {
    if (!hasDraggedFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) document.body.classList.remove('is-dragging');
  }

  function onDrop(e) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('is-dragging');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      addFiles(e.dataTransfer.files);
    }
  }

  function onListClick(e) {
    var removeBtn = e.target.closest ? e.target.closest('[data-action="remove"]') : null;
    if (removeBtn) {
      var owner = removeBtn.closest('.photo-item');
      if (owner) removePhoto(Number(owner.dataset.id));
      return;
    }
    var row = e.target.closest ? e.target.closest('.photo-item') : null;
    if (row) selectPhoto(Number(row.dataset.id));
  }

  function onListKeyDown(e) {
    var row = e.target.closest ? e.target.closest('.photo-item') : null;
    if (!row) return;
    if (e.target.classList && e.target.classList.contains('photo-remove')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectPhoto(Number(row.dataset.id));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removePhoto(Number(row.dataset.id));
    }
  }

  /* Drag the photo on the preview to choose the crop position. */
  function onPanDown(e) {
    if (state.processing || state.adding || e.button > 0) return;
    var item = selectedItem();
    if (!item) return;
    if (!els.previewCanvas.classList.contains('is-pannable')) return;
    var frame = Branding.computeFrame(item.width, item.height, displayedSettings());
    if (frame.maxShiftX <= 0.5 && frame.maxShiftY <= 0.5) return;
    e.preventDefault();
    panDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, frame: frame };
    try { els.previewCanvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    els.previewCanvas.classList.add('is-dragging');
    switchEditorTab('crop');
  }

  function onPanMove(e) {
    if (!panDrag || e.pointerId !== panDrag.id) return;
    var item = selectedItem();
    if (!item || state.processing) return;
    var rect = els.previewCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dx = e.clientX - panDrag.x;
    var dy = e.clientY - panDrag.y;
    panDrag.x = e.clientX;
    panDrag.y = e.clientY;
    if (!dx && !dy) return;
    var f = panDrag.frame;
    var s = displayedSettings();
    // The preview shows the whole crop frame, so a drag of `dx` CSS pixels moves
    // the photo by dx * winW / rect.width pixels inside the crop space.
    if (f.maxShiftX > 0.5) {
      var nx = s.crop.x - (dx / rect.width) * (f.winW / f.maxShiftX) * 100;
      applyField('crop.x', round1(clampNum(nx, -100, 100)));
    }
    if (f.maxShiftY > 0.5) {
      var ny = s.crop.y - (dy / rect.height) * (f.winH / f.maxShiftY) * 100;
      applyField('crop.y', round1(clampNum(ny, -100, 100)));
    }
  }

  function onPanEnd(e) {
    if (!panDrag || (e && e.pointerId !== undefined && e.pointerId !== panDrag.id)) return;
    try { els.previewCanvas.releasePointerCapture(panDrag.id); } catch (err) { /* ignore */ }
    panDrag = null;
    els.previewCanvas.classList.remove('is-dragging');
  }

  function cacheEls() {
    [
      'fileInput', 'dropzone', 'uploadStatus', 'photoList', 'photoCount', 'clearAllBtn', 'listEmpty',
      'settingsFields', 'showLogo', 'showFooter',
      'logoAssetPreview', 'logoAssetName', 'logoUploadBtn', 'logoResetAssetBtn', 'logoFileInput', 'logoControls',
      'bannerAssetPreview', 'bannerAssetName', 'bannerUploadBtn', 'bannerResetAssetBtn', 'bannerFileInput', 'footerControls',
      'logoSize', 'logoSizeVal', 'logoMargin', 'logoMarginVal', 'logoOpacity', 'logoOpacityVal',
      'footerSize', 'footerSizeVal', 'quality', 'qualityVal', 'qualityControl', 'resetBtn',
      'editFields', 'editTargetNote', 'showBrandingPreview', 'logoAssetRow', 'bannerAssetRow',
      'rotateLeftBtn', 'rotateRightBtn', 'cropStraighten', 'cropStraightenVal', 'cropZoom', 'cropZoomVal', 'autoEnhanceBtn',
      'panPad', 'panUpBtn', 'panDownBtn', 'panLeftBtn', 'panRightBtn', 'centerCropBtn',
      'copyEditBtn', 'pasteEditBtn', 'pasteAllBtn', 'clipboardNote', 'dropOverrideBtn', 'resetEditBtn',
      'previewStage', 'previewCanvas', 'previewEmpty', 'previewCounter', 'previewName', 'previewMeta', 'previewFormat', 'prevBtn', 'nextBtn',
      'processAllBtn', 'processLabel', 'cancelBtn', 'batchProgressWrap', 'batchProgressTrack', 'batchProgressBar', 'batchProgressText', 'batchNote',
      'statTotal', 'statDone', 'statFailed',
      'saveFolderBtn', 'saveFolderLabel', 'downloadZipBtn', 'zipLabel', 'saveSelectedBtn', 'zipSummary', 'zipNote', 'zipProgressText', 'toasts'
    ].forEach(function (id) { els[id] = $(id); });
    els.adj = {};
    els.adjVal = {};
    ADJUST_KEYS.forEach(function (key) {
      var cap = key.charAt(0).toUpperCase() + key.slice(1);
      els.adj[key] = $('adj' + cap);
      els.adjVal[key] = $('adj' + cap + 'Val');
    });
    steps = Array.prototype.slice.call(document.querySelectorAll('.stepper .step'));
  }

  function bindFieldEvents(root) {
    root.addEventListener('input', function (e) {
      if (e.target && e.target.type === 'range') handleSettingsInput(e.target);
    });
    root.addEventListener('change', function (e) {
      if (e.target && e.target.type !== 'range') handleSettingsInput(e.target);
    });
  }

  function bindEvents() {
    els.fileInput.addEventListener('change', function () {
      var files = Array.prototype.slice.call(els.fileInput.files || []);
      els.fileInput.value = '';
      addFiles(files);
    });

    els.dropzone.addEventListener('click', function () {
      if (!state.adding) els.fileInput.click();
    });
    els.dropzone.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target !== els.dropzone) return; // the inner button handles its own keys
      e.preventDefault();
      els.fileInput.click();
    });

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', function () {
      dragDepth = 0;
      document.body.classList.remove('is-dragging');
    });

    els.photoList.addEventListener('click', onListClick);
    els.photoList.addEventListener('keydown', onListKeyDown);
    els.clearAllBtn.addEventListener('click', clearAll);
    els.processAllBtn.addEventListener('click', processAll);
    els.cancelBtn.addEventListener('click', function () {
      if (!state.processing) return;
      state.cancelRequested = true;
      refreshSummary();
      els.batchProgressText.textContent = 'Stopping after the current photo…';
    });

    bindFieldEvents(els.settingsFields);
    bindFieldEvents(els.editFields);
    els.resetBtn.addEventListener('click', resetSettings);

    // Own logo and footer images
    els.logoUploadBtn.addEventListener('click', function () { els.logoFileInput.click(); });
    els.bannerUploadBtn.addEventListener('click', function () { els.bannerFileInput.click(); });
    els.logoFileInput.addEventListener('change', function () {
      var f = els.logoFileInput.files && els.logoFileInput.files[0];
      els.logoFileInput.value = '';
      handleAssetFile('logo', f);
    });
    els.bannerFileInput.addEventListener('change', function () {
      var f = els.bannerFileInput.files && els.bannerFileInput.files[0];
      els.bannerFileInput.value = '';
      handleAssetFile('banner', f);
    });
    els.logoResetAssetBtn.addEventListener('click', function () { resetAsset('logo'); });
    els.bannerResetAssetBtn.addEventListener('click', function () { resetAsset('banner'); });

    // Editor tools
    els.rotateLeftBtn.addEventListener('click', function () { rotatePhoto(-90); });
    els.rotateRightBtn.addEventListener('click', function () { rotatePhoto(90); });
    els.panUpBtn.addEventListener('click', function () { panCropBy(0, -10); });
    els.panDownBtn.addEventListener('click', function () { panCropBy(0, 10); });
    els.panLeftBtn.addEventListener('click', function () { panCropBy(-10, 0); });
    els.panRightBtn.addEventListener('click', function () { panCropBy(10, 0); });
    els.centerCropBtn.addEventListener('click', centerCrop);
    els.autoEnhanceBtn.addEventListener('click', autoEnhance);
    els.previewCanvas.addEventListener('pointerdown', onPanDown);
    els.previewCanvas.addEventListener('pointermove', onPanMove);
    els.previewCanvas.addEventListener('pointerup', onPanEnd);
    els.previewCanvas.addEventListener('pointercancel', onPanEnd);
    Array.prototype.forEach.call(document.querySelectorAll('.editor-tab'), function (btn) {
      btn.addEventListener('click', function () { switchEditorTab(btn.dataset.tab); });
    });
    els.copyEditBtn.addEventListener('click', copyEdit);
    els.pasteEditBtn.addEventListener('click', pasteEdit);
    els.pasteAllBtn.addEventListener('click', pasteEditToAll);
    els.dropOverrideBtn.addEventListener('click', dropOverride);
    els.resetEditBtn.addEventListener('click', resetEdit);

    els.prevBtn.addEventListener('click', function () { stepPhoto(-1); });
    els.nextBtn.addEventListener('click', function () { stepPhoto(1); });
    els.downloadZipBtn.addEventListener('click', downloadZip);
    els.saveFolderBtn.addEventListener('click', saveAllToFolder);
    els.saveSelectedBtn.addEventListener('click', saveSelectedPhoto);

    window.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (t && t.closest && t.closest('.editor-panel')) return;
      if (e.key === 'ArrowLeft') stepPhoto(-1);
      else if (e.key === 'ArrowRight') stepPhoto(1);
    });
  }

  /* -------------------------------------------------------------------- init */

  async function init() {
    cacheEls();
    state.settings = Branding.cloneSettings(Branding.DEFAULTS);
    bindEvents();
    syncSettingsUI();
    refreshSummary();
    try {
      await loadAssets();
    } catch (err) {
      showToast('Could not load the Carnations branding images: ' + errorText(err), 'error');
    }
    syncSettingsUI();
    window.__carnationsReady = true;
    renderPreview();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
