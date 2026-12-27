/* ===== REUSABLE OVERLAY SYSTEM ===== */
/**
 * Generic overlay manager for fullscreen screens (pause, start, victory,
 * interstitial cards, and file-based HTML overlays). All overlays share a
 * single DOM element whose content is swapped in/out by type.
 *
 * File-based overlays live under overlays/<name>.html and are loaded via
 * showOverlayFromFile(). Triggers are declared in CFG.overlayTriggers and
 * wired up at boot time by bootstrapOverlays().
 *
 * Usage:
 *   showOverlay('card', { title: 'Hello', body: '<p>world</p>' })
 *   showOverlayFromFile('five-freed')          // loads overlays/five-freed.html
 *   hideOverlay()
 */

const _overlayEl = document.getElementById('generic-overlay');
const _overlayContent = document.getElementById('overlay-content');
let _currentOverlayType = null;
let _currentOverlayOpts = null;

// Cache of fetched overlay HTML so we don't re-fetch on repeated triggers
const _overlayCache = {};

/**
 * Show an overlay of the given type. Pauses the game automatically unless
 * opts.pauseGame is false. Previous overlay is torn down first.
 * @param {'card'|'pause'|'start'|'victory'} type
 * @param {object} [opts] Type-specific options
 */
function showOverlay(type, opts = {}) {
  hideOverlay(); // tear down any existing overlay
  _currentOverlayType = type;
  _currentOverlayOpts = opts;

  let html = '';

  switch (type) {
    case 'card': {
      const title = opts.title ? `<h1>${opts.title}</h1>` : '';
      const body = opts.body ? `<div class="overlay-card-body">${opts.body}</div>` : '';
      const closeLabel = opts.closeLabel || 'Close';
      html = `
        ${title}
        ${body}
        <button class="primary-btn overlay-close-btn">${closeLabel}</button>`;
      break;
    }

    case 'pause': {
      // Prefetched at bootstrap time from overlays/pause.html
      html = _overlayCache['pause'] || '<h1>⏸ Paused</h1><p class="subtitle">Press Escape to resume</p>';
      break;
    }

    case 'start': {
      // Delegate to the static start screen — nothing to render here
      document.getElementById('start-screen').classList.remove('hidden');
      return;
    }

    case 'victory': {
      // Delegate to the static victory screen
      document.getElementById('victory-screen').classList.remove('hidden');
      return;
    }
  }

  _overlayContent.innerHTML = html;
  _overlayEl.classList.remove('hidden');

  // Wire close button
  const closeBtn = _overlayContent.querySelector('.overlay-close-btn');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      hideOverlay();
      if (opts.onClose) opts.onClose();
    });
  }

  // Auto-pause game unless opted out
  if (opts.pauseGame !== false && gameRunning && !gameOver) {
    gamePaused = true;
  }
}

/** Hide the current overlay and restore game state */
function hideOverlay() {
  const prevOnClose = _currentOverlayOpts?.onClose;

  if (_currentOverlayType === 'start') {
    document.getElementById('start-screen').classList.add('hidden');
  }
  if (_currentOverlayType === 'victory') {
    document.getElementById('victory-screen').classList.add('hidden');
  }

  _overlayEl.classList.add('hidden');
  _overlayContent.innerHTML = '';

  _currentOverlayType = null;
  _currentOverlayOpts = null;

  // Resume game if it was paused by the overlay
  if (gamePaused) {
    gamePaused = false;
  }

  // Fire caller-supplied callback after cleanup
  if (typeof prevOnClose === 'function') prevOnClose();
}

/**
 * Load and display an overlay authored as an HTML file under overlays/.
 * The filename (without .html) is resolved relative to the overlays/ directory.
 * Supports async fetch — if the file hasn't been cached yet, it's fetched first.
 *
 * @param {string} name     Filename without extension, e.g. 'five-freed'
 * @param {object} [opts]   Optional overrides: { pauseGame: false, onClose: fn }
 */
