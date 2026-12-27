/* Carnations Studio – photo editing, branding layout and drawing engine.
   The same code draws the live preview and the exported image, so they always match. */
(function (global) {
  'use strict';

  function clamp(min, max, v) {
    v = Number(v);
    if (!isFinite(v)) return min;
    return v < min ? min : (v > max ? max : v);
  }

  function clampOr(v, min, max, fallback) {
    if (v === undefined || v === null || v === '' || !isFinite(Number(v))) return fallback;
    v = Number(v);
    return v < min ? min : (v > max ? max : v);
  }

  function cloneAdjust(a) {
    a = a || {};
    return {
      brightness: clampOr(a.brightness, -100, 100, 0),
      exposure: clampOr(a.exposure, -100, 100, 0),
      contrast: clampOr(a.contrast, -100, 100, 0),
      highlights: clampOr(a.highlights, -100, 100, 0),
      shadows: clampOr(a.shadows, -100, 100, 0),
      vignette: clampOr(a.vignette, 0, 100, 0),
      saturation: clampOr(a.saturation, -100, 100, 0),
      warmth: clampOr(a.warmth, -100, 100, 0)
    };
  }

  function cloneCrop(c) {
    c = c || {};
    var rotate = ((Math.round(Number(c.rotate) || 0) % 360) + 360) % 360;
    rotate = (Math.round(rotate / 90) * 90) % 360;
    var aspect = (typeof c.aspect === 'string' && ASPECTS.hasOwnProperty(c.aspect)) ? c.aspect : 'original';
    return {
      aspect: aspect,
      straighten: clamp(-45, 45, Math.round(Number(c.straighten) || 0)),
      rotate: rotate,
      zoom: clamp(100, 400, Math.round(Number(c.zoom) || 100)),
      x: Math.round(clampOr(c.x, -100, 100, 0) * 10) / 10,  // crop position, -100..100 (% of the free range)
      y: Math.round(clampOr(c.y, -100, 100, 0) * 10) / 10
    };
  }

  var ASPECTS = {
    'original': null,
    '1:1': 1,
    '4:5': 4 / 5,
    '5:4': 5 / 4,
    '3:4': 3 / 4,
    '4:3': 4 / 3,
    '2:3': 2 / 3,
    '3:2': 3 / 2,
    '16:9': 16 / 9,
    '9:16': 9 / 16
  };

  var DEFAULTS = {
    showLogo: true,
    logoPosition: 'top-center',  // 'top-left' | 'top-center' | 'top-right'
    logoSize: 26,                // logo width, % of photo width
    logoMargin: 4,               // distance from the top and side edges, % of photo width
    logoOpacity: 100,            // logo opacity, %
    logoAsset: 'default-logo',   // id of the top image (default or uploaded)
    showFooter: true,
    footerSize: 100,             // banner width, % of photo width
    footerMode: 'overlay',       // 'overlay' (on the photo) | 'below' (under the photo)
    bannerAsset: 'default-banner', // id of the bottom image (default or uploaded)
    format: 'jpeg',              // 'jpeg' | 'png'
    quality: 95,                 // JPEG quality, %
    adjust: cloneAdjust(null),   // light + colour sliders, each -100..100
    crop: cloneCrop(null)        // aspect, straighten, rotate, zoom
  };

  function normalizeSettings(s) {
    s = s || {};
    var out = {
      showLogo: s.showLogo !== false,
      logoPosition: (s.logoPosition === 'top-left' || s.logoPosition === 'top-right') ? s.logoPosition : 'top-center',
      logoSize: clamp(10, 50, s.logoSize === undefined ? DEFAULTS.logoSize : s.logoSize),
      logoMargin: clamp(0, 15, s.logoMargin === undefined ? DEFAULTS.logoMargin : s.logoMargin),
      logoOpacity: clamp(0, 100, s.logoOpacity === undefined ? DEFAULTS.logoOpacity : s.logoOpacity),
      logoAsset: typeof s.logoAsset === 'string' && s.logoAsset ? s.logoAsset : DEFAULTS.logoAsset,
      showFooter: s.showFooter !== false,
      footerSize: clamp(10, 100, s.footerSize === undefined ? DEFAULTS.footerSize : s.footerSize),
      footerMode: s.footerMode === 'below' ? 'below' : 'overlay',
      bannerAsset: typeof s.bannerAsset === 'string' && s.bannerAsset ? s.bannerAsset : DEFAULTS.bannerAsset,
      format: s.format === 'png' ? 'png' : 'jpeg',
      quality: clamp(70, 100, s.quality === undefined ? DEFAULTS.quality : s.quality),
      adjust: cloneAdjust(s.adjust),
      crop: cloneCrop(s.crop)
    };
    return out;
  }

  function cloneSettings(s) {
    var n = normalizeSettings(s);
    return {
      showLogo: n.showLogo,
      logoPosition: n.logoPosition,
      logoSize: n.logoSize,
      logoMargin: n.logoMargin,
      logoOpacity: n.logoOpacity,
      logoAsset: n.logoAsset,
      showFooter: n.showFooter,
      footerSize: n.footerSize,
      footerMode: n.footerMode,
      bannerAsset: n.bannerAsset,
      format: n.format,
      quality: n.quality,
      adjust: cloneAdjust(n.adjust),
      crop: cloneCrop(n.crop)
    };
  }

  /* Work out the photo frame after crop, straighten, rotation and zoom.
     Returns the window in rotated space and the output frame size. */
  function computeFrame(photoW, photoH, settings) {
    var crop = cloneCrop(settings && settings.crop);
    var rotate = crop.rotate;
    var straighten = crop.straighten;
    var quarter = (rotate % 180) === 90;
    var rw = quarter ? photoH : photoW;
    var rh = quarter ? photoW : photoH;

    var a = Math.abs(straighten) * Math.PI / 180;
    var cover = straighten ? (Math.cos(a) + Math.max(rw / rh, rh / rw) * Math.sin(a)) : 1;

    var winW = rw;
    var winH = rh;
    var ratio = ASPECTS.hasOwnProperty(crop.aspect) ? ASPECTS[crop.aspect] : null;
    if (ratio) {
      if (rw / rh > ratio) winW = rh * ratio;
      else winH = rw / ratio;
    }
    var zoom = crop.zoom / 100;
    winW = winW / zoom;
    winH = winH / zoom;

    // Crop position: the window can move inside the rotated photo. 0 = centre,
    // -100 / +100 = as far left/up or right/down as the photo allows.
    var maxShiftX = Math.max(0, (rw - winW) / 2);
    var maxShiftY = Math.max(0, (rh - winH) / 2);
    var panX = maxShiftX * (crop.x / 100);
    var panY = maxShiftY * (crop.y / 100);

    var outW = Math.max(1, Math.round(winW));
    var outH = Math.max(1, Math.round(winH));
    var untouched = rotate === 0 && straighten === 0 && !ratio && zoom === 1;

    return {
      photoW: photoW,
      photoH: photoH,
      rotate: rotate,
      straighten: straighten,
      cover: cover,
      winW: winW,
      winH: winH,
      maxShiftX: maxShiftX,
      maxShiftY: maxShiftY,
      panX: panX,
      panY: panY,
      outW: untouched ? Math.round(photoW) : outW,
      outH: untouched ? Math.round(photoH) : outH,
      untouched: untouched
    };
  }

  function hasAdjustments(adj) {
    return !!(adj && (adj.brightness || adj.exposure || adj.contrast || adj.highlights ||
      adj.shadows || adj.vignette || adj.saturation || adj.warmth));
  }

  /* Apply the light and colour sliders to the pixels of a canvas. */
  function applyAdjustments(ctx, w, h, adjust) {
    if (!hasAdjustments(adjust)) return 0;
    var img;
    try { img = ctx.getImageData(0, 0, w, h); } catch (err) { return 0; }
    var data = img.data;
    var b = Number(adjust.brightness) || 0;
    var e = Number(adjust.exposure) || 0;
    var c = Number(adjust.contrast) || 0;
    var hi = Number(adjust.highlights) || 0;
    var sh = Number(adjust.shadows) || 0;
    var vg = Number(adjust.vignette) || 0;
    var sat = Number(adjust.saturation) || 0;
    var warm = Number(adjust.warmth) || 0;

    // Base tone (brightness, exposure, contrast) as a lookup table.
    var useTone = !!(b || e || c);
    var lut = new Uint8ClampedArray(256);
    if (useTone) {
      var exp = e ? Math.pow(2, e / 100) : 1;
      var bo = (b / 100) * 80;
      var cf = c >= 0 ? 1 + (c / 100) * 1.2 : 1 + (c / 100) * 0.85;
      for (var v = 0; v < 256; v++) {
        lut[v] = ((v * exp + bo - 128) * cf) + 128;
      }
    }
    var shK = (sh / 100) * 0.9;
    var hiK = (hi / 100) * 0.6;
    var useRecover = !!(hi || sh);
    var satF = 1 + sat / 100;
    var useSat = !!sat;
    var rGain = 1 + (warm / 100) * 0.28;
    var bGain = 1 - (warm / 100) * 0.28;
    var useWarm = !!warm;
    var vgK = (vg / 100) * 0.85;
    var useVg = vg > 0;

    var cx = w / 2;
    var cy = h / 2;
    var invMax = 1 / Math.sqrt(2);

    for (var y = 0; y < h; y++) {
      var ny = (y + 0.5 - cy) / cy;
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        var r = data[i];
        var g = data[i + 1];
        var bl = data[i + 2];
        if (useTone) { r = lut[r & 255]; g = lut[g & 255]; bl = lut[bl & 255]; }
        if (useRecover) {
          var L = (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255;
          var m = 1;
          if (shK) { var ts = 1 - L * 2; if (ts > 0) m += shK * ts * ts; }
          if (hiK) { var th = L * 2 - 1; if (th > 0) m += hiK * th * th; }
          if (m !== 1) { r *= m; g *= m; bl *= m; }
        }
        if (useSat) {
          var lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
          r = lum + (r - lum) * satF;
          g = lum + (g - lum) * satF;
          bl = lum + (bl - lum) * satF;
        }
        if (useWarm) { r *= rGain; bl *= bGain; }
        if (useVg) {
          var nx = (x + 0.5 - cx) / cx;
          var d = Math.sqrt(nx * nx + ny * ny) * invMax;
          if (d > 0.35) {
            var td = (d - 0.35) / 0.65;
            if (td > 1) td = 1;
            var mm = 1 - vgK * td * td;
            r *= mm; g *= mm; bl *= mm;
          }
        }
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = bl;
      }
    }
    ctx.putImageData(img, 0, 0);
    return 1;
  }

  /* Make the edited photo: crop, rotate, straighten, zoom, then light and colour.
     Returns a drawable source and its frame size. If nothing changes, the original
     photo is returned untouched (no extra memory, no quality loss). */
  function renderEdited(photo, photoW, photoH, settings, scale) {
    var s = (scale && scale > 0) ? scale : 1;
    var frame = computeFrame(photoW, photoH, settings);
    var adj = cloneAdjust(settings && settings.adjust);
    var useAdj = hasAdjustments(adj);

    if (frame.untouched && !useAdj) {
      return { source: photo, width: Math.round(photoW), height: Math.round(photoH), owned: false, frame: frame };
    }

    var cw = Math.max(1, Math.round(frame.outW * s));
    var ch = Math.max(1, Math.round(frame.outH * s));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d', { willReadFrequently: useAdj });
    if (!ctx) throw new Error('The browser could not create a drawing surface for this photo.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (frame.untouched) {
      ctx.drawImage(photo, 0, 0, cw, ch);
    } else {
      // Output pixel = frame centre + k * (R(straighten) * cover * R(rotate) * source pixel - crop position).
      var k = cw / frame.winW;
      ctx.translate(cw / 2, ch / 2);
      ctx.scale(k, k);
      ctx.translate(-frame.panX, -frame.panY);
      ctx.rotate(frame.straighten * Math.PI / 180);
      ctx.scale(frame.cover, frame.cover);
      ctx.rotate(frame.rotate * Math.PI / 180);
      ctx.drawImage(photo, -photoW / 2, -photoH / 2, photoW, photoH);
    }

    if (useAdj) applyAdjustments(ctx, cw, ch, adj);

    return { source: canvas, width: frame.outW, height: frame.outH, owned: true, frame: frame };
  }

  /* Work out where the logo and the contact banner go on the edited photo frame.
     All sizes are proportional, so the layout adapts to any photo size or aspect ratio. */
  function computeLayout(frameW, frameH, settings, assets) {
    var mode = settings.footerMode === 'below' ? 'below' : 'overlay';
    var outW = Math.round(frameW);
    var outH = Math.round(frameH);

    // Contact banner: width follows the photo width, height follows the banner's own ratio.
    var banner = (settings.showFooter !== false && assets && assets.banner) ? assets.banner : null;
    var bannerW = 0, bannerH = 0, bannerX = 0, bannerY = 0;
    if (banner) {
      bannerW = frameW * (settings.footerSize / 100);
      bannerH = bannerW * (banner.height / banner.width);
      if (mode === 'below') {
        bannerH = Math.max(1, Math.round(bannerH));
        outH = Math.round(frameH) + bannerH;
      }
      bannerX = (frameW - bannerW) / 2;
      bannerY = mode === 'below' ? Math.round(frameH) : frameH - bannerH;
    } else {
      mode = 'overlay';
    }

    // Top image: width follows the photo width, height follows the image's own ratio.
    var logo = (settings.showLogo !== false && assets && assets.logo) ? assets.logo : null;
    var logoW = 0, logoH = 0, logoX = 0, logoY = 0;
    if (logo) {
      logoW = frameW * (settings.logoSize / 100);
      logoH = logoW * (logo.height / logo.width);
      var margin = frameW * (settings.logoMargin / 100);
      if (settings.logoPosition === 'top-left') logoX = margin;
      else if (settings.logoPosition === 'top-right') logoX = frameW - margin - logoW;
      else logoX = (frameW - logoW) / 2;
      logoY = margin;
    }

    return {
      mode: mode,
      outW: outW,
      outH: outH,
      photoW: frameW,
      photoH: frameH,
      bannerX: bannerX,
      bannerY: bannerY,
      bannerW: bannerW,
      bannerH: bannerH,
      logoX: logoX,
      logoY: logoY,
      logoW: logoW,
      logoH: logoH,
      logoOpacity: Math.max(0, Math.min(100, settings.logoOpacity)) / 100
    };
  }

  /* Draw the branded photo on a 2D canvas context. `edited` is the result of
     renderEdited. `scale` is 1 for export and smaller for the on-screen preview. */
  function draw(ctx, edited, frameW, frameH, assets, settings, scale, layout) {
    layout = layout || computeLayout(frameW, frameH, settings, assets);
    var s = scale || 1;
    var w = layout.outW * s;
    var h = layout.outH * s;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, Math.ceil(w), Math.ceil(h));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // White background for "below" mode and for JPEG exports (JPEG has no transparency).
    if (layout.mode === 'below' || settings.format === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }

    // 1. The edited photo (crop, rotation and light are already applied).
    ctx.drawImage(edited, 0, 0, frameW * s, frameH * s);

    // 2. Contact banner at the bottom, fitted to the photo width.
    if (layout.bannerW > 0 && assets && assets.banner) {
      ctx.drawImage(assets.banner.image, layout.bannerX * s, layout.bannerY * s, layout.bannerW * s, layout.bannerH * s);
    }

    // 3. Top image near the top edge.
    if (layout.logoW > 0 && assets && assets.logo && layout.logoOpacity > 0.001) {
      ctx.globalAlpha = layout.logoOpacity;
      ctx.drawImage(assets.logo.image, layout.logoX * s, layout.logoY * s, layout.logoW * s, layout.logoH * s);
    }
    ctx.restore();
  }

  /* Look at a photo and suggest light and colour values for Auto enhance. */
  function autoAdjust(photo, photoW, photoH) {
    var out = cloneAdjust(null);
    var maxDim = 256;
    var ratio = Math.min(1, maxDim / Math.max(photoW, photoH));
    var w = Math.max(1, Math.round(photoW * ratio));
    var h = Math.max(1, Math.round(photoH * ratio));
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return out;
    ctx.drawImage(photo, 0, 0, w, h);
    var data;
    try { data = ctx.getImageData(0, 0, w, h).data; } catch (err) { return out; }

    var hist = new Uint32Array(256);
    var total = 0;
    var sumL = 0;
    var sumSat = 0;
    var step = Math.max(1, Math.floor((w * h) / 24000));
    for (var p = 0; p < w * h; p += step) {
      var i = p * 4;
      var r = data[i], g = data[i + 1], b = data[i + 2];
      var mx = Math.max(r, g, b);
      var mn = Math.min(r, g, b);
      var L = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      hist[L]++;
      sumL += L;
      sumSat += (mx > 0) ? (mx - mn) / mx : 0;
      total++;
    }
    if (!total) return out;

    function percentile(frac) {
      var target = total * frac;
      var acc = 0;
      for (var v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) return v;
      }
      return 255;
    }

    var lo = percentile(0.02);
    var hi = percentile(0.98);
    var meanL = sumL / total / 255;
    var satMean = sumSat / total;
    canvas.width = 0;
    canvas.height = 0;

    if (hi - lo < 6) return out; // flat image: nothing useful to do

    var span = (hi - lo) / 255;
    out.contrast = Math.round(clamp(-20, 60, ((0.72 - span) / 0.72) * 60));
    out.brightness = Math.round(clamp(-35, 35, (0.5 - ((lo + hi) / 510)) * 70));
    out.exposure = Math.round(clamp(-30, 30, (0.48 - meanL) * 50));
    out.shadows = meanL < 0.45 ? Math.round(clamp(0, 45, (0.45 - meanL) * 100)) : 0;
    out.highlights = hi > 240 ? -Math.round(clamp(0, 35, (hi - 240) * 1.2)) : 0;
    out.saturation = satMean < 0.35 ? 10 : 0;
    return out;
  }

  global.CarnationsBranding = {
    DEFAULTS: DEFAULTS,
    ASPECTS: ASPECTS,
    normalizeSettings: normalizeSettings,
    cloneSettings: cloneSettings,
    cloneAdjust: cloneAdjust,
    cloneCrop: cloneCrop,
    computeFrame: computeFrame,
    renderEdited: renderEdited,
    applyAdjustments: applyAdjustments,
    computeLayout: computeLayout,
    draw: draw,
    autoAdjust: autoAdjust
  };
})(window);
