/* =====================================================================
   NULLWARD — script.js
   Vanilla JS, classic script (loaded with defer). No copy lives here:
   every string is read from index.html. Nothing is sent, stored or executed.

   Contents
     CONFIG / MOTION ...... every speed, count, range, cap and threshold
     Shared state ......... fx flags, rAF loop, timers, observers
     Initializers ......... initContent, initNavigation, initMotion,
                            initSmoothScroll, initScrollFX, initTypeOnScroll, initTranscript
   ===================================================================== */
(function () {
  'use strict';

  /* ===================================================================
     CONFIG / MOTION
     Ranges are [min, max]. Times are milliseconds unless noted.
     =================================================================== */
  const CONFIG = {
    boot: {
      storageKey: 'nullward.boot',   // sessionStorage flag: intro already seen in this tab
      steps: [0, 310, 640],          // reveal time of each log line
      splitAt: 980,                  // skull splits, progress bar finishes
      hardDeadline: 1600,            // curtain is gone by now, whatever happens
    },
    scroll: {
      lerp: .095,                     // fraction of remaining distance per reference frame
      referenceFps: 60,               // damping stays consistent on faster displays
      linePx: 18,                     // wheel line units to CSS pixels
      settlePx: .5,                   // snap the last fraction of a pixel
      drift: { hero: 28, number: 22, skull: 12 }, // maximum vertical offsets in px
    },
    type: {
      cps: 82, titleCps: 44,          // characters per second
      stagger: 55, maxDelay: 220,     // delay between neighboring blocks entering together
      maxDuration: 1200,              // cap each block's typing time
      inset: 10,                      // show the first line just inside the viewport (px)
      blocks: 'h2.title, .statement__copy p, .tool__lede, .tool__facts .fields__row, ' +
              '.tool__row, .files__intro, .feed__lede, .release__lede, .release__note, .whisper__line',
    },
    rain: {
      columnWidth: 24, glyphSize: 14, lineHeight: 18,
      speed: [26, 54],               // px per second
      trail: [5, 14],                // glyphs per column
      maxAlpha: 0.09,                // behind all copy now: keep low for legibility
      fps: 20, dprCap: 1.5, mutate: 0.05,
      glyphs: '0123456789ABCDEF',
    },
    hero: {
      fps: 30, dprCap: 1.5,           // canvas cadence and backing resolution
      printFps: 12,                   // hold each skull pose for two frames at 24 fps
      burstEvery: [3400, 6200],       // quiet interval between bursts, duration in --t-skull-burst
      jitter: 1.4, burstJitter: 7,     // whole print movement in SVG units
      tear: 5, burstTear: 42,          // extra band displacement in SVG units
      separation: 16,                 // extra color plate offset during a burst
      glyphSize: 11, lineHeight: 16, columnWidth: 86, // code layout in CSS px
      scroll: [26, 68],               // slowest and fastest column speeds in px/s
      codeAlpha: .34, refresh: 160,   // peak code opacity and hex counter interval
      sweepWidth: 52,                 // illuminated rows in px, period in --t-signal-pass
      packetSpeed: 132, spacing: 176, tail: 21, // px/s and dash lengths in px
      bend: .09,                      // horizontal circuit run as a fraction of stage width
      transfer: 6300, segments: 16,   // progress cycle and meter divisions
      wavePeriod: 1450, samples: 36,  // signal cycle and number of amplitude bars
      // Keep telemetry above the camera and below the tag (x, y, starting progress).
      readouts: [[.1,.07,.31], [.715,.825,.74]],
      // Circuit endpoints in fractions of the stage, mirrored on the other side.
      ports: [[.06,.18], [.14,.31], [.04,.48], [.105,.64], [.08,.82]],
    },
    logo: { every: [5800, 9800] },    // quiet interval between print bursts
    engraving: {
      dprCap: 1.5, pitch: 2.15,        // CSS px between incisions
      thickness: [.025, .87],          // fraction of pitch at black and white
      noise: .092, contrast: 1.14,     // grain amplitude and luminance slope
      cutRows: [[.23, .32], [.68, .8]], // displaced bands, fractions of image height
      cutShift: [2, 5],                // horizontal offset in CSS px
      glitchEvery: [14000, 24000], glitchHold: [90, 140],
      tiltMax: 6, parallax: 8, zoom: 1.055,
    },

    titleGlitch: {                    // RGB-split glitch on every [data-split] heading
      idle: [7000, 13000],            // ms between bursts per heading, not hovered
      hover: [1500, 3500],            // ms between bursts while the pointer is on it
      frames: [4, 12],                // stepped frames per burst (random each time)
      frameMs: [30, 95],              // each frame holds a random time: uneven = violent
      shift: 22,                      // max px offset of the cyan / red copies
      slice: 16,                      // max px sideways jump of the whole heading
      skew: 9,                        // max deg skew on a jolt frame
      jolt: .55,                      // chance a frame also jolts / skews the heading
      invert: .18,                    // chance a frame flashes the glyphs red or cyan
      double: .35,                    // chance a burst immediately re-triggers once
      move: {                         // pointer moving over a heading feeds "energy" (0..1)
        gain: .006,                   // energy added per px of pointer travel
        min: .12,                     // above this, bursts chain back-to-back (continuous)
        decay: .8,                    // energy kept per burst frame once the pointer stops
        boost: 1.2,                   // at full energy, offsets / skew grow by this much (+120%)
      },
    },
    decode: { tick: 45, total: 420, alphabet: 'ABCDEF0123456789' },
    terminal: { cps: 36, pause: 180, blink: 600 },
    counters: { duration: 950 },
    observe: {
      decode: 0.2,
      counters: 0.4,
      feed: 0.35,
      sheet: { threshold: 0.01, rootMargin: '0px 0px -12% 0px' },
    },
    resizeDebounce: 150,
  };

  /* ===================================================================
     SHARED STATE
     =================================================================== */
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const rand = (a, b) => a + Math.random() * (b - a);
  const randIn = (r) => rand(r[0], r[1]);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // shared CSS timings, read once
  const cssMs = (name, fallback) => {
    const v = css.getPropertyValue(name).trim();
    const n = parseFloat(v);
    if (isNaN(n)) return fallback;
    return v.endsWith('ms') ? n : n * 1000;
  };
  const TIMING = {
    wipe: cssMs('--t-wipe', 220),
    split: cssMs('--t-split', 120),

    print: cssMs('--t-print', 500),
    skullBurst: cssMs('--t-skull-burst', 330),
    signalPass: cssMs('--t-signal-pass', 4600),
  };

  // motion flags. static = reduced motion or PAUSE FX. live = effects may run right now.
  const fx = {
    reduced: false, paused: false, hidden: false,
    get static() { return this.reduced || this.paused; },
    get live() { return !this.static && !this.hidden; },
  };

  // what is on screen right now
  const vis = { hero: false, feed: false, stills: new Set(), splits: new Set() };

  // cancellable timers: decorative ones live in `decor`, cleared on pause or hidden tab
  const decor = new Set();
  const after = (ms, fn, bag = decor) => {
    const id = setTimeout(() => { bag.delete(id); fn(); }, ms);
    bag.add(id);
    return id;
  };
  const clearBag = (bag) => { bag.forEach(clearTimeout); bag.clear(); };
  const debounce = (fn, ms) => { let id; return () => { clearTimeout(id); id = setTimeout(fn, ms); }; };

  // IntersectionObserver with a safe fallback: no observer means "always visible"
  function watch(el, opts, cb) {
    if (!('IntersectionObserver' in window)) {
      cb({ isIntersecting: true, target: el }, { unobserve() {} });
      return null;
    }
    const o = typeof opts === 'number' ? { threshold: opts } : opts;
    const io = new IntersectionObserver((entries) => entries.forEach((en) => cb(en, io)), o);
    io.observe(el);
    return io;
  }


  // The one rAF loop. Tickers are named, frame-capped, and the loop stops when none is on.
  const Loop = {
    tickers: new Map(), raf: 0, last: 0,
    add(name, fps, fn) { this.tickers.set(name, { fn, step: fps ? 1000 / fps : 0, acc: 0, on: false }); },
    set(name, on) {
      const t = this.tickers.get(name);
      if (!t || t.on === on) return;
      t.on = on; t.acc = 0;
      if (on) this.wake();
    },
    any() { for (const t of this.tickers.values()) if (t.on) return true; return false; },
    wake() {
      if (this.raf || !fx.live || !this.any()) return;
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    },
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; },
    frame(now) {
      const L = Loop;
      const dt = L.last ? Math.min(now - L.last, 100) : 0; // clamp so a stalled tab does not jump
      L.last = now;
      L.tickers.forEach((t) => {
        if (!t.on) return;
        t.acc += dt;
        if (t.acc >= t.step) { const d = t.acc; t.acc = 0; t.fn(d); }
      });
      L.raf = fx.live && L.any() ? requestAnimationFrame(L.frame) : 0;
    },
  };

  // module handles filled in by the initializers (declared up front so sync() can read them)
  const Rain = { ready: false, tick() {}, clear() {} };
  const Hero = { still() {} };
  const Decode = { list: [], finish() {} };
  const Counters = { run: [], all: [], finish() {} };
  const Cursor = { on: false, off() {} };
  const Glide = { moving: false, mode() {} };
  const ScrollFX = { dirty: false, mode() {}, invalidate() {} };
  const Typing = { active: new Map(), finish() {} };
  const term = { running: false, finish() {}, setStatic() {} };
  let restoreCut = null;
  let bootExit = null;

  // Decide which tickers should be running. Called whenever visibility or mode changes.
  function sync() {
    const live = fx.live;
    Loop.set('glide', live && Glide.moving);
    Loop.set('scrollFX', live && ScrollFX.dirty);
    Loop.set('typing', live && Typing.active.size > 0);
    Loop.set('rain', live && Rain.ready);
    Loop.set('hero', live && vis.hero);
    Loop.set('terminal', live && term.running && vis.feed);
    Loop.set('decode', live && Decode.list.length > 0);
    Loop.set('counters', live && Counters.run.length > 0);
    Loop.set('cursor', live && Cursor.on);
  }

  /* Apply the current motion mode everywhere (reduced motion, PAUSE FX, hidden tab). */
  function applyFx() {
    root.classList.toggle('fx-off', fx.static);
    root.classList.toggle('fx-hidden', fx.hidden);
    const btn = $('#fx-toggle');
    if (btn) { btn.hidden = fx.reduced; btn.dataset.state = fx.paused ? 'off' : 'on'; }
    const replay = $('#replay');
    if (replay) replay.disabled = fx.static;

    clearBag(decor);
    // timers that would have removed these were just cancelled, so clear them here
    $$('.is-split').forEach((e) => e.classList.remove('is-split', 'is-flash-r', 'is-flash-c'));
    vis.splits.forEach((e) => { e._bursting = false; e._energy = 0; }); // their frame timers were just cleared
    $$('.is-printing').forEach((e) => e.classList.remove('is-printing'));
    if (restoreCut) restoreCut();
    Glide.mode();
    ScrollFX.mode();
    if (!fx.live) { Loop.stop(); Cursor.off(); }
    if (fx.static) {
      // same resolved state as reduced motion: labels, totals, transcript, bars all final
      Typing.finish(); Decode.finish(); Counters.finish(); term.setStatic(); Rain.clear(); Hero.still();
      if (bootExit) bootExit(true);
    }
    sync();
    if (fx.live) { scheduleDecor(); Loop.wake(); }
  }

  /* ===================================================================
     INITIALIZER: CONTENT
     Clones the two templates once into their labeled destinations.
     =================================================================== */
  function initContent() {
    root.classList.add('js');
    const sheet = $('#profiles');
    sheet.append($('#tpl-profiles').content.cloneNode(true));
    $('#feed-static').append($('#tpl-transcript').content.cloneNode(true));
    $$('.profile', sheet).forEach((el, i) => el.style.setProperty('--i', i));
  }

  /* ===================================================================
     INITIALIZER: NAVIGATION
     MENU disclosure under 900px. Escape closes and restores focus.
     =================================================================== */
  function initNavigation() {
    const btn = $('#menu-btn');
    const nav = $('#menu');
    const setOpen = (open) => {
      nav.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
    };
    btn.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
    nav.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) { setOpen(false); btn.focus(); }
    });
    const wide = matchMedia('(min-width: 900px)');
    wide.addEventListener('change', (e) => { if (e.matches) setOpen(false); });
  }

  /* ===================================================================
     INITIALIZER: DOCUMENT SCROLL
     Keep a fractional position for damping and remember the browser's
     rounded result separately. Any other movement belongs to the user.
     =================================================================== */
  const scrollLimit = () => Math.max(0, root.scrollHeight - root.clientHeight);
  const boundScroll = y => Math.min(scrollLimit(), Math.max(0, y));

  function initSmoothScroll() {
    const C = CONFIG.scroll;
    const fine = matchMedia('(pointer: fine)');
    let position, target, written, anchor;

    function reset() {
      position = target = written = window.scrollY;
      anchor = null;
      Glide.moving = false;
      Loop.set('glide', false);
    }
    function reconcile() {
      if (window.scrollY !== written) reset();
    }
    function startGlide() {
      Glide.moving = true;
      Loop.set('glide', true);
    }
    function wheel(e) {
      if (!fx.live || e.defaultPrevented || !e.cancelable || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const mode = e.deltaMode;
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      for (let el = e.target; el && el !== document.body && el !== root; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight &&
            ['auto', 'scroll', 'overlay'].includes(getComputedStyle(el).overflowY)) return;
      }
      e.preventDefault();
      reconcile();
      const unit = mode === 1 ? C.linePx : mode === 2 ? root.clientHeight : 1;
      // Reversing direction or taking over a link cancels accumulated travel.
      if (anchor || (target - position) * e.deltaY < 0) target = position;
      anchor = null;
      target = boundScroll(target + e.deltaY * unit);
      startGlide();
    }

    document.addEventListener('click', e => {
      if (!fx.live || e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const link = e.target.closest('a[href^="#"]:not([download]):not([target])');
      if (!link || !link.hash) return;
      const dest = document.getElementById(link.hash.slice(1));
      if (!dest) return;
      // Leave the original navigation intact if local file history is restricted.
      try {
        if (location.hash !== link.hash) history.pushState(null, '', link.hash);
      } catch { return; }
      e.preventDefault();
      reset();
      anchor = dest;
      startGlide();
    });

    Loop.add('glide', 0, dt => {
      if (window.scrollY !== written) return reset();
      if (anchor) {
        // Re-measure during the trip in case a font or the viewport changes.
        const margin = parseFloat(getComputedStyle(anchor).scrollMarginTop) || 0;
        target = written + anchor.getBoundingClientRect().top - margin;
      }
      target = boundScroll(target);
      const ease = 1 - Math.pow(1 - C.lerp, dt * C.referenceFps / 1000);
      position += (target - position) * ease;
      const done = Math.abs(target - position) <= C.settlePx;
      window.scrollTo({ top: done ? target : position, behavior: 'instant' });
      written = window.scrollY;
      ScrollFX.invalidate();
      if (done) {
        const dest = anchor;
        reset();
        if (dest) dest.focus({ preventScroll: true });
      }
    });

    window.addEventListener('scroll', reconcile, { passive: true });
    window.addEventListener('resize', () => { if (!anchor) reset(); });
    window.addEventListener('popstate', reset);
    window.addEventListener('hashchange', reset);
    window.addEventListener('pointerdown', reset, { passive: true, capture: true });
    window.addEventListener('touchstart', reset, { passive: true, capture: true });
    window.addEventListener('keydown', e => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Tab', 'Escape'].includes(e.key)) reset();
    });
    Glide.mode = () => {
      reset();
      window.removeEventListener('wheel', wheel);
      if (fx.live && fine.matches) window.addEventListener('wheel', wheel, { passive: false });
    };
    fine.addEventListener('change', Glide.mode);
  }

  /* ===================================================================
     INITIALIZER: READING PROGRESS AND PARALLAX
     Measure stationary parents so a layer never feeds back into its own offset.
     =================================================================== */
  function initScrollFX() {
    const bar = $('.scroll-progress');
    const D = CONFIG.scroll.drift;
    const layers = [
      { el: $('.hero__collage'), stage: $('#intercept'), range: D.hero },
      { el: $('.statement__num'), stage: $('.statement__art'), range: D.number },
      { el: $('.feed__skull'), stage: $('.feed__side'), range: D.skull },
    ];
    ScrollFX.invalidate = () => {
      if (!fx.live || ScrollFX.dirty) return;
      ScrollFX.dirty = true;
      Loop.set('scrollFX', true);
    };
    ScrollFX.mode = () => {
      if (fx.live) ScrollFX.invalidate();
      else if (fx.static) {
        ScrollFX.dirty = false;
        layers.forEach(({ el }) => el.style.removeProperty('transform'));
      }
    };
    Loop.add('scrollFX', 0, () => {
      ScrollFX.dirty = false;
      Loop.set('scrollFX', false);
      const y = window.scrollY, h = root.clientHeight;
      const progress = clamp01(y / (scrollLimit() || 1));
      const offsets = layers.map(({ stage, range }) => {
        const rect = stage.getBoundingClientRect();
        const phase = stage.id === 'intercept' ? clamp01(y / rect.height)
          : 2 * clamp01((h - rect.top) / (h + rect.height)) - 1;
        return phase * range;
      });
      bar.style.transform = 'scaleX(' + progress + ')';
      layers.forEach(({ el }, i) => { el.style.transform = 'translateY(' + offsets[i] + 'px)'; });
    });
    window.addEventListener('scroll', ScrollFX.invalidate, { passive: true });
    window.addEventListener('resize', ScrollFX.invalidate);
    if ('ResizeObserver' in window) new ResizeObserver(ScrollFX.invalidate).observe(document.body);
  }

  /* ===================================================================
     INITIALIZER: TYPE ON SCROLL
     Temporary inline spans mask individual characters. The text stays in
     flow, including wrapping and inline markup, with no second spoken copy.
     =================================================================== */
  function initTypeOnScroll() {
    if (!('IntersectionObserver' in window)) return;
    const C = CONFIG.type;
    const active = Typing.active;
    const header = $('#site-header');

    function prepare(el, delay) {
      const chars = [], runs = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      // Collect first, before changing the tree. Ignore the two RGB plates.
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.data.trim() || node.parentElement.closest('[aria-hidden="true"]')) continue;
        runs.push({ node, wrap: document.createElement('span') });
      }
      for (const { node, wrap } of runs) {
        // One wrapper per text run retains a single item in flex and grid rows.
        for (const letter of node.data) {
          const span = document.createElement('span');
          span.className = 'type-char';
          span.textContent = letter;
          chars.push(span);
          wrap.append(span);
        }
        node.replaceWith(wrap);
      }
      const cps = el.matches('h2.title') ? C.titleCps : C.cps;
      const duration = Math.min(C.maxDuration, chars.length * 1000 / cps);
      active.set(el, { el, runs, chars, duration, time: -delay, shown: 0 });
    }

    function finish({ el, runs }) {
      for (const { wrap, node } of runs) wrap.replaceWith(node);
      el.classList.remove('type-pending', 'is-writing');
      active.delete(el);
    }
    Typing.finish = () => active.forEach(finish);

    Loop.add('typing', 0, dt => {
      const top = header.offsetHeight, bottom = root.clientHeight;
      // Read geometry in one pass. A fast trip through a section resolves it immediately.
      const outside = [];
      active.forEach(item => {
        const rect = item.el.getBoundingClientRect();
        if (rect.bottom <= top || rect.top > bottom) outside.push(item);
      });
      outside.forEach(finish);
      active.forEach(item => {
        item.time += dt;
        if (item.time < 0) return;
        if (item.time >= item.duration) return finish(item);
        const { el, chars } = item;
        if (el.classList.contains('type-pending')) {
          el.classList.remove('type-pending');
          el.classList.add('is-writing');
        }
        const count = Math.floor(item.time / item.duration * chars.length);
        if (count === item.shown && chars[count].classList.contains('is-next')) return;
        while (item.shown < count) chars[item.shown++].className = '';
        chars[count].classList.add('is-next');
      });
      if (!active.size) sync();
    });

    // Extend the top edge to catch blocks skipped entirely by a scrollbar jump.
    const observer = new IntersectionObserver(entries => {
      let delay = 0;
      const top = header.offsetHeight;
      for (const entry of entries) {
        const el = entry.target;
        if (!entry.isIntersecting || !el.classList.contains('type-pending') || active.has(el)) continue;
        observer.unobserve(el);
        if (!fx.live || entry.boundingClientRect.bottom <= top || el.matches(':focus-within')) {
          el.classList.remove('type-pending');
          continue;
        }
        prepare(el, delay);
        delay = Math.min(C.maxDelay, delay + C.stagger);
      }
      sync();
    }, { rootMargin: root.scrollHeight + 'px 0px ' + -C.inset + 'px 0px' });
    $$(C.blocks).forEach(el => {
      el.classList.add('type-pending');
      observer.observe(el);
      // A keyboard user reaching an inline link should see its context immediately.
      el.addEventListener('focusin', () => {
        observer.unobserve(el);
        if (active.has(el)) finish(active.get(el));
        else el.classList.remove('type-pending');
        sync();
      }, { once: true });
    });
  }

  /* ===================================================================
     INITIALIZER: MOTION
     Mode flags, boot curtain, hex rain, engraved portraits, RGB split, crosshair,
     decode, counters, bursts. Each effect has its own small function.
     =================================================================== */
  function initMotion() {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    fx.reduced = mq.matches;
    fx.hidden = document.hidden;

    mq.addEventListener('change', (e) => { fx.reduced = e.matches; applyFx(); });
    document.addEventListener('visibilitychange', () => { fx.hidden = document.hidden; applyFx(); });
    const toggle = $('#fx-toggle');
    if (toggle) toggle.addEventListener('click', () => { fx.paused = !fx.paused; applyFx(); });

    motionBoot();
    motionRain();
    motionHero();
    motionLogo();
    motionStills();
    motionSplits();
    motionCursor();
    motionDecode();
    motionCounters();
    motionSheet();
    motionLive();
  }

  /* ---- Boot curtain: hidden until every exit is installed ---- */
  function motionBoot() {
    const el = $('#boot');
    if (!el) return;
    const B = CONFIG.boot;
    let seen = false;
    try { seen = sessionStorage.getItem(B.storageKey) === '1'; } catch (e) { /* storage blocked */ }
    if (seen || location.hash || fx.reduced) return; // repeat visit, deep link, reduced motion

    const bag = new Set();
    const skull = $('#boot-skull');
    const lines = $$('.boot__line', el);
    const exits = ['keydown', 'pointerdown', 'click', 'wheel', 'touchstart'];
    let done = false;
    let clone = null;

    const hide = () => {
      el.classList.remove('is-on', 'is-leaving', 'is-running');
      if (el.contains(document.activeElement)) document.activeElement.blur(); // release focus
      if (clone) clone.remove();
    };
    const quick = () => exit(true);
    function exit(instant) {
      if (done) return;
      done = true; bootExit = null;
      clearBag(bag);
      exits.forEach((t) => window.removeEventListener(t, quick, true));
      window.removeEventListener('scroll', quick);
      try { sessionStorage.setItem(B.storageKey, '1'); } catch (e) { /* ignore */ }
      if (instant) hide();
      else { el.classList.add('is-leaving'); setTimeout(hide, TIMING.wipe); }
    }
    function split() {
      clone = skull.cloneNode(true);
      clone.removeAttribute('id');
      clone.classList.add('skull-half--clone', 'skull-half--b');
      skull.classList.add('skull-half--a');
      skull.parentNode.append(clone);
    }

    // 1. install exits and the hard deadline
    exits.forEach((t) => window.addEventListener(t, quick, { capture: true, passive: true }));
    window.addEventListener('scroll', quick, { passive: true });
    after(B.hardDeadline, () => exit(true), bag);
    bootExit = exit;

    // 2. only now show the curtain, then run the sequence
    const wrap = document.createElement('div');
    wrap.className = 'boot__skull-wrap';
    skull.before(wrap);
    wrap.append(skull);
    el.style.setProperty('--boot-run', B.splitAt + 'ms');
    el.classList.add('is-on');
    void el.offsetWidth; // commit display before the bar transition starts
    el.classList.add('is-running');
    B.steps.forEach((ms, i) => after(ms, () => { if (lines[i]) lines[i].classList.add('is-shown'); }, bag));
    after(B.splitAt, split, bag);
    after(B.splitAt + TIMING.split, () => exit(false), bag);
  }

  /* ---- Hex rain: one fixed canvas, 20 fps, DPR capped ---- */
  function motionRain() {
    const R = CONFIG.rain;
    const cv = $('#rain');
    const ctx = cv && cv.getContext ? cv.getContext('2d') : null;
    if (!ctx) return; // static fallback: no rain
    const color = css.getPropertyValue('--signal').trim() || '#25D9FF';
    const font = R.glyphSize + 'px ' + (css.getPropertyValue('--mono').trim() || 'monospace');
    let W = 0, H = 0, cols = [];
    const glyph = () => R.glyphs[Math.floor(Math.random() * R.glyphs.length)];

    const column = (i, scatter) => ({
      x: i * R.columnWidth + 4,
      y: scatter ? rand(-H * 0.5, H) : -rand(0, H * 0.5),
      v: randIn(R.speed),
      len: Math.round(randIn(R.trail)),
      ch: Array.from({ length: R.trail[1] }, glyph),
    });
    function draw() {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = color;
      for (const c of cols) {
        for (let k = 0; k < c.len; k++) {
          const gy = c.y - k * R.lineHeight;
          if (gy < -R.lineHeight || gy > H) continue;
          ctx.globalAlpha = R.maxAlpha * (1 - k / c.len);
          ctx.fillText(c.ch[k], c.x, gy);
        }
      }
      ctx.globalAlpha = 1;
    }
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, R.dprCap);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = font; ctx.textBaseline = 'top';
      cols = Array.from({ length: Math.ceil(W / R.columnWidth) }, (_, i) => column(i, true));
      if (fx.live) draw();
    }
    Rain.tick = (dt) => {
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        c.y += c.v * dt / 1000;
        if (c.y - c.len * R.lineHeight > H) cols[i] = column(i, false);
        else if (Math.random() < R.mutate) c.ch[Math.floor(Math.random() * c.ch.length)] = glyph();
      }
      draw();
    };
    Rain.clear = () => ctx.clearRect(0, 0, W, H);
    Rain.ready = true;
    resize();
    window.addEventListener('resize', debounce(resize, CONFIG.resizeDebounce));
    Loop.add('rain', R.fps, Rain.tick);
  }

  /* ---- Intercept: one clock for the stepped print and the live signal field. ---- */
  function motionHero() {
    const C = CONFIG.hero;
    const cv = $('#signal-feed');
    const ctx = cv && cv.getContext && cv.getContext('2d');
    if (!ctx) return; // the SVG already contains a complete static print
    const [ink, blue, cyan, pink, paper] = ['ink', 'trace', 'signal', 'alarm', 'paper']
      .map(name => css.getPropertyValue('--' + name).trim());
    const print = $('.hero__print');
    const high = $('.hero__high'), low = $('.hero__low');
    const redPlate = $('#bone-red'), cyanPlate = $('#bone-cyan');
    let w, h, columns, traces;
    let time = 0, pose = -1, nextBurst = randIn(C.burstEvery);

    // Frame changes affect only the ink plates and the two sets of clipped bands.
    function move(el, x, y = 0) {
      el.setAttribute('transform', 'translate(' + Math.round(x) + ' ' + Math.round(y) + ')');
    }
    function register() {
      const frame = Math.floor(time * C.printFps / 1000);
      if (frame === pose) return;
      pose = frame;
      if (time >= nextBurst + TIMING.skullBurst) nextBurst = time + randIn(C.burstEvery);
      const burst = time >= nextBurst;
      const jitter = burst ? C.burstJitter : C.jitter;
      const direction = frame % 2 ? 1 : -1;
      const tear = burst ? direction * C.burstTear : rand(-C.tear, C.tear);
      move(print, rand(-jitter, jitter), rand(-jitter, jitter));
      move(high, tear);
      move(low, -tear);
      if (burst) {
        move(redPlate, direction * C.separation);
        move(cyanPlate, -direction * C.separation);
      } else if (redPlate.hasAttribute('transform')) {
        redPlate.removeAttribute('transform');
        cyanPlate.removeAttribute('transform');
      }
    }

    // A repeating tape of bytes lets each column scroll without regenerating text per frame.
    const hex = n => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
    function code() {
      const scan = (time / TIMING.signalPass + .38) % 1 * (h + C.sweepWidth);
      ctx.fillStyle = cyan; ctx.globalAlpha = .43;
      ctx.fillRect(0, scan, w, 1);
      for (const col of columns) {
        const shift = time * col.speed / 1000;
        const first = Math.floor(shift / C.lineHeight);
        const top = first * C.lineHeight - shift;
        for (let row = 0; row < col.rows.length; row++) {
          const y = top + row * C.lineHeight;
          const entry = col.rows[(first + row) % col.rows.length];
          if (!entry) continue;
          const glow = y <= scan ? clamp01(1 - (scan - y) / C.sweepWidth) : 0;
          ctx.fillStyle = glow ? cyan : col.color;
          ctx.globalAlpha = clamp01(entry.alpha + glow * .5);
          ctx.fillText(entry.text, col.x, y);
        }
      }
    }

    function circuit(line, index) {
      const { x, y, bend, end, color } = line;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(bend, y); ctx.lineTo(end, h / 2);
      ctx.strokeStyle = color; ctx.globalAlpha = .4; ctx.lineWidth = 1; ctx.stroke();
      ctx.globalAlpha = .94; ctx.lineWidth = 2;
      const travel = time * C.packetSpeed / 1000 + index * C.spacing / traces.length;
      ctx.lineDashOffset = index % 2 ? travel : -travel;
      ctx.setLineDash([C.tail, C.spacing - C.tail]); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }

    function telemetry(x, y, phase, color) {
      const width = Math.min(w * .21, C.columnWidth * 1.5);
      const progress = (time / C.transfer + phase) % 1;
      const pct = Math.floor(progress * 100).toString().padStart(2, '0') + '%';
      const counter = hex(Math.imul(Math.floor(time / C.refresh + phase * C.segments), 2654435761));
      ctx.globalAlpha = .94; ctx.fillStyle = ink;
      ctx.fillRect(x - 3, y - 3, width + 6, C.lineHeight * 2);
      ctx.fillStyle = paper;
      ctx.fillText(counter.slice(0, 4) + ' / ' + pct, x, y, width);
      const step = width / C.segments;
      ctx.fillStyle = color;
      for (let i = 0; i < C.segments; i++) {
        ctx.globalAlpha = i < progress * C.segments ? .96 : .23;
        ctx.fillRect(x + i * step, y + C.lineHeight, step * .7, 6);
      }
      const t = (time / C.wavePeriod + phase) * 2 * Math.PI;
      ctx.globalAlpha = .85;
      for (let i = 0; i < C.samples; i++) {
        const u = i / C.samples;
        const amp = Math.abs(Math.sin(t + u * 11) * Math.cos(t * 2 - u * 19));
        const size = 2 + C.lineHeight * amp;
        ctx.fillRect(x + u * width, y + C.lineHeight * 3 - size / 2, width / C.samples * .6, size);
      }
    }

    function draw() {
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      code();
      traces.forEach(circuit);
      C.readouts.forEach(([u, v, phase], i) => telemetry(w * u, h * v, phase, i % 2 ? pink : cyan));
      ctx.globalAlpha = 1;
    }

    function resize() {
      w = cv.clientWidth; h = cv.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, C.dprCap);
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '500 ' + C.glyphSize + 'px ' + css.getPropertyValue('--mono').trim();
      ctx.textBaseline = 'top';
      const count = Math.ceil(w / C.columnWidth);
      const length = Math.ceil(h / C.lineHeight) + 1;
      columns = Array.from({ length: count }, (_, i) => ({
        x: i * w / count + C.glyphSize,
        speed: C.scroll[0] + (C.scroll[1] - C.scroll[0]) * ((i * .618) % 1),
        color: i % 2 ? blue : cyan,
        rows: Array.from({ length }, (_, j) => {
          const n = Math.imul(i * length + j + 1, 2654435761) >>> 0;
          if (n % 7 < 2) return null;
          const bytes = hex(n);
          return { text: bytes.slice(0, 4) + ' ' + bytes.slice(4), alpha: C.codeAlpha * (.4 + .6 * (n % 11) / 10) };
        }),
      }));
      traces = [];
      for (const side of [1, -1]) {
        C.ports.forEach(([u, v], i) => {
          const x = w * (side > 0 ? u : 1 - u);
          const y = h * (side > 0 ? v : 1 - v);
          const bend = x + side * w * C.bend;
          const end = bend + side * Math.min(Math.abs(h / 2 - y), Math.abs(w / 2 - bend));
          traces.push({ x, y, bend, end, color: i % 3 === 0 ? pink : cyan });
        });
      }
      draw();
    }
    const fit = debounce(resize, CONFIG.resizeDebounce);
    resize();
    window.addEventListener('resize', fit);
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(cv);
    Hero.still = () => {
      time = 0; pose = -1; nextBurst = randIn(C.burstEvery);
      for (const el of [print, high, low, redPlate, cyanPlate]) el.removeAttribute('transform');
      draw();
    };
    Loop.add('hero', C.fps, dt => { time += dt; register(); draw(); });
  }

  /* ---- Print plates: leave the original link and its accessible name intact. ---- */
  function motionLogo() {
    const logo = $('.site-header .logo');
    const artwork = Array.from(logo.children);
    for (let i = 0; i < 2; i++) {
      const plate = document.createElement('span');
      plate.className = 'logo__plate';
      plate.setAttribute('aria-hidden', 'true');
      artwork.forEach((part) => plate.append(part.cloneNode(true)));
      logo.append(plate);
    }
  }

  function printLogo() {
    const logo = $('.site-header .logo');
    if (logo.matches(':hover, :focus-visible')) return;
    logo.classList.add('is-printing');
    after(TIMING.print, () => logo.classList.remove('is-printing'));
  }

  /* ---- Dossiers. Each inline relief remains the fallback and the source for its plate. ---- */
  function motionStills() {
    const C = CONFIG.engraving;
    root.style.setProperty('--cut-gap', C.pitch + 'px');
    const plates = $$('.portrait__relief').map((layer, index) => ({ layer, index }));
    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, C.dprCap);
      for (const plate of plates) {
        const { layer, image } = plate;
        const w = Math.round(layer.clientWidth * dpr), h = Math.round(layer.clientHeight * dpr);
        if (!w || !h || !image || (plate.width === w && plate.height === h && plate.dpr === dpr)) continue;
        try {
          const canvas = engrave(image, w, h, dpr, plate.index);
          if (!canvas) continue;
          if (plate.canvas) plate.canvas.replaceWith(canvas);
          else layer.append(canvas);
          layer.classList.add('is-engraved');
          Object.assign(plate, { width: w, height: h, dpr, canvas });
        } catch {
          // A blocked canvas read can leave the last successful print in place.
        }
      }
    };
    const fit = debounce(render, CONFIG.resizeDebounce);
    window.addEventListener('resize', fit);
    const observer = 'ResizeObserver' in window ? new ResizeObserver(fit) : null;

    // Inline fragment references and resolve the grayscale stops before leaving this document.
    try {
      const xml = new XMLSerializer();
      const defs = xml.serializeToString($('#relief'));
      const tones = new Map();
      const resolveTone = (_, name) => {
        if (!tones.has(name)) tones.set(name, css.getPropertyValue(name).trim());
        return tones.get(name);
      };
      for (const plate of plates) {
        const { layer } = plate;
        if (observer) observer.observe(layer);
        watch(layer, 0, en => {
          if (en.isIntersecting) vis.stills.add(plate);
          else vis.stills.delete(plate);
        });
        const id = $('use', layer).getAttribute('href');
        const art = xml.serializeToString($(id));
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">' +
          defs + art + '</svg>';
        const image = new Image();
        image.onload = () => { plate.image = image; render(); };
        image.src = 'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(svg.replace(/var\((--stone-\d+)\)/g, resolveTone));
      }
    } catch { /* SVG and CSS scanlines also work without an image decoder. */ }
  }

  function engrave(image, w, h, dpr, index) {
    const C = CONFIG.engraving;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    // Resolve the two CSS inks with the canvas color parser.
    ctx.fillStyle = css.getPropertyValue('--intaglio').trim(); ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = css.getPropertyValue('--chalk').trim(); ctx.fillRect(1, 0, 1, 1);
    const rgb = ctx.getImageData(0, 0, 2, 1).data;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(image, 0, 0, w, h);
    const source = ctx.getImageData(0, 0, w, h).data;
    const print = ctx.createImageData(w, h);
    const pixels = print.data;
    const pitch = Math.max(2, Math.round(C.pitch * dpr));
    const [thin, thick] = C.thickness;
    const shifts = new Int16Array(h);
    C.cutRows.forEach(([lo, hi], i) => {
      const row = Math.floor((lo + (hi - lo) * ((index * .61 + i * .42) % 1)) * h);
      const offset = Math.round(randIn(C.cutShift) * dpr) * ((index + i) % 2 ? 1 : -1);
      shifts.fill(offset, row, row + (i ? 1 : pitch));
    });

    // Pixel coverage of a variable-width horizontal stroke. Include both sides of
    // the gap at small pitches so even a two-pixel period preserves the midtones.
    let lit = 0;
    for (let y = 0; y < h; y++) {
      const phase = y % pitch;
      const flutter = (Math.random() - .5) * C.noise;
      for (let x = 0; x < w; x++) {
        const sx = x - shifts[y];
        if (sx < 0 || sx >= w) continue;
        const s = (y * w + sx) * 4;
        if (!source[s + 3]) continue;
        // All three channels in the stone scale are equal.
        const value = source[s] / 255;
        const grain = flutter + (Math.random() + Math.random() - 1) * C.noise;
        const tone = clamp01((value - .5) * C.contrast + .5 + grain);
        const width = pitch * (thin + tone * (thick - thin));
        const radius = .5 + width / 2;
        const coverage = Math.min(1, width, Math.max(0, radius - phase) + Math.max(0, radius - (pitch - phase)));
        const power = coverage * (.61 + .39 * tone) + tone * .045;
        const out = (y * w + x) * 4;
        for (let i = 0; i < 3; i++) pixels[out + i] = rgb[i] + (rgb[i + 4] - rgb[i]) * power;
        pixels[out + 3] = source[s + 3];
        if (tone > .5) lit++;
      }
    }
    if (!lit) return null;
    ctx.putImageData(print, 0, 0);
    return canvas;
  }

  // Displace only one strip of a visible print. Restore the same pixels on pause.
  function shiftCut() {
    const plate = pick(Array.from(vis.stills));
    if (!plate || !plate.canvas || restoreCut) return;
    const C = CONFIG.engraving;
    const { canvas, width, height, dpr } = plate;
    const ctx = canvas.getContext('2d');
    const y = Math.floor(randIn(pick(C.cutRows)) * height);
    const lines = Math.max(1, Math.round(C.pitch * dpr));
    const dx = Math.round(randIn(C.cutShift) * dpr) * (Math.random() < .5 ? 1 : -1);
    const saved = ctx.getImageData(0, y, width, lines);
    ctx.putImageData(saved, dx, y);
    restoreCut = () => { ctx.putImageData(saved, 0, y); restoreCut = null; };
    after(randIn(C.glitchHold), restoreCut);
  }

  /* ---- RGB split: decorative mirrored spans, never on running text ---- */
  function motionSplits() {
    $$('[data-split]').forEach((el) => {
      const nodes = Array.from(el.childNodes); // snapshot before the clones are added
      ['split__c', 'split__r'].forEach((cls) => {
        const s = document.createElement('span');
        s.className = cls;
        s.setAttribute('aria-hidden', 'true');
        nodes.forEach((n) => s.append(n.cloneNode(true)));
        el.append(s);
      });
      vis.splits.add(el);
      // hover: burst now and switch to the fast cadence; leaving switches back to idle
      el.addEventListener('pointerenter', () => { glitchTitle(el); loopTitle(el); });
      el.addEventListener('pointerleave', () => { el._energy = 0; loopTitle(el); });
      // moving over it: distance travelled charges energy; enough energy starts a burst at once
      let px = 0, py = 0;
      el.addEventListener('pointermove', (e) => {
        const M = CONFIG.titleGlitch.move;
        const d = Math.hypot(e.clientX - px, e.clientY - py);
        px = e.clientX; py = e.clientY;
        if (d > 200) return; // first sample after entering
        el._energy = Math.min(1, (el._energy || 0) + d * M.gain);
        if (el._energy > M.min) glitchTitle(el, el._energy);
      });
    });
  }
  // One burst: a few stepped frames with random bands, offsets and a glyph slice.
  function glitchTitle(el, power = 0) {
    if (!fx.live || el._bursting || el.matches('.type-pending, .is-writing')) return;
    el._bursting = true;
    const G = CONFIG.titleGlitch;
    const k = 1 + power * G.move.boost; // pointer energy scales the violence
    const band = () => { const a = Math.random() * 85; return [a, Math.max(0, 100 - a - rand(4, 40))]; };
    const props = ['--gc', '--gr', '--gcx', '--grx', '--gsx', '--gsk'];
    const total = Math.round(randIn(G.frames));
    let f = 0;
    const frame = () => {
      if (f++ >= total || !fx.live) {
        el.classList.remove('is-split', 'is-flash-r', 'is-flash-c');
        props.forEach((p) => el.style.removeProperty(p));
        el._bursting = false;
        // still moving over it: chain the next burst right away, as violent as the energy left
        if (fx.live && el.matches(':hover') && (el._energy || 0) > G.move.min) {
          after(rand(0, 40), () => glitchTitle(el, el._energy));
          return;
        }
        if (total && Math.random() < G.double && !el.dataset.again) { // one aftershock, never a chain
          el.dataset.again = '1';
          after(rand(60, 220), () => { glitchTitle(el); delete el.dataset.again; });
        }
        return;
      }
      el._energy = (el._energy || 0) * G.move.decay;
      const [ct, cb] = band(), [rt, rb] = band();
      const jolt = Math.random() < Math.min(1, G.jolt * k);
      el.style.setProperty('--gc', `inset(${ct}% 0 ${cb}% 0)`);
      el.style.setProperty('--gr', `inset(${rt}% 0 ${rb}% 0)`);
      el.style.setProperty('--gcx', `${-rand(2, G.shift * k)}px`);
      el.style.setProperty('--grx', `${rand(2, G.shift * k)}px`);
      el.style.setProperty('--gsx', `${jolt ? rand(-G.slice, G.slice) * k : 0}px`);
      el.style.setProperty('--gsk', `${jolt ? rand(-G.skew, G.skew) * k : 0}deg`);
      const flash = Math.random() < Math.min(1, G.invert * k);
      el.classList.toggle('is-flash-r', flash && Math.random() < .5);
      el.classList.toggle('is-flash-c', flash && !el.classList.contains('is-flash-r'));
      el.classList.add('is-split');
      after(randIn(G.frameMs), frame);
    };
    frame();
  }
  // Per heading: a burst every ~10s; every 2-3s while hovered (and one right away on enter).
  const titleTimers = new Map();
  function loopTitle(el) {
    const G = CONFIG.titleGlitch;
    clearTimeout(titleTimers.get(el));
    if (!fx.live) return;
    titleTimers.set(el, after(randIn(el.matches(':hover') ? G.hover : G.idle), () => {
      const a = document.activeElement;
      if (!a || !a.closest('form, input, textarea, select')) glitchTitle(el);
      loopTitle(el);
    }));
  }
  function scheduleTitles() { vis.splits.forEach(loopTitle); }

  function scheduleDecor() {
    const every = (range, fn) => { const run = () => after(randIn(range), () => { fn(); run(); }); run(); };
    every(CONFIG.engraving.glitchEvery, shiftCut);
    scheduleTitles();
    every(CONFIG.logo.every, printLogo);
  }

  /* ---- Crosshair and relief share one pointer sample and one frame callback. ---- */
  function motionCursor() {
    const el = $('#cross');
    const C = CONFIG.engraving;
    const fine = matchMedia('(hover: hover) and (pointer: fine)');
    let x = 0, y = 0, target = null, tilted = null;
    const reset = () => {
      if (tilted) {
        for (const prop of ['--rx', '--ry', '--zoom', '--parallax-x', '--parallax-y']) {
          tilted.style.removeProperty(prop);
        }
        tilted = null;
      }
      el.classList.remove('is-on');
      root.classList.remove('cross-hide');
    };
    Cursor.off = () => {
      target = null;
      reset();
      Cursor.on = false;
      sync();
    };
    document.addEventListener('pointermove', (e) => {
      if (!fx.live || !fine.matches || e.pointerType !== 'mouse') {
        if (target) Cursor.off();
        return;
      }
      const still = e.target.closest('.profile__still');
      const cross = e.target.closest('[data-crosshair]') && !e.target.closest('a, button, summary, input, label');
      if (!still && !cross) {
        if (target) Cursor.off();
        return;
      }
      x = e.clientX; y = e.clientY;
      target = still || el;
      Cursor.on = true;
      Loop.set('cursor', true);
    }, { passive: true });
    root.addEventListener('mouseleave', Cursor.off);
    document.addEventListener('pointerdown', (e) => {
      if (target && e.pointerType !== 'mouse') Cursor.off();
    }, { passive: true });
    window.addEventListener('blur', Cursor.off);
    window.addEventListener('scroll', () => { if (target) Cursor.off(); }, { passive: true });
    fine.addEventListener('change', Cursor.off);
    Loop.add('cursor', 0, () => {
      Cursor.on = false;
      Loop.set('cursor', false);
      if (target !== (tilted || el)) reset();
      if (target === el) {
        el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        el.classList.add('is-on');
        root.classList.add('cross-hide');
      } else if (target) {
        tilted = target;
        const rect = tilted.getBoundingClientRect();
        const dx = clamp01((x - rect.left) / rect.width) * 2 - 1;
        const dy = clamp01((y - rect.top) / rect.height) * 2 - 1;
        tilted.style.setProperty('--rx', -dy * C.tiltMax + 'deg');
        tilted.style.setProperty('--ry', dx * C.tiltMax + 'deg');
        tilted.style.setProperty('--zoom', C.zoom);
        tilted.style.setProperty('--parallax-x', -dx * C.parallax + 'px');
        tilted.style.setProperty('--parallax-y', -dy * C.parallax + 'px');
      }
    });
  }

  /* ---- Decode: chapter labels resolve left to right, once ---- */
  function motionDecode() {
    const D = CONFIG.decode;
    const finish = (d) => {
      d.deco.remove();
      d.el.classList.remove('is-decoding');
    };
    const scramble = () => D.alphabet[Math.floor(Math.random() * D.alphabet.length)];
    Decode.finish = () => { Decode.list.forEach(finish); Decode.list = []; };
    Loop.add('decode', 1000 / D.tick, (dt) => {
      Decode.list = Decode.list.filter((d) => {
        d.t += dt;
        if (d.t >= D.total) { finish(d); return false; }
        const resolved = Math.floor(clamp01(d.t / D.total) * d.letters.length);
        const chars = d.chars.slice();
        for (let j = resolved; j < d.letters.length; j++) chars[d.letters[j]] = scramble();
        d.deco.textContent = chars.join('');
        return true;
      });
      if (!Decode.list.length) sync();
    });
    $$('[data-decode]').forEach((el) => {
      watch(el, CONFIG.observe.decode, (en, io) => {
        if (!en.isIntersecting) return;
        io.unobserve(el);
        if (!fx.live) return;
        const text = el.textContent;
        const chars = Array.from(text);
        const letters = [];
        chars.forEach((c, i) => { if (/[A-Za-z]/.exec(c)) letters.push(i); }); // numbers, spaces, punctuation stay
        const deco = document.createElement('span');
        deco.className = 'deco';
        deco.setAttribute('aria-hidden', 'true');
        deco.textContent = text;
        el.classList.add('is-decoding');
        el.append(deco);
        Decode.list.push({ el, deco, chars, letters, t: 0 });
        sync();
      });
    });
  }

  /* ---- Counters: ease-out cubic. Every digit run in the value counts up, padded to its length;
          letters and punctuation stay put ("0.1.0", "GPL-3.0", "10 / 11"). ---- */
  function motionCounters() {
    const dur = CONFIG.counters.duration;
    const frame = (final, e) => final.replace(/\d+/g, (m) => String(Math.round(parseInt(m, 10) * e)).padStart(m.length, '0'));
    $$('[data-count]').forEach((el) => {
      const c = { el, final: el.textContent.trim(), t: 0 };
      Counters.all.push(c);
      if (fx.live) el.textContent = frame(c.final, 0);
      watch(el, CONFIG.observe.counters, (en, io) => {
        if (!en.isIntersecting) return;
        io.unobserve(el);
        if (fx.live && !c.done) { Counters.run.push(c); sync(); } else el.textContent = c.final;
      });
    });
    Counters.finish = () => {
      Counters.all.forEach((c) => { c.el.textContent = c.final; c.done = true; });
      Counters.run = [];
    };
    Loop.add('counters', 0, (dt) => {
      Counters.run = Counters.run.filter((c) => {
        c.t += dt;
        const p = clamp01(c.t / dur);
        c.el.textContent = p >= 1 ? c.final : frame(c.final, 1 - Math.pow(1 - p, 3));
        if (p >= 1) c.done = true;
        return p < 1;
      });
      if (!Counters.run.length) sync();
    });
  }

  /* ---- Contact sheet: match meters fill once, staggered ---- */
  function motionSheet() {
    const sheet = $('#profiles');
    if (fx.live) sheet.classList.add('is-armed');
    watch(sheet, CONFIG.observe.sheet, (en, io) => {
      if (!en.isIntersecting) return;
      io.unobserve(sheet);
      sheet.classList.add('is-in');
    });
  }

  /* ---- Visibility of chapters (pauses their CSS animation when offscreen) ---- */
  function motionLive() {
    $$('[data-live]').forEach((el) => {
      watch(el, 0, (en) => {
        el.classList.toggle('is-live', en.isIntersecting);
        if (el.id === 'intercept') vis.hero = en.isIntersecting;
        sync();
      });
    });
  }

  /* ===================================================================
     INITIALIZER: TRANSCRIPT
     Static HTML stays as the accessible copy. An aria-hidden copy is typed
     from elapsed time; the three progress strips read the same timeline.
     =================================================================== */
  function initTranscript() {
    const sec = $('#feed');
    const con = $('#console');
    const live = $('#feed-live');
    const T = CONFIG.terminal;
    const rows = $$('.tline', $('#feed-static'));
    if (!rows.length) return;

    // timeline
    const lines = [];
    let clock = 0;
    rows.forEach((row) => {
      const text = $('[data-field="text"]', row).textContent;
      const p = row.cloneNode(true);
      const slot = $('[data-field="text"]', p);
      const v = document.createElement('span');
      const h = document.createElement('span');
      h.className = 'tl-h';
      slot.textContent = '';
      slot.append(v, h);
      live.append(p);
      const dur = text.length / T.cps * 1000;
      lines.push({ p, v, h, text, start: clock, dur, n: -2 });
      clock += dur + T.pause;
    });
    const last = lines[lines.length - 1];
    const total = last.start + last.dur;
    const caret = document.createElement('span');
    caret.className = 'caret';

    // strips reach 100% at the end of the line number in data-until
    const strips = $$('.strip', sec).map((el) => {
      const ln = lines[Number(el.dataset.until) - 1];
      return { el, meter: $('.meter', el), pct: $('.strip__pct', el), end: ln.start + ln.dur, shown: -1 };
    });
    strips.forEach((s, i) => { s.from = i ? strips[i - 1].end : 0; });
    const setStrip = (s, p, aria) => {
      const pct = Math.floor(p * 100);
      s.meter.style.setProperty('--v', p);
      if (pct !== s.shown) { s.shown = pct; s.pct.textContent = pct + '%'; }
      if (aria) s.meter.setAttribute('aria-valuenow', String(pct)); // never announced per frame
    };

    const state = { t: 0, done: false };
    function render() {
      let active = -1;
      lines.forEach((L, i) => {
        if (state.t < L.start) return;
        active = i;
        if (!L.p.classList.contains('is-shown')) L.p.classList.add('is-shown');
        const n = Math.min(L.text.length, Math.floor((state.t - L.start) / 1000 * T.cps));
        if (n !== L.n) { L.n = n; L.v.textContent = L.text.slice(0, n); L.h.textContent = L.text.slice(n); }
      });
      if (active >= 0) {
        const holder = lines[active].v;
        if (caret.previousSibling !== holder) holder.after(caret);
        caret.classList.toggle('is-off', Math.floor(state.t / T.blink) % 2 === 1);
      }
      strips.forEach((s) => setStrip(s, clamp01((state.t - s.from) / (s.end - s.from)), false));
    }
    function arm() { // zero state, ready to type
      state.t = 0; state.done = false;
      lines.forEach((L) => { L.p.classList.remove('is-shown'); L.n = -2; L.v.textContent = ''; L.h.textContent = L.text; });
      caret.remove();
      strips.forEach((s) => { s.shown = -1; setStrip(s, 0, true); });
      con.classList.add('is-typing');
      sec.classList.add('is-armed');
      sec.classList.remove('is-done');
    }
    function finish(keepTyping) {
      state.done = true; term.running = false;
      lines.forEach((L) => {
        L.p.classList.add('is-shown'); L.n = L.text.length;
        L.v.textContent = L.text; L.h.textContent = '';
      });
      caret.remove(); // caret stops on completion
      strips.forEach((s) => { s.shown = -1; setStrip(s, 1, true); });
      sec.classList.add('is-done'); // eyes turn cyan, final result appears
      if (!keepTyping) con.classList.remove('is-typing'); // static copy takes over
    }
    term.finish = finish;
    term.setStatic = () => { if (!state.done || term.running) finish(false); };

    Loop.add('terminal', 0, (dt) => {
      state.t += dt;
      render();
      if (state.t >= total) { finish(true); sync(); }
    });

    watch(con, 0, (en) => { vis.feed = en.isIntersecting; sync(); });
    if (fx.live) arm();
    watch(con, CONFIG.observe.feed, (en, io) => {
      if (!en.isIntersecting) return;
      io.unobserve(con);
      if (fx.live && !state.done) { term.running = true; sync(); } // type once on entry
      else if (!state.done) finish(false);
    });
    if (!fx.live) finish(false);

    // replay resets only this chapter
    $('#replay').addEventListener('click', () => {
      if (fx.static) return;
      arm();
      term.running = true;
      sync();
    });
  }

  /* ===================================================================
     START
     =================================================================== */
  /* ===================================================================
     INITIALIZER: RELEASE
     DOWNLOAD reveals the install steps right below it. With a real URL in
     the href the download still starts; the "#" placeholder is just blocked.
     =================================================================== */
  function initRelease() {
    const btn = $('#download-btn');
    const menu = $('#release-menu');
    if (!btn || !menu) return;
    const close = () => {
      menu.classList.remove('open');
      menu.setAttribute('aria-hidden', 'true');
      btn.setAttribute('aria-expanded', 'false');
    };
    const open = () => {
      menu.classList.add('open');
      menu.setAttribute('aria-hidden', 'false');
      btn.setAttribute('aria-expanded', 'true');
      setTimeout(() => menu.querySelector('.steps')?.focus({ preventScroll: true }), 260);
    };
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (menu.classList.contains('open')) close();
      else open();
    });
    document.addEventListener('click', (e) => {
      if (!menu.classList.contains('open')) return;
      if (menu.contains(e.target) || btn.contains(e.target)) return;
      close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.classList.contains('open')) { close(); btn.focus(); }
    });
  }

  /* ===================================================================
     COUNTERS — two independent, accountless sources, max() of both
       abacus : exact event counts (fetch)
       hits.sh: server-side counter that dedupes by IP, fired as an <img>
                beacon so adblockers that eat fetches still count the person
     People = IP-deduped daily hits (a person counts once per day, not once
     per reload). Visits = load events. Downloads are counted on the hop page
     only after the file answers a HEAD request.
     =================================================================== */
  const AB = 'https://abacus.jasoncameron.dev';
  const NS = 'nullward2';
  const HITS = 'https://hits.sh/github.com/dreamrgirl/nullward/';
  const UA = navigator.userAgent || '';
  const BOT = (() => {
    try {
      if (navigator.webdriver === true) return true;
      if (/bot|crawl|spider|headless|prerender|lighthouse|monitor/i.test(UA)) return true;
      if (screen && screen.width === 0) return true;
      return false;
    } catch { return false; }
  })();

  const dayStr = (offset) => {
    const d = new Date(Date.now() - (offset || 0) * 86400000);
    return String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  };

  const abHit = (k) => { try { fetch(AB + '/hit/' + NS + '/' + k, { keepalive: true }).catch(() => { }); } catch { } };
  const abGet = (k) => fetch(AB + '/get/' + NS + '/' + k).then((r) => r.json()).then((d) => Number(d.value) || 0).catch(() => 0);

  const hitsImg = (k) => {
    try {
      const i = new Image();
      i.referrerPolicy = 'no-referrer';
      i.src = HITS + encodeURIComponent(k) + '.svg?t=' + Date.now();
    } catch { }
  };
  const hitsGet = async (k) => {
    try {
      const r = await fetch(HITS + encodeURIComponent(k) + '.svg?t=' + Date.now(), { cache: 'no-store' });
      const t = await r.text();
      const m = t.match(/hits:\s*([\d,]+)/);
      return m ? Number(String(m[1]).replace(/,/g, '')) || 0 : 0;
    } catch { return 0; }
  };

  // a stable, non-identifying per-browser id so one person doesn't look new
  // every reload even if one of the two storages is cleared
  const fingerprint = (() => {
    try {
      const raw = [UA, screen.width + 'x' + screen.height, Intl.DateTimeFormat().resolvedOptions().timeZone,
        navigator.language, navigator.hardwareConcurrency || 0, navigator.maxTouchPoints || 0].join('|');
      let h = 2166136261;
      for (let i = 0; i < raw.length; i++) { h ^= raw.charCodeAt(i); h = Math.imul(h, 16777619); }
      return (h >>> 0).toString(36);
    } catch { return 'x'; }
  })();

  const ping = (k) => { if (BOT) return; abHit(k); hitsImg(k); };
  const readMax = async (k) => {
    const [a, b] = await Promise.all([abGet(k), hitsGet(k)]);
    return Math.max(a, b);
  };

  function initCounters() {
    const setv = (key, val) => document.querySelectorAll('[data-stat="' + key + '"]').forEach((e) => { e.textContent = String(val); });
    const today = dayStr();

    // visits: always counted (IP-deduping on the hits side gives "people")
    ping('page');
    ping('d-' + today);

    // one person-count per browser per day, both storages double-checked
    let seenKey = 'nw_p_' + today;
    let already = false;
    try { already = localStorage.getItem(seenKey) === fingerprint; } catch { }
    try { if (!already) already = (document.cookie || '').includes('nwp=' + fingerprint); } catch { }
    if (!already) {
      ping('uniq');
      ping('u-' + today);
      try { localStorage.setItem(seenKey, fingerprint); } catch { }
      try { document.cookie = 'nwp=' + fingerprint + ';max-age=2592000;path=/;samesite=lax'; } catch { }
    }

    ping((window.matchMedia && window.matchMedia('(max-width: 760px)').matches) ? 'dev-mobile' : 'dev-desktop');
    try {
      const r = document.referrer;
      let bucket = 'ref-direct';
      if (r) {
        const h = new URL(r).hostname.replace(/^www\./, '');
        if (/(google|bing|duckduckgo|yahoo|ecosia|brave|yandex)/.test(h)) bucket = 'ref-search';
        else if (/(instagram|discord|reddit|x\.com|twitter|facebook|t\.me|whatsapp|linkedin|youtube|tiktok)/.test(h)) bucket = 'ref-social';
        else bucket = 'ref-other';
      }
      ping(bucket);
    } catch { ping('ref-direct'); }

    let busy = false;
    const paint = async () => {
      if (busy) return;
      busy = true;
      const [v, u, a, b, c] = await Promise.all([
        readMax('page'), readMax('uniq'), readMax('dl-24h'), readMax('dl-3d'), readMax('dl-7d')
      ]);
      setv('visits', v); setv('people', u); setv('downloads', a + b + c);
      busy = false;
    };
    paint();
    setInterval(paint, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });
  }

  function start() {
    initContent();
    initNavigation();
    initMotion();
    initSmoothScroll();
    initScrollFX();
    initTypeOnScroll();
    initTranscript();
    initRelease();
    initCounters();
    applyFx();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