async function showOverlayFromFile(name, opts = {}) {
  const cacheKey = name;
  let html = _overlayCache[cacheKey];

  if (!html) {
    try {
      const resp = await fetch(`overlays/${name}.html`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      html = await resp.text();
      _overlayCache[cacheKey] = html;
    } catch (err) {
      console.error(`[overlay] Failed to load overlays/${name}.html:`, err);
      return;
    }
  }

  hideOverlay();
  _currentOverlayType = 'file';
  _currentOverlayOpts = { ...opts, fileName: name };

  _overlayContent.innerHTML = html;
  _overlayEl.classList.remove('hidden');

  // Wire any close button inside the loaded HTML
  const closeBtn = _overlayContent.querySelector('[data-overlay-close]');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      hideOverlay();
      if (opts.onClose) opts.onClose();
    });
  }

  // Auto-pause game unless opted out
  if (opts.pauseGame !== false && gameRunning && !gameOver) {
    gamePaused = true;
  }
}

/**
 * Read CFG.overlayTriggers and wire up milestone watchers + one-shot listeners.
 * Call once after the game starts so counters begin from zero.
 *
 * Expected config shape:
 *   overlayTriggers: [
 *     { event: 'runner_freed',    when: { count: 5 },  overlay: 'five-freed' },
 *     { event: 'patrol_killed',   when: { count: 1 },  overlay: 'first-stand' },
 *     { event: 'station_converted', handler: (payload) => { ... } },
 *   ]
 *
 * - `when.count` triggers exactly once when payload.count === that value.
 * - `handler` is an arbitrary function called with the payload every time
 *   the event fires (useful for conditional logic).
 */
function bootstrapOverlays() {
  const triggers = CFG?.overlayTriggers;
  if (!triggers || !triggers.length) return;

  for (const t of triggers) {
    if (t.when?.count != null && t.overlay) {
      // Milestone trigger — fires once at the specified count
      watchMilestone(t.event, 'count', t.when.count, () => {
        showOverlayFromFile(t.overlay, t.opts || {});
      });
    } else if (typeof t.handler === 'function') {
      // Custom handler — fires every time the event occurs
      onEvent(t.event, t.handler);
    }
  }

  // Prefetch the pause overlay so showOverlay('pause') is instant
  fetch('overlays/pause.html').then(r => r.ok ? r.text() : Promise.reject()).then(html => {
    _overlayCache['pause'] = html;
  }).catch(() => { /* falls back to inline HTML */ });
}

/** Clear the fetched HTML cache so overlays can reload fresh on a new game */
function clearOverlayCache() {
  for (const key in _overlayCache) {
    delete _overlayCache[key];
  }
}

/* ===== DEBUG: INTERSTITIAL TESTER ===== */
/**
 * A small button that pops open a menu listing every overlay file under
 * overlays/. Clicking one displays it and pauses the game.
 * Built for QA — easily removable before shipping.
 */
(function initInterstitialTester() {
  const btn = document.getElementById('debug-interstitial-btn');
  const menu = document.getElementById('debug-interstitial-menu');
  if (!btn || !menu) return;

  // Collect all overlay names from CFG.overlayTriggers (the 'overlay' field values)
  // plus any .html files we know about in the overlays/ directory minus pause.html
  const knownOverlays = new Set();
  for (const t of CFG?.overlayTriggers || []) {
    if (t.overlay && typeof t.overlay === 'string') {
      knownOverlays.add(t.overlay);
    }
  }
  // Also include common ones that might exist as files but aren't triggered yet
  //const extras = ['first-stand'];
  //for (const e of extras) knownOverlays.add(e);

  // Sort alphabetically
  const sorted = [...knownOverlays].sort();

  // Build menu items
  const header = menu.querySelector('.debug-interstitial-header');
  for (const name of sorted) {
    const item = document.createElement('button');
    item.className = 'debug-interstitial-item';
    // Human-readable label: "five-freed" → "Five Freed"
    item.textContent = name.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    item.addEventListener('click', async () => {
      menu.classList.add('hidden');
      await showOverlayFromFile(name);
    });
    menu.appendChild(item);
  }

  // Toggle menu on button click
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('hidden');
  });

  // Close menu when clicking elsewhere
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target) && e.target !== btn) {
      menu.classList.add('hidden');
    }
  });

  // Close menu on Escape (only if no overlay is shown)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.classList.contains('hidden') && !_currentOverlayType) {
      menu.classList.add('hidden');
    }
  });
})();
