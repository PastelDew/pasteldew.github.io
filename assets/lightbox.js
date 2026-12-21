// Image viewer for post images.
// Click an image to open it over the page. Zoom with the wheel, a pinch, a
// double tap or the toolbar; drag to pan; swipe or use the arrows to move
// between the post's images; swipe down, Esc or a click outside to close.
(function () {
  'use strict';

  var TAP_SLOP = 6;          // px a pointer may move and still count as a tap
  var DOUBLE_TAP_MS = 280;
  var SWIPE_NAV = 60;        // px sideways to go to the next image
  var SWIPE_CLOSE = 110;     // px down to close
  var STEP = 1.5;            // zoom factor of the +/- buttons and keys

  var mq = function (q) { return !!(window.matchMedia && window.matchMedia(q).matches); };
  var reduceMotion = mq('(prefers-reduced-motion: reduce)');
  var coarse = mq('(pointer: coarse)');

  var ICON = {
    out: '<path d="M5 12h14"/>',
    in: '<path d="M12 5v14M5 12h14"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    prev: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>'
  };

  function svg(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICON[name] + '</svg>';
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  var images = [];
  var lb, stage, backdrop, view, countEl, zoomEl, origEl, capEl, hintEl, prevBtn, nextBtn, closeBtn;
  var isOpen = false, index = 0, lastFocus = null;
  var natW = 1, natH = 1, fitW = 1, fitH = 1, fitRatio = 1, maxS = 4;
  var baseCx = 0, baseCy = 0;
  var s = 1, x = 0, y = 0;
  var pointers = {}, gesture = null, lastTap = null, tapTimer = null, closeTimer = null;

  // Captions: the alt text, unless it is only a file name; otherwise the
  // one-item list the posts put under an image ("- caption").
  function captionFor(img) {
    var alt = (img.getAttribute('alt') || '').trim();
    if (alt && !/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(alt)) return alt;
    var p = img.parentElement;
    if (p && p.tagName === 'P' && p.textContent.trim() === '') {
      var next = p.nextElementSibling;
      if (next && next.tagName === 'UL' && next.children.length === 1) {
        return next.textContent.trim();
      }
    }
    return '';
  }

  function build() {
    if (lb) return;
    lb = document.createElement('div');
    lb.className = 'lb';
    lb.hidden = true;
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', 'Image viewer');
    lb.tabIndex = -1;   // clicks on the image keep focus inside the dialog
    lb.innerHTML =
      '<div class="lb__backdrop"></div>' +
      '<div class="lb__stage"><img class="lb__img" alt="" draggable="false"></div>' +
      '<div class="lb__top">' +
        '<span class="lb__count" aria-live="polite"></span>' +
        '<div class="lb__tools">' +
          '<button type="button" class="lb__btn" data-act="out" aria-label="Zoom out" title="Zoom out (-)">' + svg('out') + '</button>' +
          '<button type="button" class="lb__btn lb__zoom" data-act="reset" aria-label="Reset zoom" title="Fit to screen (0)">100%</button>' +
          '<button type="button" class="lb__btn" data-act="in" aria-label="Zoom in" title="Zoom in (+)">' + svg('in') + '</button>' +
          '<span class="lb__sep" aria-hidden="true"></span>' +
          '<a class="lb__btn" target="_blank" rel="noopener" aria-label="Open original in a new tab" title="Open original">' + svg('open') + '</a>' +
          '<button type="button" class="lb__btn" data-act="close" aria-label="Close" title="Close (Esc)">' + svg('close') + '</button>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="lb__nav lb__nav--prev" data-act="prev" aria-label="Previous image">' + svg('prev') + '</button>' +
      '<button type="button" class="lb__nav lb__nav--next" data-act="next" aria-label="Next image">' + svg('next') + '</button>' +
      '<div class="lb__caption"><span></span></div>' +
      '<div class="lb__hint" aria-hidden="true"><span></span></div>';
    document.body.appendChild(lb);

    stage = lb.querySelector('.lb__stage');
    backdrop = lb.querySelector('.lb__backdrop');
    view = lb.querySelector('.lb__img');
    countEl = lb.querySelector('.lb__count');
    zoomEl = lb.querySelector('.lb__zoom');
    origEl = lb.querySelector('a.lb__btn');
    capEl = lb.querySelector('.lb__caption span');
    hintEl = lb.querySelector('.lb__hint');
    prevBtn = lb.querySelector('.lb__nav--prev');
    nextBtn = lb.querySelector('.lb__nav--next');
    closeBtn = lb.querySelector('[data-act="close"]');

    hintEl.querySelector('span').textContent = coarse
      ? 'Pinch or double-tap to zoom · Swipe down to close'
      : 'Scroll to zoom · Drag to pan · \u2190 \u2192 to browse · Esc to close';

    lb.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (!isOpen || !btn || btn.disabled) return;
      var act = btn.getAttribute('data-act');
      if (act === 'close') close();
      else if (act === 'prev') go(-1);
      else if (act === 'next') go(1);
      else if (act === 'in') zoomTo(s * STEP, null, null, true);
      else if (act === 'out') zoomTo(s / STEP, null, null, true);
      else if (act === 'reset') zoomTo(1, null, null, true);
    });

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('wheel', onWheel, { passive: false });
    // Keyboard users must be able to see where focus is.
    lb.addEventListener('focusin', function () { lb.classList.remove('is-chrome-hidden'); });
    view.addEventListener('load', function () {
      if (!isOpen || !view.naturalWidth) return;
      if (view.naturalWidth !== natW || view.naturalHeight !== natH) {
        natW = view.naturalWidth;
        natH = view.naturalHeight;
        measure();
        clampPan(false);
        apply(false);
      }
    });
  }

  // Size the image to fit the stage's padded box, never above its real size.
  function measure() {
    var cs = window.getComputedStyle(stage);
    var availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    var availH = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    fitRatio = Math.min(availW / natW, availH / natH, 1);
    fitW = Math.max(1, Math.round(natW * fitRatio));
    fitH = Math.max(1, Math.round(natH * fitRatio));
    view.style.width = fitW + 'px';
    view.style.height = fitH + 'px';
    baseCx = view.offsetLeft + fitW / 2;
    baseCy = view.offsetTop + fitH / 2;
    // Zoom up to at least 3x the fitted size, or 2x the real pixels.
    maxS = Math.max(3, 2 / fitRatio);
  }

  // Keep a zoomed image covering the screen; keep a small one centred.
  // With soft, let it overshoot a little (rubber band) while dragging.
  function clampPan(soft) {
    var vw = stage.clientWidth, vh = stage.clientHeight;
    x = clampAxis(x, fitW * s, vw, baseCx, soft);
    y = clampAxis(y, fitH * s, vh, baseCy, soft);
  }

  function clampAxis(v, size, viewport, base, soft) {
    var a = size / 2 - base, b = viewport - base - size / 2;
    // Smaller than the screen: keep it all visible, at its resting place if
    // that fits (the stage padding is uneven, so the rest point is off-centre).
    if (size <= viewport) return clamp(0, a, b);
    var lo = b, hi = a;
    if (v > hi) return soft ? hi + (v - hi) * 0.35 : hi;
    if (v < lo) return soft ? lo + (v - lo) * 0.35 : lo;
    return v;
  }

  function apply(animate) {
    view.classList.toggle('is-animating', !!animate && !reduceMotion);
    view.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + s + ')';
    zoomEl.textContent = Math.round(s * fitRatio * 100) + '%';
    lb.classList.toggle('is-zoomed', s > 1.01);
  }

  // Zoom to ns, keeping the stage point (px, py) still.
  function zoomTo(ns, px, py, animate) {
    ns = clamp(ns, 1, maxS);
    if (px == null) { px = baseCx; py = baseCy; }
    var k = ns / s;
    x = px - baseCx - (px - (baseCx + x)) * k;
    y = py - baseCy - (py - (baseCy + y)) * k;
    s = ns;
    clampPan(false);
    apply(animate);
  }

  function toggleZoom(px, py) {
    if (s > 1.01) zoomTo(1, null, null, true);
    else zoomTo(Math.max(2, 1 / fitRatio), px, py, true);
  }

  function stagePoint(e) {
    var r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function onImage(e) {
    var r = view.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  function pointerList() {
    return Object.keys(pointers).map(function (k) { return pointers[k]; });
  }

  function onWheel(e) {
    e.preventDefault();
    if (!isOpen) return;
    var d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    var p = stagePoint(e);
    // ctrlKey is set for trackpad pinches, which send small deltas.
    zoomTo(s * Math.exp(-d * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y, false);
  }

  function onDown(e) {
    if (!isOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    var p = stagePoint(e);
    pointers[e.pointerId] = p;
    view.classList.remove('is-animating');
    var list = pointerList();
    if (list.length === 1) {
      gesture = { type: 'drag', sx: p.x, sy: p.y, ox: x, oy: y, moved: false, axis: null,
                  onImage: onImage(e), pointerType: e.pointerType };
    } else if (list.length === 2) {
      clearTimeout(tapTimer);
      lastTap = null;
      var a = list[0], b = list[1];
      gesture = { type: 'pinch', d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
                  mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, s0: s, ox: x, oy: y };
      resetBackdrop();
    }
  }

  function onMove(e) {
    if (!pointers[e.pointerId] || !gesture) return;
    var p = stagePoint(e);
    pointers[e.pointerId] = p;

    if (gesture.type === 'pinch') {
      var list = pointerList();
      if (list.length < 2) return;
      var a = list[0], b = list[1];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      var ns = clamp(gesture.s0 * d / gesture.d0, 0.8, maxS * 1.15);
      // Keep the image point first under the fingers under them now.
      x = mx - baseCx - (gesture.mx - (baseCx + gesture.ox)) * ns / gesture.s0;
      y = my - baseCy - (gesture.my - (baseCy + gesture.oy)) * ns / gesture.s0;
      s = ns;
      apply(false);
      return;
    }

    var dx = p.x - gesture.sx, dy = p.y - gesture.sy;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < TAP_SLOP) return;
      gesture.moved = true;
      clearTimeout(tapTimer);
      lastTap = null;
    }

    if (s > 1.01) {
      lb.classList.add('is-grabbing');
      x = gesture.ox + dx;
      y = gesture.oy + dy;
      clampPan(true);
      apply(false);
      return;
    }

    // At fit size a drag is a swipe: sideways browses, down closes.
    if (!gesture.axis) gesture.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (gesture.axis === 'x') {
      x = images.length > 1 ? dx : dx * 0.25;
      y = 0;
    } else {
      x = 0;
      y = dy > 0 ? dy : dy * 0.25;
      backdrop.style.opacity = String(1 - clamp(Math.abs(dy) / 400, 0, 0.6));
    }
    apply(false);
  }

  function onUp(e) {
    if (!pointers[e.pointerId]) return;
    delete pointers[e.pointerId];
    if (!gesture) return;
    var left = pointerList();

    if (gesture.type === 'pinch') {
      if (left.length === 1) {
        // One finger stays down: carry on as a pan from here.
        gesture = { type: 'drag', sx: left[0].x, sy: left[0].y, ox: x, oy: y, moved: true, axis: null,
                    onImage: false, pointerType: e.pointerType };
        if (s <= 1.01) settle();
      } else if (!left.length) {
        gesture = null;
        settle();
      }
      return;
    }

    var g = gesture;
    gesture = null;
    lb.classList.remove('is-grabbing');
    if (e.type === 'pointercancel') { settle(); return; }
    if (!g.moved) { tap(e, g); return; }

    if (s <= 1.01) {
      var p = stagePoint(e);
      var dx = p.x - g.sx, dy = p.y - g.sy;
      if (g.axis === 'x' && Math.abs(dx) > SWIPE_NAV && canGo(dx < 0 ? 1 : -1)) { go(dx < 0 ? 1 : -1); return; }
      if (g.axis === 'y' && dy > SWIPE_CLOSE) { close(); return; }
    }
    settle();
  }

  function tap(e, g) {
    var p = stagePoint(e);
    if (g.pointerType === 'mouse') {
      // Click on the image zooms in or back out; click beside it closes.
      if (g.onImage) toggleZoom(p.x, p.y);
      else close();
      return;
    }
    // Touch: wait to see whether a second tap follows.
    var now = Date.now();
    if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
      clearTimeout(tapTimer);
      lastTap = null;
      toggleZoom(p.x, p.y);
      return;
    }
    clearTimeout(tapTimer);
    lastTap = { t: now, x: p.x, y: p.y };
    tapTimer = setTimeout(function () {
      lastTap = null;
      // Tap on the image, or anywhere while the controls are hidden, toggles
      // them; tap beside the image with the controls shown closes.
      if (g.onImage || lb.classList.contains('is-chrome-hidden')) lb.classList.toggle('is-chrome-hidden');
      else close();
    }, DOUBLE_TAP_MS);
  }

  function settle() {
    s = clamp(s, 1, maxS);
    clampPan(false);
    resetBackdrop();
    apply(true);
  }

  function resetBackdrop() {
    backdrop.style.opacity = '';
  }

  function panBy(dx, dy) {
    x += dx;
    y += dy;
    clampPan(false);
    apply(true);
  }

  function canGo(dir) {
    var i = index + dir;
    return i >= 0 && i < images.length;
  }

  function go(dir) {
    if (!canGo(dir)) { settle(); return; }
    show(index + dir, dir);
  }

  function show(i, dir) {
    clearTimeout(tapTimer);
    lastTap = null;
    if (images[index]) images[index].classList.remove('is-lb-source');
    index = i;
    var src = images[i];
    src.classList.add('is-lb-source');

    natW = src.naturalWidth || 1600;
    natH = src.naturalHeight || 1000;
    var cap = captionFor(src);
    capEl.textContent = cap;
    lb.classList.toggle('has-caption', !!cap);
    countEl.textContent = images.length > 1 ? (i + 1) + ' / ' + images.length : '';
    lb.classList.toggle('is-single', images.length < 2);
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === images.length - 1;
    // A button that just became disabled drops focus to <body>; keep it inside.
    var active = document.activeElement;
    if (isOpen && (!lb.contains(active) || active.disabled)) closeBtn.focus({ preventScroll: true });
    origEl.href = src.currentSrc || src.src;
    view.alt = src.getAttribute('alt') || '';
    view.src = src.currentSrc || src.src;

    s = 1; x = 0; y = 0;
    lb.classList.remove('is-chrome-hidden');
    resetBackdrop();
    measure();

    if (dir && !reduceMotion) {
      // Slide the new image in from the side it came from.
      x = dir * 80;
      view.style.opacity = '0';
      apply(false);
      void view.offsetWidth;
      x = 0;
      view.style.opacity = '';
      apply(true);
    } else {
      apply(false);
    }

    [i - 1, i + 1].forEach(function (n) {
      if (images[n]) { var pre = new Image(); pre.src = images[n].currentSrc || images[n].src; }
    });
  }

  function lockScroll() {
    var gap = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.classList.add('lb-lock');
    if (gap > 0) document.body.style.paddingRight = gap + 'px';
  }

  function unlockScroll() {
    document.documentElement.classList.remove('lb-lock');
    document.body.style.paddingRight = '';
  }

  function open(i) {
    build();
    clearTimeout(closeTimer);
    lastFocus = document.activeElement;
    isOpen = true;
    lockScroll();
    lb.hidden = false;
    show(i, 0);

    if (!reduceMotion) {
      // Grow from where the image sits on the page.
      var from = images[i].getBoundingClientRect();
      var to = view.getBoundingClientRect();
      if (from.width && to.width) {
        s = from.width / to.width;
        x = from.left + from.width / 2 - (to.left + to.width / 2);
        y = from.top + from.height / 2 - (to.top + to.height / 2);
        apply(false);
        void view.offsetWidth;
        s = 1; x = 0; y = 0;
        apply(true);
      }
    }
    void lb.offsetWidth;
    lb.classList.add('is-open');
    closeBtn.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    showHint();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    clearTimeout(tapTimer);
    lastTap = null;
    gesture = null;
    pointers = {};
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);

    var src = images[index];
    // If the reader browsed to another image, bring it into view behind us.
    var r = src.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) {
      src.scrollIntoView({ block: 'center' });
      r = src.getBoundingClientRect();
    }

    lb.classList.remove('is-open');
    lb.classList.remove('is-grabbing');
    resetBackdrop();

    if (!reduceMotion && r.width) {
      // Shrink back into the image's place on the page.
      var sr = stage.getBoundingClientRect();
      s = r.width / fitW;
      x = r.left + r.width / 2 - (sr.left + baseCx);
      y = r.top + r.height / 2 - (sr.top + baseCy);
      apply(true);
      closeTimer = setTimeout(finish, 280);
    } else {
      finish();
    }

    function finish() {
      lb.hidden = true;
      view.classList.remove('is-animating');
      images.forEach(function (img) { img.classList.remove('is-lb-source'); });
      unlockScroll();
      var target = images.indexOf(lastFocus) >= 0 ? src : lastFocus;
      if (target && target.focus) target.focus({ preventScroll: true });
    }
  }

  function onResize() {
    measure();
    s = clamp(s, 1, maxS);
    clampPan(false);
    apply(false);
  }

  function onKey(e) {
    var zoomed = s > 1.01;
    switch (e.key) {
      case 'Escape': close(); break;
      case 'ArrowLeft': if (zoomed) panBy(100, 0); else go(-1); break;
      case 'ArrowRight': if (zoomed) panBy(-100, 0); else go(1); break;
      case 'ArrowUp': if (zoomed) panBy(0, 100); else return; break;
      case 'ArrowDown': if (zoomed) panBy(0, -100); else return; break;
      case '+': case '=': zoomTo(s * STEP, null, null, true); break;
      case '-': case '_': zoomTo(s / STEP, null, null, true); break;
      case '0': zoomTo(1, null, null, true); break;
      case 'Tab': trapFocus(e); return;
      default: return;
    }
    e.preventDefault();
  }

  // Keep Tab inside the viewer while it is open.
  function trapFocus(e) {
    var items = Array.prototype.filter.call(
      lb.querySelectorAll('button, a[href]'),
      function (el) { return !el.disabled && el.offsetParent !== null; }
    );
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (items.indexOf(document.activeElement) < 0) { e.preventDefault(); first.focus(); }
  }

  // Show the gesture hint once per visit.
  function showHint() {
    try {
      if (window.sessionStorage.getItem('lb-hint')) return;
      window.sessionStorage.setItem('lb-hint', '1');
    } catch (err) { /* storage may be blocked */ }
    hintEl.classList.add('is-visible');
    setTimeout(function () { hintEl.classList.remove('is-visible'); }, 3200);
  }

  function init() {
    images = Array.prototype.filter.call(
      document.querySelectorAll('.post-content img'),
      function (img) { return !img.closest('a'); }
    );
    images.forEach(function (img, i) {
      var cap = captionFor(img);
      img.classList.add('is-zoomable');
      img.setAttribute('tabindex', '0');
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', 'View larger' + (cap ? ': ' + cap : ''));
      img.addEventListener('click', function () { open(i); });
      img.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i); }
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
