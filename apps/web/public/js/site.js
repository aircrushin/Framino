(() => {
  'use strict';

  const SESSION_KEY = 'framino_anon_session_v1';
  const UTM_STORAGE_NAME = 'framino_utm_v1';
  const LANG_COOKIE_NAME = 'framino_lang';

  const DEFAULT_I18N = {
    copied: 'Copied',
    copyFailed: 'Copy failed',
    play: 'Play',
    pause: 'Pause',
    shownCount: '{visible} of {total} components shown',
    checkoutNeedEmail: 'Enter the email address that should hold your Launch Kit license.',
    checkoutCreating: 'Creating idempotent checkout session...',
    checkoutUnavailable: 'Checkout is currently unavailable.',
    checkoutNetworkError: 'Network error while creating checkout session. Please retry.',
    simSending: 'Sending {action} webhook simulation...',
    simRejected: 'Webhook rejected.',
    simPaidSuccess: 'Signed webhook verified (order {orderId}, license {licenseId}). Redirecting to /account...',
    simProcessed: 'Webhook processed: order status is now "{orderStatus}", entitlement status is "{entitlementStatus}".',
    simNetworkError: 'Failed to reach local webhook test endpoint.',
    authCreating: 'Creating verification code...',
    authStartFailed: 'Could not start verification.',
    authTestCode: 'Test mode verification code for {email}: {code} (expires in {seconds}s).',
    authCodeIssued: 'Verification code issued for {email}. Enter the 6-digit code below.',
    authRequestNetworkError: 'Network error requesting verification code.',
    authVerifying: 'Verifying code...',
    authInvalidCode: 'Invalid or expired code.',
    authVerifyNetworkError: 'Network error verifying code.',
    logoutFailed: 'Sign-out did not reach the server. Retry to end this session.',
    downloadIssuing: 'Issuing short-lived signed download link for {sku} v{version}...',
    downloadUnavailable: 'Private package is currently unavailable.',
    downloadReady: 'Signed download link ready (expires at {expiresAt}). Starting download...',
    downloadNetworkError: 'Failed to request signed download grant.',
  };

  const I18N = (() => {
    try {
      const el = document.getElementById('framino-i18n');
      if (!el || !el.textContent) return DEFAULT_I18N;
      const parsed = JSON.parse(el.textContent);
      if (parsed && typeof parsed === 'object') return { ...DEFAULT_I18N, ...parsed };
    } catch {
      // Fall back to default English strings.
    }
    return DEFAULT_I18N;
  })();

  function fmt(template, params) {
    return String(template || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) =>
      params && Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : `{${key}}`
    );
  }

  function persistLangCookie(lang) {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${LANG_COOKIE_NAME}=${encodeURIComponent(lang)}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
  }

  function getSessionId() {
    try {
      let id = window.sessionStorage.getItem(SESSION_KEY);
      if (!id) {
        id = 'sess_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        window.sessionStorage.setItem(SESSION_KEY, id);
      }
      return id;
    } catch {
      return 'sess_ephemeral';
    }
  }

  function captureAndReadUtm() {
    const params = new URLSearchParams(window.location.search);
    const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref'];
    const incoming = {};
    let hasIncoming = false;
    for (const key of keys) {
      const val = params.get(key);
      if (val) {
        incoming[key] = val.slice(0, 64);
        hasIncoming = true;
      }
    }
    try {
      if (hasIncoming) {
        window.sessionStorage.setItem(UTM_STORAGE_NAME, JSON.stringify(incoming));
        return { utm: incoming, isNewLanding: true };
      }
      const stored = window.sessionStorage.getItem(UTM_STORAGE_NAME);
      return { utm: stored ? JSON.parse(stored) : {}, isNewLanding: false };
    } catch {
      return { utm: incoming, isNewLanding: hasIncoming };
    }
  }

  function trackEvent(event, label = '') {
    try {
      const { utm } = captureAndReadUtm();
      const payload = JSON.stringify({
        event,
        path: window.location.pathname,
        sessionId: getSessionId(),
        label,
        utm,
      });
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/analytics/event', blob);
      } else {
        fetch('/api/analytics/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {
      // Ignore client analytics failures silently.
    }
  }

  // Initial page view & UTM attribution
  const utmState = captureAndReadUtm();
  trackEvent('page_view', document.title.slice(0, 60));
  if (utmState.isNewLanding) {
    trackEvent('utm_landing', utmState.utm.utm_source || utmState.utm.ref || 'direct');
  }
  if (window.location.pathname === '/pricing') {
    trackEvent('pricing_view', 'launch-kit');
  }

  // Progressive enhancement for language switcher (preserves live query params & hash + writes cookie)
  document.addEventListener('click', (e) => {
    const link = e.target instanceof Element ? e.target.closest('[data-lang-option]') : null;
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const lang = link.getAttribute('data-lang-option');
    if (!lang) return;
    e.preventDefault();
    persistLangCookie(lang);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('lang', lang);
    window.location.assign(nextUrl.toString());
  });

  // Mobile navigation drawer
  const navToggle = document.querySelector('[data-nav-toggle]');
  const mobileDrawer = document.querySelector('[data-mobile-drawer]');
  if (navToggle && mobileDrawer) {
    navToggle.addEventListener('click', () => {
      const open = mobileDrawer.classList.toggle('is-open');
      navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // Copy buttons
  document.addEventListener('click', async (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-copy-text]') : null;
    if (!btn) return;
    const text = btn.getAttribute('data-copy-text') || '';
    const trackName = btn.getAttribute('data-track') || '';
    const trackLabel = btn.getAttribute('data-track-label') || '';
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.select();
        copied = document.execCommand('copy');
      } finally {
        ta.remove();
      }
    }
    const original = btn.getAttribute('data-copy-label') || btn.textContent || 'Copy';
    btn.setAttribute('data-copy-label', original);
    btn.textContent = copied ? I18N.copied : I18N.copyFailed;
    if (copied && trackName) trackEvent(trackName, trackLabel);
    window.setTimeout(() => {
      btn.textContent = original;
    }, 1800);
  });

  // Track genuine video playback
  document.querySelectorAll('video').forEach((video) => {
    let tracked = false;
    video.addEventListener('play', () => {
      if (!tracked) {
        tracked = true;
        trackEvent('video_play', video.getAttribute('data-video-id') || 'showcase');
      }
    });
  });

  // Homepage Cinema Screening Stage (16:9 & 9:16 switcher + scene scrubber)
  document.querySelectorAll('[data-screening-stage]').forEach((stage) => {
    const video = stage.querySelector('video');
    const frame = stage.querySelector('[data-video-frame]');
    const metaEl = stage.querySelector('[data-screening-meta]');
    const cmdEl = stage.querySelector('[data-screening-cmd]');
    const copyBtn = stage.querySelector('[data-screening-copy]');
    const ratioButtons = Array.from(stage.querySelectorAll('[data-ratio-option]'));
    const chapterButtons = Array.from(stage.querySelectorAll('[data-chapter-time]'));
    if (!video || !frame) return;

    function selectRatio(btn) {
      const src = btn.getAttribute('data-src') || '';
      const poster = btn.getAttribute('data-poster') || '';
      const ratio = btn.getAttribute('data-ratio-option') || '16:9';
      const meta = btn.getAttribute('data-meta') || '';
      const cmd = btn.getAttribute('data-cmd') || '';
      const vidId = btn.getAttribute('data-video-id') || 'showcase';

      ratioButtons.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      frame.classList.toggle('is-vertical', ratio === '9:16');
      if (metaEl) metaEl.textContent = meta;
      if (cmdEl) cmdEl.textContent = cmd;
      if (copyBtn) copyBtn.setAttribute('data-copy-text', cmd);

      if (video.getAttribute('src') !== src) {
        const wasPlaying = !video.paused;
        video.setAttribute('poster', poster);
        video.setAttribute('src', src);
        video.setAttribute('data-video-id', vidId);
        video.load();
        if (wasPlaying) video.play().catch(() => {});
      }
    }

    ratioButtons.forEach((btn) => {
      btn.addEventListener('click', () => selectRatio(btn));
    });

    chapterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = Number(btn.getAttribute('data-chapter-time') || 0);
        if (Number.isFinite(t)) {
          video.currentTime = t;
          chapterButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        }
      });
    });

    video.addEventListener('timeupdate', () => {
      const now = video.currentTime;
      let active = chapterButtons[0];
      for (const btn of chapterButtons) {
        const t = Number(btn.getAttribute('data-chapter-time') || 0);
        if (now >= t - 0.05) active = btn;
      }
      chapterButtons.forEach((b) => b.classList.toggle('is-active', b === active));
    });
  });

  // Deterministic Motion Component Preview Workbench (Home & /skills/[slug])
  document.querySelectorAll('[data-component-workbench]').forEach((root) => {
    const iframe = root.querySelector('iframe[data-preview-frame]');
    const shell = root.querySelector('[data-preview-shell]');
    const range = root.querySelector('input[data-preview-scrubber]');
    const timeLabel = root.querySelector('[data-preview-time]');
    const playBtn = root.querySelector('[data-preview-play]');
    const ratioButtons = Array.from(root.querySelectorAll('[data-preview-ratio]'));
    const selectorButtons = Array.from(root.querySelectorAll('[data-select-component]'));
    const propInputs = Array.from(root.querySelectorAll('[data-prop-input]'));
    if (!iframe) return;

    let slug = root.getAttribute('data-component-slug') || 'title-reveal';
    let duration = Number(root.getAttribute('data-component-duration') || 4);
    let ratio = '16:9';
    let playing = false;
    let currentTime = Math.min(1.6, duration * 0.45);
    let rafId = 0;
    let lastTs = 0;

    function applyFrame(t) {
      currentTime = Math.max(0, Math.min(duration, t));
      if (range) {
        range.max = String(duration);
        range.value = currentTime.toFixed(2);
      }
      if (timeLabel) {
        timeLabel.textContent = `${currentTime.toFixed(2)}s / ${duration.toFixed(1)}s`;
      }
      try {
        const win = iframe.contentWindow;
        if (win && win.film && typeof win.film.frame === 'function') {
          win.film.frame(currentTime);
        }
      } catch {
        // Cross-origin or iframe still loading.
      }
    }

    function buildPreviewUrl() {
      const url = new URL(`/api/skills/${encodeURIComponent(slug)}/preview`, window.location.origin);
      url.searchParams.set('ratio', ratio);
      url.searchParams.set('duration', String(duration));
      for (const input of propInputs) {
        const name = input.getAttribute('data-prop-input');
        if (!name) continue;
        const type = input.getAttribute('type') || 'text';
        const val = input.value;
        if (type === 'number' || type === 'color') {
          if (val !== '') url.searchParams.set(`prop_${name}`, val);
        } else {
          url.searchParams.set(`prop_${name}`, val);
        }
      }
      return url.toString();
    }

    function reloadIframe() {
      if (shell) shell.classList.toggle('is-vertical', ratio === '9:16');
      iframe.setAttribute('src', buildPreviewUrl());
    }

    iframe.addEventListener('load', () => {
      applyFrame(currentTime);
    });
    applyFrame(currentTime);

    function tick(ts) {
      if (!playing) return;
      if (!lastTs) lastTs = ts;
      const dt = (ts - lastTs) / 1000;
      lastTs = ts;
      let next = currentTime + dt;
      if (next > duration) next = 0;
      applyFrame(next);
      rafId = window.requestAnimationFrame(tick);
    }

    if (playBtn) {
      playBtn.addEventListener('click', () => {
        playing = !playing;
        playBtn.textContent = playing ? I18N.pause : I18N.play;
        if (playing) {
          lastTs = 0;
          trackEvent('skill_preview', slug);
          rafId = window.requestAnimationFrame(tick);
        } else if (rafId) {
          window.cancelAnimationFrame(rafId);
        }
      });
    }

    if (range) {
      range.addEventListener('input', () => {
        playing = false;
        if (playBtn) playBtn.textContent = I18N.play;
        applyFrame(Number(range.value));
      });
    }

    ratioButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        ratio = btn.getAttribute('data-preview-ratio') || '16:9';
        ratioButtons.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        reloadIframe();
      });
    });

    selectorButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        slug = btn.getAttribute('data-select-component') || slug;
        duration = Number(btn.getAttribute('data-component-duration') || 4);
        currentTime = Math.min(1.6, duration * 0.45);
        selectorButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        const detailLink = root.querySelector('[data-preview-detail-link]');
        if (detailLink) detailLink.setAttribute('href', `/skills/${encodeURIComponent(slug)}`);
        trackEvent('skill_preview', slug);
        reloadIframe();
      });
    });

    let propTimer = 0;
    propInputs.forEach((input) => {
      input.addEventListener('input', () => {
        window.clearTimeout(propTimer);
        propTimer = window.setTimeout(() => {
          reloadIframe();
        }, 220);
      });
    });
  });

  // Skills Catalog client-side filtering (progressive enhancement over SSR query params)
  const catalogRoot = document.querySelector('[data-skills-catalog]');
  if (catalogRoot) {
    const searchInput = catalogRoot.querySelector('[data-catalog-search]');
    const categoryButtons = Array.from(catalogRoot.querySelectorAll('[data-filter-category]'));
    const accessButtons = Array.from(catalogRoot.querySelectorAll('[data-filter-access]'));
    const rows = Array.from(catalogRoot.querySelectorAll('[data-catalog-row]'));
    const countEl = catalogRoot.querySelector('[data-catalog-count]');

    let activeCategory = catalogRoot.getAttribute('data-initial-category') || 'all';
    let activeAccess = catalogRoot.getAttribute('data-initial-access') || 'all';

    function applyFilter() {
      const q = (searchInput ? searchInput.value : '').trim().toLowerCase();
      let visible = 0;
      for (const row of rows) {
        const cat = row.getAttribute('data-category') || '';
        const acc = row.getAttribute('data-access') || '';
        const hay = row.getAttribute('data-search') || '';
        const okCat = activeCategory === 'all' || cat === activeCategory;
        const okAcc = activeAccess === 'all' || acc === activeAccess;
        const okQ = !q || hay.includes(q);
        const show = okCat && okAcc && okQ;
        row.hidden = !show;
        if (show) visible++;
      }
      if (countEl) countEl.textContent = fmt(I18N.shownCount, { visible, total: rows.length });

      const nextUrl = new URL(window.location.href);
      if (activeCategory !== 'all') nextUrl.searchParams.set('category', activeCategory);
      else nextUrl.searchParams.delete('category');
      if (activeAccess !== 'all') nextUrl.searchParams.set('access', activeAccess);
      else nextUrl.searchParams.delete('access');
      if (q) nextUrl.searchParams.set('q', q);
      else nextUrl.searchParams.delete('q');
      window.history.replaceState({}, '', nextUrl.toString());
    }

    categoryButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-filter-category') || 'all';
        categoryButtons.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        applyFilter();
      });
    });

    accessButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeAccess = btn.getAttribute('data-filter-access') || 'all';
        accessButtons.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        applyFilter();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', applyFilter);
    }
  }

  // Pricing checkout form
  const checkoutForm = document.querySelector('[data-checkout-form]');
  if (checkoutForm) {
    const emailInput = checkoutForm.querySelector('input[name="email"]');
    const submitBtn = checkoutForm.querySelector('button[type="submit"]');
    const statusBox = checkoutForm.querySelector('[data-checkout-status]');
    let idemKey = 'idem_' + Math.random().toString(36).slice(2) + Date.now().toString(36);

    checkoutForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!emailInput || !submitBtn || !statusBox) return;
      const email = emailInput.value.trim();
      if (!email) {
        statusBox.hidden = false;
        statusBox.className = 'notice-box is-danger';
        statusBox.textContent = I18N.checkoutNeedEmail;
        return;
      }
      submitBtn.disabled = true;
      statusBox.hidden = false;
      statusBox.className = 'notice-box';
      statusBox.textContent = I18N.checkoutCreating;
      trackEvent('checkout_start', 'launch-kit');
      try {
        const res = await fetch('/api/checkout/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sku: 'launch-kit',
            email,
            idempotencyKey: idemKey,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          statusBox.className = 'notice-box is-warn';
          statusBox.textContent = data.error || I18N.checkoutUnavailable;
          submitBtn.disabled = false;
          idemKey = 'idem_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
          return;
        }
        window.location.assign(data.checkoutUrl);
      } catch {
        statusBox.className = 'notice-box is-danger';
        statusBox.textContent = I18N.checkoutNetworkError;
        submitBtn.disabled = false;
      }
    });
  }

  // Test checkout simulator (/checkout/test)
  const testCheckoutRoot = document.querySelector('[data-test-checkout]');
  if (testCheckoutRoot) {
    const orderId = testCheckoutRoot.getAttribute('data-order-id') || '';
    const outBox = testCheckoutRoot.querySelector('[data-sim-output]');

    testCheckoutRoot.querySelectorAll('[data-sim-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.getAttribute('data-sim-action') || 'paid';
        if (outBox) {
          outBox.hidden = false;
          outBox.className = 'notice-box';
          outBox.textContent = fmt(I18N.simSending, { action });
        }
        try {
          const res = await fetch('/api/checkout/test/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId, action }),
          });
          const data = await res.json();
          if (!res.ok) {
            if (outBox) {
              outBox.className = 'notice-box is-danger';
              outBox.textContent = `HTTP ${res.status}: ${data.error || I18N.simRejected}`;
            }
            return;
          }
          if (action === 'paid') {
            if (outBox) {
              outBox.className = 'notice-box is-mint';
              outBox.textContent = fmt(I18N.simPaidSuccess, {
                orderId: data.order?.id || '',
                licenseId: data.entitlement?.licenseId || '',
              });
            }
            window.setTimeout(() => {
              window.location.assign(`/account?checkout=success&order=${encodeURIComponent(orderId)}&email=${encodeURIComponent(data.order?.buyerEmail || '')}`);
            }, 900);
          } else {
            if (outBox) {
              outBox.className = 'notice-box is-warn';
              outBox.textContent = fmt(I18N.simProcessed, {
                orderStatus: data.order?.status || '',
                entitlementStatus: data.entitlement?.status || 'none',
              });
            }
          }
        } catch {
          if (outBox) {
            outBox.className = 'notice-box is-danger';
            outBox.textContent = I18N.simNetworkError;
          }
        }
      });
    });
  }

  // Account portal (passwordless verification, entitlements, signed private downloads)
  const accountRoot = document.querySelector('[data-account-portal]');
  if (accountRoot) {
    const requestForm = accountRoot.querySelector('[data-auth-request-form]');
    const verifyForm = accountRoot.querySelector('[data-auth-verify-form]');
    const authStatus = accountRoot.querySelector('[data-auth-status]');
    const challengeInput = accountRoot.querySelector('input[name="challengeId"]');
    const logoutBtn = accountRoot.querySelector('[data-logout-btn]');
    const downloadStatus = accountRoot.querySelector('[data-download-status]');

    if (requestForm && verifyForm && authStatus) {
      requestForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const emailField = requestForm.querySelector('input[name="email"]');
        const email = emailField ? emailField.value.trim() : '';
        authStatus.hidden = false;
        authStatus.className = 'notice-box';
        authStatus.textContent = I18N.authCreating;
        try {
          const res = await fetch('/api/auth/request-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          });
          const data = await res.json();
          if (!res.ok) {
            authStatus.className = 'notice-box is-danger';
            authStatus.textContent = data.error || I18N.authStartFailed;
            return;
          }
          if (challengeInput) challengeInput.value = data.challengeId;
          verifyForm.hidden = false;
          authStatus.className = 'notice-box is-mint';
          if (data.devPreviewCode) {
            authStatus.textContent = fmt(I18N.authTestCode, {
              email: data.email,
              code: data.devPreviewCode,
              seconds: data.expiresInSeconds,
            });
            const codeField = verifyForm.querySelector('input[name="code"]');
            if (codeField) codeField.value = data.devPreviewCode;
          } else {
            authStatus.textContent = fmt(I18N.authCodeIssued, { email: data.email });
          }
        } catch {
          authStatus.className = 'notice-box is-danger';
          authStatus.textContent = I18N.authRequestNetworkError;
        }
      });

      verifyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const codeField = verifyForm.querySelector('input[name="code"]');
        const challengeId = challengeInput ? challengeInput.value : '';
        const code = codeField ? codeField.value.trim() : '';
        authStatus.hidden = false;
        authStatus.className = 'notice-box';
        authStatus.textContent = I18N.authVerifying;
        try {
          const res = await fetch('/api/auth/verify-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ challengeId, code }),
          });
          const data = await res.json();
          if (!res.ok) {
            authStatus.className = 'notice-box is-danger';
            authStatus.textContent = data.error || I18N.authInvalidCode;
            return;
          }
          window.location.reload();
        } catch {
          authStatus.className = 'notice-box is-danger';
          authStatus.textContent = I18N.authVerifyNetworkError;
        }
      });
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        const status = accountRoot.querySelector('[data-auth-status]') || accountRoot.querySelector('[data-download-status]');
        try {
          const res = await fetch('/api/auth/logout', { method: 'POST' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          window.location.reload();
        } catch {
          if (status) {
            status.hidden = false;
            status.className = 'notice-box is-danger';
            status.textContent = I18N.logoutFailed;
          }
        }
      });
    }

    accountRoot.querySelectorAll('[data-request-download]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sku = btn.getAttribute('data-sku') || 'launch-kit';
        const version = btn.getAttribute('data-version') || '1.0.0';
        if (downloadStatus) {
          downloadStatus.hidden = false;
          downloadStatus.className = 'notice-box';
          downloadStatus.textContent = fmt(I18N.downloadIssuing, { sku, version });
        }
        try {
          const res = await fetch('/api/distribution/grants', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sku, version }),
          });
          const data = await res.json();
          if (!res.ok) {
            if (downloadStatus) {
              downloadStatus.className = 'notice-box is-warn';
              downloadStatus.textContent = data.error || I18N.downloadUnavailable;
            }
            return;
          }
          trackEvent('account_download', `${sku}@${version}`);
          if (downloadStatus) {
            downloadStatus.className = 'notice-box is-mint';
            downloadStatus.textContent = fmt(I18N.downloadReady, { expiresAt: data.expiresAt });
          }
          window.location.assign(data.downloadUrl);
        } catch {
          if (downloadStatus) {
            downloadStatus.className = 'notice-box is-danger';
            downloadStatus.textContent = I18N.downloadNetworkError;
          }
        }
      });
    });
  }
})();
