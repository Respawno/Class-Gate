/**
 * Class Gate — Slides Video Blocker
 * ---------------------------------
 * Blocks video insertion (Insert > Video) and playback of any video already
 * embedded in a Google Slides deck. Intended to be force-installed on managed
 * student Chromebooks via the Google Admin Console.
 *
 * Four defensive layers (if Google redesigns their UI and one breaks, the
 * others still hold):
 *
 *   1. Hide the "Insert > Video" menu item — in any UI language.
 *   2. Auto-close the "Insert video" dialog the instant it appears
 *      (covers the YouTube Search, By URL, and Drive tabs).
 *   3. Kill embedded video players (YouTube / Drive iframes, <video>
 *      elements) on the slide canvas and in Present mode.
 *   4. (rules.json) declarativeNetRequest rules blocking YouTube network
 *      traffic initiated from docs.google.com / drive.google.com — the
 *      durable backstop that survives Google UI redesigns entirely.
 *
 * Runs in the extension's isolated world. Collects nothing, sends nothing.
 */
(() => {
  'use strict';

  if (window.__classGateLoaded) return;
  window.__classGateLoaded = true;

  /* ================================================================
   * 1. Configuration — the bits a school might want to tweak
   * ================================================================ */

  const MENU_MSG = 'Video insertion is blocked by your school.';
  const PLAY_MSG = 'Video playback is blocked by your school.';

  // Accessible name of the "Insert > Video" menu item in the UI languages
  // students are most likely to have. Matched exactly (case sensitive),
  // because menu item names are exact.
  const VIDEO_MENU_WORDS = [
    'Video',        // en, de, it, nl, tr, es-419, pt-419, id, ms, vi, cs, sk, ro, da, sv, no, fi
    'Vídeo',        // es-ES, pt-BR, pt-PT
    'Vidéo',        // fr
    'Videó',        // hu
    'Видео',        // ru, bg, sr
    'Відео',        // uk
    'वीडियो',        // hi
    'ویدیو',        // fa
    'فيديو',        // ar
    '视频',          // zh-CN
    '影片',          // zh-TW
    '動画',          // ja
    '동영상',        // ko
    'วิดีโอ',        // th
    'Wideo', 'Film', // pl (Google uses one of these depending on release)
    'Βίντεο',       // el
    'וידאו',        // he
  ];

  // Dialog titles are matched more loosely (substring, case-insensitive):
  // any open dialog whose title mentions a word for "video" gets closed.
  const VIDEO_DIALOG_WORDS = VIDEO_MENU_WORDS.map((w) => w.toLowerCase());

  // aria-labels of dialog close buttons in the same set of languages. If
  // none is found we fall back to sending the Escape key.
  const CLOSE_LABELS = [
    'close', 'cerrar', 'fermer', 'schließen', 'schliessen', 'chiudi', 'sluiten',
    'fechar', 'закрыть', 'zamknij', 'kapat', '閉じる', '닫기', '关闭', '關閉',
    'बंद करें', 'إغلاق', 'đóng', 'ปิด', 'stäng', 'lukk',
  ];

  // Embedded player iframes worth killing, by src.
  const BLOCKED_IFRAME_SRC = [
    /^https?:\/\/([a-z0-9-]+\.)*youtube\.com\//i,
    /^https?:\/\/([a-z0-9-]+\.)*youtu\.be\//i,
    /^https?:\/\/([a-z0-9-]+\.)*youtube-nocookie\.com\//i,
    /^https?:\/\/([a-z0-9-]+\.)*googlevideo\.com\//i,
    /^https?:\/\/([a-z0-9-]+\.)*docs\.google\.com\/file\/d\//i,
    /^https?:\/\/([a-z0-9-]+\.)*drive\.google\.com\/file\/d\//i,
  ];

  const MENU_ITEM_SEL =
    '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [class*="menuitem"]';

  const DIALOG_SEL = '[role="dialog"], [class*="modal-dialog"]';

  /* ================================================================
   * 2. Small helpers
   * ================================================================ */

  const seenMenuItems = new WeakSet();
  const handledDialogs = new WeakSet();

  function norm(text) {
    return String(text || '')
      .replace(/[\u200b-\u200f\uFEFF\u00a0]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function accessibleName(el) {
    const label = norm(el.getAttribute && el.getAttribute('aria-label'));
    if (label) return label;
    const labelledBy = el.getAttribute && el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((el) => el.textContent)
        .join(' ');
      if (norm(text)) return norm(text);
    }
    return norm(el.textContent).slice(0, 80);
  }

  function isVideoMenuItem(name) {
    if (!name) return false;
    for (const word of VIDEO_MENU_WORDS) {
      if (name === word) return true;
      // tolerate items that append a shortcut hint (e.g. "Video V")
      if (name.startsWith(word + ' ') && name.length <= word.length + 10) return true;
    }
    return false;
  }

  function isVideoDialogTitle(title) {
    if (!title) return false;
    const lower = title.toLowerCase();
    return VIDEO_DIALOG_WORDS.some((word) => lower.includes(word));
  }

  function dialogTitle(d) {
    const fromName = accessibleName(d);
    if (fromName) return fromName;
    const node = d.querySelector(
      '[class*="dialog-title"], [class*="modal-dialog-title"], [role="heading"], h2'
    );
    return node ? norm(node.textContent) : '';
  }

  /* ================================================================
   * 3. Layer 1 — keep "Insert > Video" out of every menu
   * ================================================================ */

  function hideVideoMenuItems() {
    let items;
    try {
      items = document.querySelectorAll(MENU_ITEM_SEL);
    } catch (_) {
      return;
    }
    for (const item of items) {
      if (seenMenuItems.has(item) || !item.isConnected) continue;
      const name = accessibleName(item);
      if (isVideoMenuItem(name)) {
        item.classList.add('cg-blocked');
        try { item.setAttribute('aria-hidden', 'true'); } catch (_) {}
      }
      seenMenuItems.add(item); // matched or not, never re-read this node
    }
  }

  /* ================================================================
   * 4. Layer 2 — if the Insert Video dialog appears, close it
   * ================================================================ */

  function clickCloseButton(d) {
    const candidates = d.querySelectorAll('[role="button"], button, [aria-label], [title]');
    for (const b of candidates) {
      const label = norm(b.getAttribute('aria-label') || b.getAttribute('title') || '')
        .toLowerCase();
      if (!label) continue;
      if (CLOSE_LABELS.some((c) => label === c || label.startsWith(c + ' '))) {
        try { b.click(); } catch (_) {}
        return;
      }
    }
  }

  function fireEscape(d) {
    const targets = [d, document.activeElement, document.body, document].filter(Boolean);
    for (const type of ['keydown', 'keyup']) {
      for (const t of targets) {
        try {
          const ev = new KeyboardEvent(type, {
            key: 'Escape',
            code: 'Escape',
            bubbles: true,
            cancelable: true,
            composed: true,
          });
          try { Object.defineProperty(ev, 'keyCode', { get: () => 27 }); } catch (_) {}
          try { Object.defineProperty(ev, 'which', { get: () => 27 }); } catch (_) {}
          t.dispatchEvent(ev);
        } catch (_) {}
      }
    }
  }

  // Rare last resort: the dialog refused to close. Cover it so nothing
  // inside is reachable; the user can still close it with Esc / the X.
  function makeDialogInert(d) {
    if (d.dataset.cgInert) return;
    d.dataset.cgInert = '1';
    const overlay = document.createElement('div');
    overlay.className = 'cg-inert-overlay';
    overlay.textContent = MENU_MSG;
    (document.documentElement || document.body).appendChild(overlay);
    const place = () => {
      if (!d.isConnected) {
        overlay.remove();
        clearInterval(placeTimer);
        return;
      }
      const r = d.getBoundingClientRect();
      if (!r.width && !r.height) return;
      overlay.style.left = r.left + 'px';
      overlay.style.top = r.top + 'px';
      overlay.style.width = r.width + 'px';
      overlay.style.height = r.height + 'px';
    };
    place();
    const placeTimer = setInterval(place, 250);
  }

  function closeVideoDialog(d) {
    toast(MENU_MSG);
    const attempt = () => {
      clickCloseButton(d);
      fireEscape(d);
    };
    attempt(); // runs inside the observer callback, before the dialog ever paints
    let tries = 0;
    const timer = setInterval(() => {
      if (!d.isConnected) { clearInterval(timer); return; }        // gone — done
      if (++tries >= 6) { clearInterval(timer); makeDialogInert(d); return; }
      attempt();
    }, 100);
  }

  function killVideoDialogs() {
    let dialogs;
    try {
      dialogs = document.querySelectorAll(DIALOG_SEL);
    } catch (_) {
      return;
    }
    for (const d of dialogs) {
      if (handledDialogs.has(d)) continue;
      const title = dialogTitle(d);
      if (!title) continue; // content not rendered yet — check again next sweep
      handledDialogs.add(d);
      if (isVideoDialogTitle(title)) closeVideoDialog(d);
    }
  }

  /* ================================================================
   * 5. Layer 3 — kill embedded video players on the canvas / present
   * ================================================================ */

  function neutralizePlayer(el) {
    if (!el || !el.isConnected || el.dataset.cgKilled) return;
    try { el.dataset.cgKilled = '1'; } catch (_) { return; }
    try {
      if (el.tagName === 'VIDEO') {
        el.pause && el.pause();
        el.removeAttribute('src');
        el.load && el.load();
      } else {
        el.setAttribute('src', 'about:blank');
      }
    } catch (_) {}
    el.classList.add('cg-killed');
    el.remove();
    throttledToast(PLAY_MSG);
  }

  function killVideoPlayers() {
    let iframes;
    try {
      iframes = document.querySelectorAll('iframe');
    } catch (_) {
      return;
    }
    for (const f of iframes) {
      if (f.dataset.cgKilled) continue;
      const src = f.getAttribute('src') || f.getAttribute('data-src') || '';
      if (src && BLOCKED_IFRAME_SRC.some((re) => re.test(src))) neutralizePlayer(f);
    }
    // Any <video> element in the Slides app is an inserted media player
    // (YouTube or Drive) — there is no other use for one here.
    let videos;
    try {
      videos = document.querySelectorAll('video');
    } catch (_) {
      return;
    }
    for (const v of videos) neutralizePlayer(v);
  }

  /* ================================================================
   * 6. Notice toast
   * ================================================================ */

  let toastEl = null;
  let toastTimer = 0;
  let lastPlayToast = 0;

  function toast(msg) {
    try {
      if (!toastEl || !toastEl.isConnected) {
        toastEl = document.createElement('div');
        toastEl.className = 'cg-toast';
        (document.documentElement || document.body).appendChild(toastEl);
      }
      toastEl.textContent = msg;
      toastEl.classList.add('cg-toast-show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        if (toastEl) toastEl.classList.remove('cg-toast-show');
      }, 3200);
    } catch (_) {}
  }

  function throttledToast(msg) {
    const now = Date.now();
    if (now - lastPlayToast < 8000) return;
    lastPlayToast = now;
    toast(msg);
  }

  /* ================================================================
   * 7. Scan engine — MutationObserver + low-frequency sweep
   * ================================================================
   * Menus and dialogs are created lazily and torn down when closed, so
   * the observer coalesces bursts of DOM changes into one scan per frame.
   * A 1 Hz sweep catches anything a burst-specific gate might miss
   * (e.g. a player whose src was set after insertion).
   */

  function scan() {
    try {
      hideVideoMenuItems();
      killVideoDialogs();
      killVideoPlayers();
    } catch (_) {}
  }

  let scanQueued = false;
  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      scan();
    });
  }

  const MATTER_SEL =
    'iframe,video,[role="menu"],[role="menuitem"],[role="dialog"],[class*="modal-dialog"]';

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type !== 'childList') continue;
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === 'IFRAME' || n.tagName === 'VIDEO') { queueScan(); return; }
        const role = n.getAttribute && n.getAttribute('role');
        if (role === 'menu' || role === 'menuitem' || role === 'dialog') { queueScan(); return; }
        if (n.querySelector && n.querySelector(MATTER_SEL)) { queueScan(); return; }
      }
    }
  });

  /* ================================================================
   * 8. Backup click interceptor (in case a menu item slips through)
   * ================================================================ */

  document.addEventListener(
    'click',
    (e) => {
      try {
        let el = e.target;
        for (let depth = 0; el && el.nodeType === 1 && depth < 10; depth++, el = el.parentElement) {
          const role = el.getAttribute && el.getAttribute('role');
          if (role === 'menuitem' || role === 'menuitemcheckbox' || role === 'menuitemradio') {
            if (isVideoMenuItem(accessibleName(el))) {
              e.preventDefault();
              e.stopImmediatePropagation();
              toast(MENU_MSG);
            }
            return; // reached a menu item — stop walking
          }
        }
      } catch (_) {}
    },
    true
  );

  /* ================================================================
   * 9. Boot
   * ================================================================ */

  try {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch (_) {}

  scan(); // in case anything beat us to the DOM
  setInterval(scan, 1000); // low-frequency safety sweep
})();
