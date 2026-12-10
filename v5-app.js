/**
 * PaderBowler v5 — SPA Shell Controller
 * Verbindet Variante-A-Kopfzeile, Modus-Umschaltung (Training | Liga),
 * Links-Rechts-Navigation, Theme-Engine, Cloud-Sync und In-App Modals.
 */
(function (global) {
  'use strict';

  const appShellState = {
    mode: 'training', // Q6=C: Fester Start auf Training
    pageIdxByMode: { training: 0, liga: 0 },
    appState: null,
    activeModalCfg: null
  };

  let toastTimer = null;

  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const getActiveModule = () => (appShellState.mode === 'liga' ? global.V5Liga : global.V5Training);
  const getPages = () => (getActiveModule()?.PAGES || []);
  const getPageIdx = () => {
    const pages = getPages();
    const raw = appShellState.pageIdxByMode[appShellState.mode] || 0;
    return Math.max(0, Math.min(pages.length - 1, raw));
  };

  const refreshStateFromStorage = () => {
    try {
      appShellState.appState = typeof global.getAppState === 'function'
        ? global.getAppState()
        : JSON.parse(JSON.stringify(global.defaultInitialAppState || {}));
    } catch (err) {
      console.error('Fehler beim Laden des App-Status:', err);
      appShellState.appState = { teams: [], players: [], seasons: [], centers: [], trainingDays: [] };
    }
  };

  const initV5Theme = () => {
    const saved = localStorage.getItem('paderbowler_theme');
    const theme = (saved === 'light' || saved === 'dark') ? saved : 'dark';
    if (typeof global.applyTheme === 'function') global.applyTheme(theme);
    else document.documentElement.setAttribute('data-theme', theme);
  };

  const toggleV5Theme = () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    localStorage.setItem('paderbowler_theme', next);
    if (typeof global.applyTheme === 'function') global.applyTheme(next);
    else document.documentElement.setAttribute('data-theme', next);
    renderShell();
  };

  const showToast = (msg) => {
    const el = document.getElementById('v5-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  };

  const closeModal = () => {
    appShellState.activeModalCfg = null;
    const ov = document.getElementById('v5-modal-overlay');
    if (ov) ov.classList.remove('open');
  };

  const openModal = (cfg) => {
    appShellState.activeModalCfg = cfg || {};
    const ov = document.getElementById('v5-modal-overlay');
    const titleEl = document.getElementById('v5-modal-title');
    const bodyEl = document.getElementById('v5-modal-body');
    const footEl = document.getElementById('v5-modal-footer');
    const okBtn = document.getElementById('v5-modal-confirm');
    if (!ov || !titleEl || !bodyEl || !okBtn) return;

    titleEl.textContent = cfg.title || '';
    bodyEl.innerHTML = cfg.bodyHtml || '';
    if (footEl) footEl.style.display = cfg.hideFooter ? 'none' : 'flex';
    okBtn.textContent = cfg.confirmText || 'OK';
    okBtn.className = `pb-btn ${cfg.danger ? 'danger' : 'primary'}`;
    ov.classList.add('open');
  };

  const jumpToPage = (mode, pageId) => {
    if (mode === 'training' || mode === 'liga') appShellState.mode = mode;
    const pages = getPages();
    const idx = pages.findIndex(p => p.id === pageId);
    if (idx >= 0) appShellState.pageIdxByMode[appShellState.mode] = idx;
    renderShell();
    global.scrollTo({ top: 0, behavior: 'instant' });
  };

  const renderHeader = () => {
    const pages = getPages();
    const idx = getPageIdx();
    const curPage = pages[idx] || { id: '', title: '' };
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const user = typeof global.getLoggedInTrainingPlayer === 'function'
      ? global.getLoggedInTrainingPlayer(appShellState.appState)
      : null;

    const themeBtn = document.getElementById('v5-theme-pill');
    if (themeBtn) themeBtn.textContent = isDark ? '🌙 Dark' : '☀️ Hell';

    const userBtn = document.getElementById('v5-user-pill');
    if (userBtn) {
      userBtn.textContent = user ? `👤 ${user.name}` : '👤 Anmelden';
      userBtn.className = `meta-pill ${user ? 'ok' : ''}`;
    }

    document.querySelectorAll('[data-mode-btn]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mode-btn') === appShellState.mode);
    });

    const titleEl = document.getElementById('v5-hdr-title');
    if (titleEl) titleEl.textContent = curPage.title;

    const dotsEl = document.getElementById('v5-hdr-dots');
    if (dotsEl) {
      dotsEl.innerHTML = pages.map((p, i) => `
        <button type="button" class="dot-ind ${i === idx ? 'active' : ''}" data-sact="set-page" data-idx="${i}" title="${esc(p.title)}"></button>
      `).join('');
    }

    const pillsEl = document.getElementById('v5-hdr-pills');
    if (pillsEl) {
      pillsEl.innerHTML = pages.map((p, i) => `
        <button type="button" class="nav-pill-btn ${i === idx ? 'active' : ''}" data-sact="set-page" data-idx="${i}">${esc(p.title)}</button>
      `).join('');
    }

    const ctxSlot = document.getElementById('v5-hdr-context');
    if (ctxSlot) {
      ctxSlot.innerHTML = (appShellState.mode === 'liga' && global.V5Liga?.renderContextRow)
        ? global.V5Liga.renderContextRow(appShellState.appState, curPage.id)
        : '';
    }
  };

  const renderShell = () => {
    if (!appShellState.appState) refreshStateFromStorage();
    renderHeader();

    const pages = getPages();
    const curPage = pages[getPageIdx()] || { id: '' };
    const mod = getActiveModule();
    const contentEl = document.getElementById('spa-content');
    if (contentEl && mod) {
      contentEl.innerHTML = mod.render(curPage.id, appShellState.appState);
      if (typeof mod.afterRender === 'function') {
        mod.afterRender(curPage.id, appShellState.appState);
      }
    }
  };

  const ctxObj = () => ({
    appState: appShellState.appState,
    refresh: renderShell,
    openModal,
    closeModal,
    showToast,
    jumpToPage
  });

  const bindGlobalEvents = () => {
    const header = document.getElementById('v5-header');
    const content = document.getElementById('spa-content');
    const modalOv = document.getElementById('v5-modal-overlay');

    if (header) {
      header.addEventListener('click', (e) => {
        const modeBtn = e.target.closest('[data-mode-btn]');
        if (modeBtn) {
          appShellState.mode = modeBtn.getAttribute('data-mode-btn') === 'liga' ? 'liga' : 'training';
          renderShell();
          global.scrollTo({ top: 0, behavior: 'instant' });
          return;
        }
        const sAct = e.target.closest('[data-sact]');
        if (sAct) {
          const act = sAct.getAttribute('data-sact');
          if (act === 'step-page') {
            const pages = getPages();
            const d = Number(sAct.getAttribute('data-delta')) || 0;
            appShellState.pageIdxByMode[appShellState.mode] = (getPageIdx() + d + pages.length) % pages.length;
            renderShell();
            global.scrollTo({ top: 0, behavior: 'instant' });
          } else if (act === 'set-page') {
            appShellState.pageIdxByMode[appShellState.mode] = Number(sAct.getAttribute('data-idx')) || 0;
            renderShell();
            global.scrollTo({ top: 0, behavior: 'instant' });
          } else if (act === 'toggle-theme') {
            toggleV5Theme();
          } else if (act === 'cloud-modal') {
            if (typeof global.openCloudSyncModal === 'function') global.openCloudSyncModal();
          } else if (act === 'user-pill') {
            const user = typeof global.getLoggedInTrainingPlayer === 'function'
              ? global.getLoggedInTrainingPlayer(appShellState.appState)
              : null;
            if (!user) {
              appShellState.mode = 'training';
              global.V5Training?.resetLoginView?.();
              renderShell();
              return;
            }
            openModal({
              title: 'Abmelden / Spieler wechseln',
              bodyHtml: `<p class="pb-muted">Du bist aktuell als <strong>${esc(user.name)}</strong> angemeldet. Möchtest du dich abmelden oder den Spieler wechseln?</p>`,
              confirmText: 'Abmelden',
              onConfirm: () => {
                if (typeof global.logoutTrainingPlayer === 'function') global.logoutTrainingPlayer();
                global.V5Training?.resetLoginView?.();
                appShellState.mode = 'training';
                closeModal();
                showToast('Abgemeldet');
                renderShell();
              }
            });
          }
          return;
        }
        const lEl = e.target.closest('[data-lact]');
        if (lEl && global.V5Liga?.handleAction) global.V5Liga.handleAction(lEl, ctxObj());
      });

      header.addEventListener('change', (e) => {
        if (e.target.hasAttribute('data-lact') && global.V5Liga?.handleChange) {
          global.V5Liga.handleChange(e.target, ctxObj());
        }
      });
    }

    if (content) {
      content.addEventListener('click', (e) => {
        const tEl = e.target.closest('[data-tact]');
        if (tEl && global.V5Training?.handleAction?.(tEl, ctxObj())) return;
        const lEl = e.target.closest('[data-lact]');
        if (lEl && global.V5Liga?.handleAction?.(lEl, ctxObj())) return;
      });
      content.addEventListener('input', (e) => {
        global.V5Training?.handleInput?.(e.target, ctxObj());
      });
      content.addEventListener('change', (e) => {
        if (e.target.hasAttribute('data-tact') && global.V5Training?.handleChange?.(e.target, ctxObj())) return;
        if (e.target.hasAttribute('data-lact') && global.V5Liga?.handleChange?.(e.target, ctxObj())) return;
      });
      content.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.id === 'v5-login-pw') {
          e.preventDefault();
          const fakeBtn = document.createElement('button');
          fakeBtn.setAttribute('data-tact', 'submit-login');
          global.V5Training?.handleAction?.(fakeBtn, ctxObj());
        }
      });
    }

    if (modalOv) {
      modalOv.addEventListener('click', (e) => {
        if (e.target === modalOv || e.target.closest('[data-mclose]')) {
          closeModal();
          return;
        }
        if (e.target.closest('#v5-modal-confirm')) {
          appShellState.activeModalCfg?.onConfirm?.();
          return;
        }
        const lEl = e.target.closest('[data-lact]');
        if (lEl && global.V5Liga?.handleAction) global.V5Liga.handleAction(lEl, ctxObj());
      });
      modalOv.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
          e.preventDefault();
          appShellState.activeModalCfg?.onConfirm?.();
        }
      });
    }

    global.addEventListener('paderbowler:cloud-sync', () => {
      refreshStateFromStorage();
      renderShell();
    });
  };

  const boot = () => {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    initV5Theme();
    refreshStateFromStorage();
    bindGlobalEvents();
    if (typeof global.initPaderbowlerCloudSync === 'function') {
      global.initPaderbowlerCloudSync();
    }
    renderShell();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
