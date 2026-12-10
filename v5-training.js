/**
 * PaderBowler v5 — Training SPA Module
 * Implementiert alle 6 Trainings-Seiten (Variante B Erfassen, Variante A Statistik/Historie/Rangliste/Vergleich/Ölbilder)
 * sowie das suchbare 68er-Chip-Login (Ticket 02).
 */
(function (global) {
  'use strict';

  const PAGES = [
    { id: 'record', title: 'Training erfassen' },
    { id: 'stats', title: 'Meine Statistik' },
    { id: 'history', title: 'Historie' },
    { id: 'club', title: 'Vereins-Rangliste' },
    { id: 'compare', title: 'Vergleich' },
    { id: 'oils', title: 'Ölbilder' }
  ];

  const CENTERS = [
    'PaderBowling (Heimatbahn)',
    'Elite Bowling Center Bielefeld',
    'Skyline Bowling Detmold',
    'Maxi Strike Hamm',
    'Bowltreff Münster',
    'Andere Anlage'
  ];

  const DRAFT_KEY_PREFIX = 'paderbowler_v5_training_draft_';

  const tState = {
    loginCandidateId: '',
    loginSearch: '',
    loginError: '',

    // Training erfassen (Variante B)
    activeDay: null, // { id, playerId, date, center, oilPattern, games: [] }
    summaryDay: null,
    setupExpanded: false,
    setupDate: new Date().toISOString().slice(0, 10),
    setupCenter: CENTERS[0],
    setupOil: 'Open',
    recMode: 'pindeck', // 'pindeck' | 'quick'
    quickScoreInput: '',
    frames: [],
    frameIdx: 1,  // 1..11 (11 = finished)
    rollIdx: 1,   // 1..3
    standingPins: [],
    editingCtx: null, // { dayId, gameIdx }

    // Filters & View State
    playerYear: '',   // resolved on demand to current/latest year
    playerOil: 'all',
    clubYear: '',
    clubOil: 'all',
    clubSortBy: 'average',
    historySortBy: 'date',
    selectedDayId: null,
    compareIdx: 0,
    selectedOilIdx: null
  };

  let playerFormChart = null;
  let playerOilChart = null;
  let playerStrikesChart = null;
  let playerSparesChart = null;
  let clubProgChart = null;
  let clubOilAvgChart = null;
  let clubOilRatesChart = null;

  const OIL_COLOR_PALETTE = ['#38b2ac', '#f6ad55', '#4299e1', '#f472b6', '#a78bfa', '#34d399', '#fb7185', '#fbbf24', '#60a5fa', '#2dd4bf', '#c084fc', '#fb923c'];
  const getOilColor = (name, idx = 0) => {
    const oils = getOilList();
    const pos = oils.findIndex(o => o.name === name);
    return OIL_COLOR_PALETTE[(pos >= 0 ? pos : idx) % OIL_COLOR_PALETTE.length];
  };

  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const getMembers = (appState) => {
    const raw = (appState && Array.isArray(appState.players) && appState.players.length)
      ? appState.players
      : (Array.isArray(global.CLUB_MEMBERS_WBU) ? global.CLUB_MEMBERS_WBU : []);
    const byId = new Map();
    raw.forEach(p => { if (p && p.id) byId.set(p.id, p); });
    if (Array.isArray(global.CLUB_MEMBERS_WBU)) {
      global.CLUB_MEMBERS_WBU.forEach(m => { if (m && m.id && !byId.has(m.id)) byId.set(m.id, m); });
    }
    return [...byId.values()].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
  };

  const getOilList = () => (Array.isArray(global.OIL_PATTERN_CATALOG) && global.OIL_PATTERN_CATALOG.length)
    ? global.OIL_PATTERN_CATALOG
    : (Array.isArray(global.OFFICIAL_OIL_PATTERNS) ? global.OFFICIAL_OIL_PATTERNS.map((n, i) => ({ id: `oil_${i}`, name: n, distance: '-', ratio: '-', volume: '-', image: null })) : [{ id: 'open', name: 'Open', distance: '-', ratio: '-', volume: '-', image: null }]);

  const ensureDefaultYears = (appState) => {
    const years = typeof global.getTrainingYears === 'function' ? global.getTrainingYears(appState) : [String(new Date().getFullYear())];
    const currentYr = String(new Date().getFullYear());
    const preferred = years.includes(currentYr) ? currentYr : (years[0] || currentYr);
    if (!tState.playerYear) tState.playerYear = preferred;
    if (!tState.clubYear) tState.clubYear = preferred;
    return years;
  };

  // =========================================================================
  // 10-FRAME BOWLING ENGINE
  // =========================================================================
  const createEmptyFrames = () => Array.from({ length: 10 }, (_, idx) => ({
    frameNumber: idx + 1,
    rolls: [],
    standingRoll1: [],
    standingRoll2: [],
    standingRoll3: [],
    score: null,
    isStrike: false,
    isSpare: false,
    isOpen: false
  }));

  if (!tState.frames.length) tState.frames = createEmptyFrames();

  const getEligiblePins = () => {
    if (tState.frameIdx > 10) return [];
    const f = tState.frames[tState.frameIdx - 1];
    if (!f) return [1,2,3,4,5,6,7,8,9,10];
    if (tState.frameIdx < 10) {
      if (tState.rollIdx === 1) return [1,2,3,4,5,6,7,8,9,10];
      return [...(f.standingRoll1 || f.standingRolls?.[0] || [])];
    }
    if (tState.rollIdx === 1) return [1,2,3,4,5,6,7,8,9,10];
    if (tState.rollIdx === 2) {
      return f.rolls[0] === 10
        ? [1,2,3,4,5,6,7,8,9,10]
        : [...(f.standingRoll1 || f.standingRolls?.[0] || [])];
    }
    if (f.rolls[0] === 10 && f.rolls[1] < 10) {
      return [...(f.standingRoll2 || f.standingRolls?.[1] || [])];
    }
    return [1,2,3,4,5,6,7,8,9,10];
  };

  const computeScoresForFrames = (frames) => {
    if (!Array.isArray(frames) || frames.length < 10) return 0;
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const f = frames[i];
      if (!f || !f.rolls || !f.rolls.length) {
        if (f) f.score = null;
        continue;
      }
      const r = f.rolls;
      if (i < 9) {
        if (f.isStrike || r[0] === 10) {
          const n1 = frames[i + 1]?.rolls?.[0];
          const n2 = (frames[i + 1]?.rolls?.[0] === 10 && i < 8)
            ? frames[i + 2]?.rolls?.[0]
            : frames[i + 1]?.rolls?.[1];
          if (n1 !== undefined && n2 !== undefined) {
            total += 10 + n1 + n2;
            f.score = total;
          } else f.score = null;
        } else if (f.isSpare || (r.length >= 2 && r[0] + r[1] === 10)) {
          const n1 = frames[i + 1]?.rolls?.[0];
          if (n1 !== undefined) {
            total += 10 + n1;
            f.score = total;
          } else f.score = null;
        } else {
          total += (r[0] || 0) + (r[1] || 0);
          f.score = total;
        }
      } else {
        total += r.reduce((a, b) => a + b, 0);
        f.score = total;
      }
    }
    for (let i = 9; i >= 0; i--) {
      if (frames[i]?.score !== null && frames[i]?.score !== undefined) return frames[i].score;
    }
    return frames.reduce((s, f) => s + (f.rolls || []).reduce((a, b) => a + b, 0), 0);
  };

  const computeMaxPossibleScore = (frames) => {
    if (!Array.isArray(frames) || frames.length < 10) return 300;
    const sim = frames.map((f, idx) => ({
      frameNumber: idx + 1,
      rolls: Array.isArray(f?.rolls) ? [...f.rolls] : [],
      isStrike: !!f?.isStrike,
      isSpare: !!f?.isSpare,
      score: null
    }));
    for (let i = 0; i < 9; i++) {
      const r = sim[i].rolls;
      if (!r.length) { sim[i].rolls = [10]; sim[i].isStrike = true; sim[i].isSpare = false; }
      else if (r.length === 1 && r[0] < 10) { sim[i].rolls = [r[0], 10 - r[0]]; sim[i].isSpare = true; }
    }
    const r10 = sim[9].rolls;
    if (!r10.length) { sim[9].rolls = [10, 10, 10]; sim[9].isStrike = true; }
    else if (r10.length === 1) {
      sim[9].rolls = r10[0] === 10 ? [10, 10, 10] : [r10[0], 10 - r10[0], 10];
    } else if (r10.length === 2) {
      if (r10[0] === 10 && r10[1] === 10) sim[9].rolls = [10, 10, 10];
      else if (r10[0] === 10 && r10[1] < 10) sim[9].rolls = [10, r10[1], 10 - r10[1]];
      else if (r10[0] < 10 && r10[0] + r10[1] === 10) sim[9].rolls = [r10[0], r10[1], 10];
    }
    return computeScoresForFrames(sim);
  };

  const formatFrameRolls = (f) => {
    const r = f?.rolls || [];
    const r1 = r[0] === undefined ? '' : (r[0] === 10 ? 'X' : (r[0] === 0 ? '-' : String(r[0])));
    let r2 = '';
    if (r[1] !== undefined) {
      const sp = f.frameNumber === 10 ? (r[0] < 10 && r[0] + r[1] === 10) : (f.isSpare || r[0] + r[1] === 10);
      r2 = sp ? '/' : (r[1] === 10 ? 'X' : (r[1] === 0 ? '-' : String(r[1])));
    }
    let r3 = '';
    if (r[2] !== undefined) {
      const sp3 = r[0] === 10 && r[1] < 10 && r[1] + r[2] === 10;
      r3 = sp3 ? '/' : (r[2] === 10 ? 'X' : (r[2] === 0 ? '-' : String(r[2])));
    }
    return { r1, r2, r3 };
  };

  const commitLiveRoll = () => {
    if (tState.frameIdx > 10) return;
    const f = tState.frames[tState.frameIdx - 1];
    const standing = [...tState.standingPins];
    if (tState.rollIdx === 1) f.standingRoll1 = [...standing];
    else if (tState.rollIdx === 2) f.standingRoll2 = [...standing];
    else f.standingRoll3 = [...standing];

    if (tState.frameIdx < 10) {
      if (tState.rollIdx === 1) {
        const down = 10 - standing.length;
        f.rolls.push(down);
        if (down === 10) {
          f.isStrike = true;
          tState.standingPins = [];
          tState.frameIdx += 1;
          tState.rollIdx = 1;
        } else {
          tState.standingPins = [];
          tState.rollIdx = 2;
        }
      } else {
        const leftBefore = 10 - (f.rolls[0] || 0);
        const down = Math.max(0, leftBefore - standing.length);
        f.rolls.push(down);
        if ((f.rolls[0] || 0) + down === 10) f.isSpare = true;
        else f.isOpen = true;
        tState.standingPins = [];
        tState.frameIdx += 1;
        tState.rollIdx = 1;
      }
    } else {
      if (tState.rollIdx === 1) {
        const down = 10 - standing.length;
        f.rolls.push(down);
        if (down === 10) f.isStrike = true;
        tState.standingPins = [];
        tState.rollIdx = 2;
      } else if (tState.rollIdx === 2) {
        if (f.rolls[0] === 10) {
          f.rolls.push(10 - standing.length);
          tState.standingPins = [];
          tState.rollIdx = 3;
        } else {
          const leftBefore = 10 - f.rolls[0];
          const down = Math.max(0, leftBefore - standing.length);
          f.rolls.push(down);
          if (f.rolls[0] + down === 10) {
            f.isSpare = true;
            tState.standingPins = [];
            tState.rollIdx = 3;
          } else {
            f.isOpen = true;
            tState.standingPins = [];
            tState.frameIdx = 11;
          }
        }
      } else {
        if (f.rolls[0] === 10 && f.rolls[1] < 10) {
          const leftBefore = 10 - f.rolls[1];
          f.rolls.push(Math.max(0, leftBefore - standing.length));
        } else {
          f.rolls.push(10 - standing.length);
        }
        tState.standingPins = [];
        tState.frameIdx = 11;
      }
    }
    computeScoresForFrames(tState.frames);
  };

  const undoLiveRoll = () => {
    const f = tState.frames[tState.frameIdx - 1];
    if (!f || tState.rollIdx === 1) return;
    if (tState.rollIdx === 2) {
      f.rolls.pop();
      tState.standingPins = [...(f.standingRoll1 || [])];
      f.standingRoll2 = [];
      tState.rollIdx = 1;
    } else if (tState.rollIdx === 3) {
      f.rolls.pop();
      tState.standingPins = [...(f.standingRoll2 || [])];
      f.standingRoll3 = [];
      tState.rollIdx = 2;
    }
    computeScoresForFrames(tState.frames);
  };

  const clearFrameToEdit = (fNum) => {
    for (let i = fNum - 1; i < 10; i++) {
      tState.frames[i] = {
        frameNumber: i + 1, rolls: [],
        standingRoll1: [], standingRoll2: [], standingRoll3: [],
        score: null, isStrike: false, isSpare: false, isOpen: false
      };
    }
    tState.frameIdx = fNum;
    tState.rollIdx = 1;
    tState.standingPins = [];
    computeScoresForFrames(tState.frames);
  };

  // =========================================================================
  // METRICS ENGINE (100% COMPATIBLE WITH v4)
  // =========================================================================
  const computeFrameStatsFromGames = (allGames) => {
    let detailedFrames = 0, strikes = 0, spares = 0, opens = 0, turkeys = 0, longestChain = 0;
    let p10Ch = 0, p10Hit = 0, p7Ch = 0, p7Hit = 0, spCh = 0, spHit = 0;

    (allGames || []).forEach(g => {
      if (!Array.isArray(g.frames)) return;
      let chain = 0;
      g.frames.forEach(f => {
        detailedFrames++;
        const r = f.rolls || [];
        if (f.frameNumber === 10) {
          if (r[0] === 10) {
            strikes++; chain++; longestChain = Math.max(longestChain, chain);
            if (chain >= 3 && chain % 3 === 0) turkeys++;
            if (r[1] === 10) {
              strikes++; chain++; longestChain = Math.max(longestChain, chain);
              if (chain >= 3 && chain % 3 === 0) turkeys++;
              if (r[2] === 10) {
                strikes++; chain++; longestChain = Math.max(longestChain, chain);
                if (chain >= 3 && chain % 3 === 0) turkeys++;
              } else chain = 0;
            } else {
              chain = 0;
              if (r[1] !== undefined && r[2] !== undefined) {
                if (r[1] + r[2] === 10) spares++;
                else opens++;
              }
            }
          } else {
            chain = 0;
            if (r.length >= 2 && r[0] + r[1] === 10) {
              spares++;
              if (r[2] === 10) { strikes++; chain = 1; longestChain = Math.max(longestChain, chain); }
            } else if (r.length >= 2) opens++;
          }
        } else {
          if (f.isStrike || r[0] === 10) {
            strikes++; chain++; longestChain = Math.max(longestChain, chain);
            if (chain >= 3 && chain % 3 === 0) turkeys++;
          } else {
            chain = 0;
            if (f.isSpare || (r.length >= 2 && r[0] + r[1] === 10)) spares++;
            else if (f.isOpen || r.length >= 2) opens++;
          }
        }
        const r1s = f.standingRoll1 || f.standingRolls?.[0] || [];
        if (r1s.length > 0) {
          const conv = f.isSpare || (r.length >= 2 && r[0] + r[1] === 10);
          if (r1s.length === 1 && r1s[0] === 10) { p10Ch++; if (conv) p10Hit++; }
          if (r1s.length === 1 && r1s[0] === 7) { p7Ch++; if (conv) p7Hit++; }
          if (typeof global.isBowlingSplit === 'function' && global.isBowlingSplit(r1s)) {
            spCh++; if (conv) spHit++;
          }
        }
      });
    });

    const strikeRate = detailedFrames ? Number(((strikes / detailedFrames) * 100).toFixed(1)) : null;
    const spAtt = spares + opens;
    const spareRate = spAtt ? Number(((spares / spAtt) * 100).toFixed(1)) : null;
    const openRate = detailedFrames ? Number(((opens / detailedFrames) * 100).toFixed(1)) : null;
    const splitRate = spCh ? Number(((spHit / spCh) * 100).toFixed(1)) : null;

    return {
      detailedFramesCount: detailedFrames,
      strikesCount: strikes, sparesCount: spares, openCount: opens, turkeysCount: turkeys, longestChain,
      strikeRate, spareRate, openRate, splitRate,
      pin7Chances: p7Ch, pin7Converted: p7Hit, pin10Chances: p10Ch, pin10Converted: p10Hit,
      splitChances: spCh, splitConverted: spHit
    };
  };

  const calculateMetrics = (appState, playerId, oilFilter = 'all', yearFilter = 'all') => {
    let days = ((appState && appState.trainingDays) || []).filter(d => d.playerId === playerId);
    if (yearFilter && yearFilter !== 'all') {
      days = days.filter(d => String(d.date || '').startsWith(String(yearFilter)));
    }
    if (oilFilter && oilFilter !== 'all') {
      days = days.filter(d => d.oilPattern === oilFilter);
    }

    const allGames = [];
    days.forEach(d => (d.games || []).forEach(g => allGames.push({ ...g, date: d.date, oilPattern: d.oilPattern })));

    const daysCount = days.length;
    const gamesCount = allGames.length;
    const totalPins = allGames.reduce((acc, g) => acc + (g.totalPins || 0), 0);
    const avg = gamesCount > 0 ? parseFloat((totalPins / gamesCount).toFixed(2)) : 0;
    const scores = allGames.map(g => g.totalPins || 0);
    const high = scores.length ? Math.max(...scores) : 0;
    const low = scores.length ? Math.min(...scores) : 0;

    return {
      playerId, daysCount, gamesCount, totalPins, avg, avgFormatted: avg.toFixed(2), high, low,
      ...computeFrameStatsFromGames(allGames)
    };
  };

  // =========================================================================
  // DRAFT PERSISTENCE (ACTIVE TRAINING DAY ON DEVICE)
  // =========================================================================
  const loadDraftIfNeeded = (playerId) => {
    if (tState.activeDay && tState.activeDay.playerId === playerId) return;
    try {
      const raw = localStorage.getItem(`${DRAFT_KEY_PREFIX}${playerId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.playerId === playerId) {
          tState.activeDay = parsed;
          return;
        }
      }
    } catch (_) {}
    tState.activeDay = null;
  };

  const persistDraft = () => {
    if (!tState.activeDay) return;
    try {
      localStorage.setItem(`${DRAFT_KEY_PREFIX}${tState.activeDay.playerId}`, JSON.stringify(tState.activeDay));
    } catch (_) {}
  };

  const clearDraft = (playerId) => {
    try { localStorage.removeItem(`${DRAFT_KEY_PREFIX}${playerId}`); } catch (_) {}
  };

  // =========================================================================
  // RENDERERS
  // =========================================================================
  const renderLoginGate = (appState) => {
    const members = getMembers(appState);
    const q = tState.loginSearch.trim().toLowerCase();
    const filtered = members.filter(m => !q || (m.name || '').toLowerCase().includes(q));
    const cand = members.find(m => m.id === tState.loginCandidateId) || null;

    return `
      <div class="login-card">
        <div style="text-align:center;margin-bottom:14px;">
          <h2 style="margin:0;font-size:1.3rem;font-weight:900;">Trainings-Center Anmeldung</h2>
          <p class="pb-muted" style="margin:4px 0 0;">Wähle deinen Namen aus den ${members.length} Vereinsmitgliedern und gib dein 5-stelliges Passwort ein.</p>
        </div>

        <input type="text" id="v5-login-search" class="pb-input" placeholder="Namen suchen..." value="${esc(tState.loginSearch)}" autocomplete="off" />

        <div class="login-player-grid" id="v5-login-chips">
          ${filtered.map(m => `
            <button type="button" class="login-player-chip ${m.id === tState.loginCandidateId ? 'selected' : ''}" data-tact="pick-login-player" data-id="${esc(m.id)}">
              ${esc(typeof global.formatPlayerDisplayName === 'function' ? global.formatPlayerDisplayName(m) : m.name)}
            </button>
          `).join('') || '<span class="pb-muted">Kein Mitglied gefunden.</span>'}
        </div>

        ${cand ? `
          <div class="login-pin-box">
            <div style="font-size:0.88rem;margin-bottom:8px;color:var(--teal);font-weight:800;">
              Ausgewählt: ${esc(cand.name)}
            </div>
            <label class="pb-label" for="v5-login-pw">Persönliches Passwort (5-stellig)</label>
            <div style="display:flex;gap:8px;">
              <input type="password" id="v5-login-pw" class="pb-input" placeholder="Passwort eingeben..." autocomplete="off" />
              <button type="button" class="pb-btn primary" data-tact="submit-login">Anmelden</button>
            </div>
            ${tState.loginError ? `<div class="inline-error">${esc(tState.loginError)}</div>` : ''}
          </div>
        ` : ''}
      </div>
    `;
  };

  const renderTrainingErfassen = (user) => {
    const oils = getOilList();

    if (tState.summaryDay) {
      const games = tState.summaryDay.games || [];
      const totalPins = games.reduce((s, g) => s + (g.totalPins || 0), 0);
      const avg = games.length ? (totalPins / games.length).toFixed(2) : '0.00';
      const high = games.length ? Math.max(...games.map(g => g.totalPins || 0)) : 0;
      const low = games.length ? Math.min(...games.map(g => g.totalPins || 0)) : 0;

      return `
        <div class="pb-card">
          <div class="pb-card-head">
            <h2 class="pb-title">Tagesabschluss-Statistik</h2>
            <span class="pb-muted">${esc(global.formatDate ? global.formatDate(tState.summaryDay.date) : tState.summaryDay.date)} · ${esc(tState.summaryDay.center)} · ${esc(tState.summaryDay.oilPattern)}</span>
          </div>
          <div class="kpi-grid" style="margin-bottom:12px;">
            <div class="kpi-tile highlight"><div class="kpi-label">Tagesschnitt</div><div class="kpi-val">${avg}</div><div class="kpi-sub">${games.length} Trainingsspiel(e)</div></div>
            <div class="kpi-tile"><div class="kpi-label">Gesamtpins</div><div class="kpi-val">${totalPins}</div><div class="kpi-sub">Alle Spiele</div></div>
            <div class="kpi-tile"><div class="kpi-label">High / Low</div><div class="kpi-val">${high} / ${low}</div><div class="kpi-sub">Best &amp; Schwächstes</div></div>
            <div class="kpi-tile"><div class="kpi-label">Ölbild</div><div class="kpi-val" style="font-size:1rem;">${esc(tState.summaryDay.oilPattern)}</div><div class="kpi-sub">${esc(tState.summaryDay.center)}</div></div>
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
            <button type="button" class="pb-btn" data-tact="summary-to-stats">Zu Meine Statistik</button>
            <button type="button" class="pb-btn primary" data-tact="summary-new-day">Neuen Trainingstag starten</button>
          </div>
        </div>
      `;
    }

    const setupBlock = `
      <div class="pb-card">
        <div class="pb-card-head">
          <h2 class="pb-title">${tState.activeDay ? 'Trainingstag anpassen' : 'Trainingstag starten'}</h2>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;">
          <div>
            <label class="pb-label" for="t-setup-date">Datum</label>
            <input type="date" id="t-setup-date" class="pb-input" value="${esc(tState.activeDay ? tState.activeDay.date : tState.setupDate)}" />
          </div>
          <div>
            <label class="pb-label" for="t-setup-center">Bowling-Anlage</label>
            <select id="t-setup-center" class="pb-select">
              ${CENTERS.map(c => `<option value="${esc(c)}" ${(tState.activeDay ? tState.activeDay.center : tState.setupCenter) === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="pb-label" for="t-setup-oil">Ölbild</label>
            <select id="t-setup-oil" class="pb-select">
              ${oils.map(o => `<option value="${esc(o.name)}" ${(tState.activeDay ? tState.activeDay.oilPattern : tState.setupOil) === o.name ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
          ${tState.activeDay ? `<button type="button" class="pb-btn" data-tact="toggle-setup">Schließen</button>` : ''}
          <button type="button" class="pb-btn primary" data-tact="confirm-start-day">${tState.activeDay ? 'Übernehmen' : 'Trainingstag starten'}</button>
        </div>
      </div>
    `;

    if (!tState.activeDay && !tState.editingCtx) {
      return setupBlock;
    }

    const isEditing = !!tState.editingCtx;
    const gameNum = isEditing ? tState.editingCtx.gameNumber : ((tState.activeDay.games?.length || 0) + 1);
    const liveScore = computeScoresForFrames(tState.frames);
    const maxScore = computeMaxPossibleScore(tState.frames);
    const eligible = getEligiblePins();
    const isSplit = tState.rollIdx === 2 && typeof global.isBowlingSplit === 'function' && global.isBowlingSplit(eligible);

    return `
      ${!isEditing ? `
        <div class="vb-status-pillbar">
          <div style="font-size:0.8rem;font-weight:800;">
            ${esc(global.formatDate ? global.formatDate(tState.activeDay.date) : tState.activeDay.date)} · ${esc(tState.activeDay.center)} · ${esc(tState.activeDay.oilPattern)}
            <button type="button" class="pb-btn sm" style="margin-left:6px;" data-tact="toggle-setup">${tState.setupExpanded ? 'Schließen' : 'Ändern'}</button>
          </div>
          <div class="mode-seg">
            <button type="button" class="${tState.recMode === 'pindeck' ? 'active' : ''}" data-tact="set-rec-mode" data-val="pindeck">10-Pin-Deck</button>
            <button type="button" class="${tState.recMode === 'quick' ? 'active' : ''}" data-tact="set-rec-mode" data-val="quick">Schnell</button>
          </div>
        </div>
        ${tState.setupExpanded ? setupBlock : ''}
      ` : `
        <div class="vb-status-pillbar">
          <div style="font-size:0.84rem;font-weight:900;color:var(--gold);">Spiel ${gameNum} bearbeiten (Super-Admin)</div>
          <div class="mode-seg">
            <button type="button" class="${tState.recMode === 'pindeck' ? 'active' : ''}" data-tact="set-rec-mode" data-val="pindeck">10-Pin-Deck</button>
            <button type="button" class="${tState.recMode === 'quick' ? 'active' : ''}" data-tact="set-rec-mode" data-val="quick">Schnell</button>
          </div>
        </div>
      `}

      <div class="pb-card" style="padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
          <span style="font-weight:900;font-size:0.95rem;">
            Spiel ${gameNum} · ${tState.frameIdx <= 10 ? `Frame ${tState.frameIdx} · ${tState.rollIdx}. Wurf` : 'Komplett erfasst'}
            ${isSplit ? ' <span style="color:var(--red);font-size:0.78rem;">(Split)</span>' : ''}
          </span>
          <span style="font-weight:900;color:var(--teal);font-size:0.98rem;">
            ${tState.recMode === 'pindeck' ? `${liveScore} Pins <span class="pb-muted">(Max ${maxScore})</span>` : 'Schnelleingabe'}
          </span>
        </div>

        ${tState.recMode === 'pindeck' ? `
          <div class="pindeck-box">
            <div class="pb-muted" style="text-align:center;">
              ${tState.rollIdx === 1 ? 'Stehen gebliebene Pins antippen (oder Geräumt für Strike):' : 'Noch stehende Pins nach diesem Wurf antippen:'}
            </div>
            ${[[7,8,9,10],[4,5,6],[2,3],[1]].map(row => `
              <div class="pin-row">
                ${row.map(p => {
                  const canPick = eligible.includes(p);
                  const standing = tState.standingPins.includes(p);
                  const cls = !canPick ? 'already-fallen' : (standing ? 'standing' : 'fallen');
                  return `<button type="button" class="pin-btn ${cls}" ${canPick ? `data-tact="toggle-pin" data-pin="${p}"` : 'disabled'}>${p}</button>`;
                }).join('')}
              </div>
            `).join('')}

            <div style="display:flex;gap:7px;width:100%;max-width:400px;margin-top:4px;flex-wrap:wrap;">
              ${tState.rollIdx > 1 ? `<button type="button" class="pb-btn sm" data-tact="undo-roll">↺ Vorwurf</button>` : ''}
              <button type="button" class="pb-btn" style="flex:1;" data-tact="clear-pins">Geräumt</button>
              <button type="button" class="pb-btn primary" style="flex:1.5;" data-tact="commit-roll" ${tState.frameIdx > 10 ? 'disabled' : ''}>Wurf eintragen</button>
              <button type="button" class="pb-btn danger" style="flex:1;" data-tact="all-pins">0 Pins</button>
            </div>
          </div>

          <div class="sb-scroll" style="margin-top:10px;">
            <div class="sb-grid">
              ${tState.frames.map(f => {
                const d = formatFrameRolls(f);
                const rollsStr = f.frameNumber === 10
                  ? `${d.r1 || ' '} ${d.r2 || ' '} ${d.r3 || ''}`.trim()
                  : `${d.r1 || ' '} ${d.r2 || ''}`.trim();
                return `
                  <div class="sb-frame ${f.frameNumber === tState.frameIdx ? 'active' : ''}" data-tact="edit-frame" data-frame="${f.frameNumber}" title="Klicken zum Neu-Erfassen ab Frame ${f.frameNumber}">
                    <div class="sb-fnum">${f.frameNumber}</div>
                    <div class="sb-rolls">${esc(rollsStr) || '&nbsp;'}</div>
                    <div class="sb-total">${f.score !== null && f.score !== undefined ? f.score : ''}</div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
          <div class="pb-muted" style="margin-top:5px;">Tipp: Frame im Scoreboard antippen, um ab diesem Frame neu einzugeben.</div>
        ` : `
          <div class="pindeck-box" style="padding:18px 12px;">
            <label class="pb-label" for="v5-quick-score">Gesamt-Pins Spiel ${gameNum}</label>
            <input type="number" id="v5-quick-score" min="0" max="300" placeholder="z. B. 195" class="pb-input" style="max-width:220px;text-align:center;font-size:2rem;font-weight:900;color:var(--teal);" value="${esc(tState.quickScoreInput)}" />
            <div class="quick-presets">
              ${[150, 170, 185, 200, 220].map(v => `<button type="button" class="nav-pill-btn ${String(tState.quickScoreInput) === String(v) ? 'active' : ''}" data-tact="pick-quick" data-val="${v}">${v}</button>`).join('')}
            </div>
          </div>
        `}
      </div>

      ${!isEditing ? `
        <div class="vb-footer-bar">
          <div class="pb-muted">
            Gespeicherte Spiele: <strong>${(tState.activeDay.games || []).map(g => g.totalPins).join(' · ') || 'noch keins'}</strong>
          </div>
          <div style="display:flex;gap:7px;flex-wrap:wrap;">
            <button type="button" class="pb-btn primary" data-tact="save-next-game">+ Spiel speichern</button>
            <button type="button" class="pb-btn gold" data-tact="finish-day">Abschließen</button>
          </div>
        </div>
      ` : `
        <div class="vb-footer-bar">
          <button type="button" class="pb-btn" data-tact="reset-edit-frames">Frames zurücksetzen</button>
          <div style="display:flex;gap:7px;">
            <button type="button" class="pb-btn" data-tact="cancel-edit-saved">Abbrechen</button>
            <button type="button" class="pb-btn primary" data-tact="save-edit-saved">Speichern</button>
          </div>
        </div>
      `}
    `;
  };

  // =========================================================================
  // PAGES 2-6 (VARIANTE A: JDG KACHEL-KARTEN)
  // =========================================================================
  const renderMyStats = (appState, user) => {
    const years = ensureDefaultYears(appState);
    const oils = getOilList();
    const m = calculateMetrics(appState, user.id, tState.playerOil, tState.playerYear);

    // Liga Comparison across active teams
    const leagueStats = typeof global.calculateClubWidePlayerStats === 'function'
      ? global.calculateClubWidePlayerStats('all', appState).find(p => p.id === user.id)
      : null;

    // Yearly progression rows
    const yearRows = [...years].sort((a, b) => Number(b) - Number(a)).map(yr => ({
      year: yr,
      ...calculateMetrics(appState, user.id, tState.playerOil, yr)
    }));

    return `
      <div class="filter-row">
        <select class="pb-select-inline" data-tact="set-pyear">
          ${years.map(y => `<option value="${esc(y)}" ${tState.playerYear === y ? 'selected' : ''}>Trainingsjahr ${esc(y)}</option>`).join('')}
          <option value="all" ${tState.playerYear === 'all' ? 'selected' : ''}>Alle Jahre</option>
        </select>
        <select class="pb-select-inline" data-tact="set-poil">
          <option value="all" ${tState.playerOil === 'all' ? 'selected' : ''}>Alle Ölbilder</option>
          ${oils.map(o => `<option value="${esc(o.name)}" ${tState.playerOil === o.name ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
        </select>
      </div>

      <div class="pb-card">
        <div class="pb-card-head">
          <h2 class="pb-title">Meine Statistik</h2>
          <span class="pb-muted">${m.daysCount} Trainingstage</span>
        </div>
        <div class="kpi-grid">
          <div class="kpi-tile highlight">
            <div class="kpi-label">Trainingsschnitt</div>
            <div class="kpi-val">${m.avgFormatted}</div>
            <div class="kpi-sub">${leagueStats && leagueStats.games > 0 ? `Liga: ${leagueStats.average.toFixed(2)}` : 'Kein Ligavergleich'}</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-label">High / Low Game</div>
            <div class="kpi-val">${m.high || '-'} / ${m.low || '-'}</div>
            <div class="kpi-sub">Best &amp; Schwächstes</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-label">Spiele &amp; Pins</div>
            <div class="kpi-val">${m.gamesCount}</div>
            <div class="kpi-sub">${m.totalPins.toLocaleString('de-DE')} Pins</div>
          </div>
          <div class="kpi-tile">
            <div class="kpi-label">Strikes &amp; Kette</div>
            <div class="kpi-val">${m.strikesCount} X</div>
            <div class="kpi-sub">Längste Kette: ${m.longestChain}</div>
          </div>
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Vergleich Training Liga</h2></div>
        <div class="kpi-grid">
          <div class="kpi-tile"><div class="kpi-label">Training (Ø)</div><div class="kpi-val">${m.avgFormatted}</div><div class="kpi-sub">${m.gamesCount} Spiele</div></div>
          <div class="kpi-tile"><div class="kpi-label">Liga (Ø)</div><div class="kpi-val">${leagueStats && leagueStats.games > 0 ? leagueStats.average.toFixed(2) : '-'}</div><div class="kpi-sub">${leagueStats ? `${leagueStats.games} Einsätze` : '0 Einsätze'}</div></div>
          <div class="kpi-tile"><div class="kpi-label">Differenz</div><div class="kpi-val">${leagueStats && leagueStats.games > 0 && m.gamesCount > 0 ? `${(m.avg - leagueStats.average >= 0 ? '+' : '')}${(m.avg - leagueStats.average).toFixed(2)}` : '-'}</div><div class="kpi-sub">Training minus Liga</div></div>
          <div class="kpi-tile"><div class="kpi-label">High Game Vergleich</div><div class="kpi-val">${m.high || '-'} vs ${leagueStats?.highGame || '-'}</div><div class="kpi-sub">Training vs Liga</div></div>
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Schwachstellenanalyse &amp; Quoten</h2></div>
        <div class="kpi-grid">
          <div class="kpi-tile"><div class="kpi-label">Pin 7 Räumquote</div><div class="kpi-val">${m.pin7Chances ? `${((m.pin7Converted / m.pin7Chances) * 100).toFixed(0)}%` : '-'}</div><div class="kpi-sub">${m.pin7Converted} / ${m.pin7Chances}</div></div>
          <div class="kpi-tile"><div class="kpi-label">Pin 10 Räumquote</div><div class="kpi-val">${m.pin10Chances ? `${((m.pin10Converted / m.pin10Chances) * 100).toFixed(0)}%` : '-'}</div><div class="kpi-sub">${m.pin10Converted} / ${m.pin10Chances}</div></div>
          <div class="kpi-tile"><div class="kpi-label">Strike-Quote</div><div class="kpi-val">${m.strikeRate !== null ? `${m.strikeRate}%` : '-'}</div><div class="kpi-sub">Räum-Quote: ${m.spareRate !== null ? `${m.spareRate}%` : '-'}</div></div>
          <div class="kpi-tile"><div class="kpi-label">Splits geräumt</div><div class="kpi-val">${m.splitRate !== null ? `${m.splitRate}%` : '-'}</div><div class="kpi-sub">Offene Frames: ${m.openRate !== null ? `${m.openRate}%` : '-'}</div></div>
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Formkurve &amp; Ölbild-Grafiken</h2></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;">
          <div>
            <div class="pb-label">Formkurve (Tagesschnitt)</div>
            <div class="chart-box"><canvas id="v5PlayerFormCanvas"></canvas></div>
          </div>
          <div>
            <div class="pb-label">Schnitt je Ölbild (Pins)</div>
            <div class="chart-box"><canvas id="v5PlayerOilCanvas"></canvas></div>
          </div>
          <div>
            <div class="pb-label">Strike-Quote je Ölbild (%)</div>
            <div class="chart-box"><canvas id="v5PlayerStrikesCanvas"></canvas></div>
          </div>
          <div>
            <div class="pb-label">Räum-Quote je Ölbild (%)</div>
            <div class="chart-box"><canvas id="v5PlayerSparesCanvas"></canvas></div>
          </div>
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Entwicklung über die Jahre</h2></div>
        <div class="table-scroll">
          <table class="pb-table">
            <thead><tr><th>Jahr</th><th class="num">Tage</th><th class="num">Spiele</th><th class="num">Schnitt</th><th class="num">High</th></tr></thead>
            <tbody>
              ${yearRows.map(r => `<tr><td><strong>${esc(r.year)}</strong></td><td class="num">${r.daysCount}</td><td class="num">${r.gamesCount}</td><td class="num"><strong>${r.avgFormatted}</strong></td><td class="num">${r.high || '-'}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  };

  const renderHistorie = (appState, user) => {
    const days = ((appState && appState.trainingDays) || []).filter(d => d.playerId === user.id);

    if (tState.selectedDayId) {
      const day = days.find(d => d.id === tState.selectedDayId);
      if (!day) { tState.selectedDayId = null; }
      else {
        const pins = (day.games || []).reduce((s, g) => s + (g.totalPins || 0), 0);
        const avg = (day.games && day.games.length) ? (pins / day.games.length).toFixed(2) : '0.00';
        return `
          <div class="pb-card">
            <div class="pb-card-head">
              <div>
                <h2 class="pb-title">${esc(global.formatDate ? global.formatDate(day.date) : day.date)} · ${esc(day.oilPattern || 'Open')}</h2>
                <div class="pb-muted">${esc(day.center || 'PaderBowling')} · Schnitt ${avg} · ${pins} Pins</div>
              </div>
              <button type="button" class="pb-btn" data-tact="close-day">← Alle Trainingstage</button>
            </div>
            ${(day.games || []).map((g, idx) => `
              <div class="record-row">
                <div>
                  <strong>Spiel ${g.gameNumber || idx + 1}</strong>
                  <div class="pb-muted">${g.mode === 'quick' ? 'Schnelleingabe' : '10-Pin-Deck'}</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong style="color:var(--teal);font-size:1rem;">${g.totalPins} Pins</strong>
                  <button type="button" class="pb-btn sm" data-tact="admin-edit-game" data-day="${esc(day.id)}" data-idx="${idx}">Bearbeiten</button>
                  <button type="button" class="pb-btn sm danger" data-tact="admin-del-game" data-day="${esc(day.id)}" data-idx="${idx}">Löschen</button>
                </div>
              </div>
            `).join('')}
            <div style="display:flex;justify-content:flex-end;margin-top:10px;">
              <button type="button" class="pb-btn danger" data-tact="admin-del-day" data-day="${esc(day.id)}">Trainingstag löschen</button>
            </div>
          </div>
        `;
      }
    }

    const enriched = days.map(d => {
      const gs = d.games || [];
      const pins = gs.reduce((s, g) => s + (g.totalPins || 0), 0);
      const avg = gs.length ? pins / gs.length : 0;
      const best = gs.length ? Math.max(...gs.map(g => g.totalPins || 0)) : 0;
      return { day: d, avg, best, count: gs.length };
    });
    if (tState.historySortBy === 'avg') enriched.sort((a, b) => b.avg - a.avg);
    else if (tState.historySortBy === 'best') enriched.sort((a, b) => b.best - a.best);
    else enriched.sort((a, b) => String(b.day.date || '').localeCompare(String(a.day.date || '')));

    return `
      <div class="pb-card">
        <div class="pb-card-head">
          <h2 class="pb-title">Historie</h2>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${[
              { k: 'date', l: 'Datum' }, { k: 'avg', l: 'Schnitt' }, { k: 'best', l: 'Bestes Spiel' }
            ].map(s => `<button type="button" class="nav-pill-btn ${tState.historySortBy === s.k ? 'active' : ''}" data-tact="hist-sort" data-val="${s.k}">${s.l}</button>`).join('')}
          </div>
        </div>
        ${enriched.length === 0 ? `<div class="pb-muted">Noch keine Trainingstage gespeichert.</div>` : `
          <div class="tile-grid-3">
            ${enriched.map(item => `
              <button type="button" class="gd-tile" data-tact="open-day" data-day="${esc(item.day.id)}">
                <div class="gd-date">${esc(global.formatDate ? global.formatDate(item.day.date) : item.day.date)}</div>
                <div class="gd-sub">${esc(item.day.oilPattern || 'Open')} · ${item.count} Spiel(e)</div>
                <div class="gd-val">${item.avg.toFixed(2)} Ø</div>
              </button>
            `).join('')}
          </div>
        `}
      </div>
    `;
  };

  const renderClubLeaderboard = (appState) => {
    const years = ensureDefaultYears(appState);
    const oils = getOilList();
    const members = getMembers(appState);

    const rows = members.map(p => calculateMetrics(appState, p.id, tState.clubOil, tState.clubYear))
      .filter(m => m.gamesCount > 0)
      .map(m => ({ ...m, name: (members.find(x => x.id === m.playerId)?.name || m.playerId) }));

    rows.sort((a, b) => {
      if (tState.clubSortBy === 'highGame') return b.high - a.high;
      if (tState.clubSortBy === 'totalPins') return b.totalPins - a.totalPins;
      if (tState.clubSortBy === 'gamesCount') return b.gamesCount - a.gamesCount;
      if (tState.clubSortBy === 'daysCount') return b.daysCount - a.daysCount;
      return b.avg - a.avg;
    });

    const yearSummary = [...years].sort((a, b) => Number(b) - Number(a)).map(yr => {
      const list = members.map(p => calculateMetrics(appState, p.id, tState.clubOil, yr)).filter(m => m.gamesCount > 0);
      const tPins = list.reduce((s, r) => s + r.totalPins, 0);
      const tGames = list.reduce((s, r) => s + r.gamesCount, 0);
      const tDays = list.reduce((s, r) => s + r.daysCount, 0);
      const best = list.length ? Math.max(...list.map(r => r.high)) : 0;
      return { year: yr, players: list.length, days: tDays, games: tGames, avg: tGames ? (tPins / tGames).toFixed(2) : '0.00', high: best };
    });

    return `
      <div class="filter-row">
        <select class="pb-select-inline" data-tact="set-cyear">
          ${years.map(y => `<option value="${esc(y)}" ${tState.clubYear === y ? 'selected' : ''}>Trainingsjahr ${esc(y)}</option>`).join('')}
          <option value="all" ${tState.clubYear === 'all' ? 'selected' : ''}>Alle Jahre</option>
        </select>
        <select class="pb-select-inline" data-tact="set-coil">
          <option value="all" ${tState.clubOil === 'all' ? 'selected' : ''}>Alle Ölbilder</option>
          ${oils.map(o => `<option value="${esc(o.name)}" ${tState.clubOil === o.name ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
        </select>
      </div>

      <div class="pb-card">
        <div class="pb-card-head">
          <h2 class="pb-title">Vereins-Trainingsrangliste</h2>
          <span class="pb-muted">${rows.length} aktive Spieler</span>
        </div>
        ${rows.length === 0 ? `<div class="pb-muted">Für diese Filterauswahl liegen noch keine Trainingsspiele vor.</div>` : `
          <div class="table-scroll">
            <table class="pb-table">
              <thead>
                <tr>
                  <th>Platz</th><th>Spieler</th>
                  <th class="num sortable" data-tact="club-sort" data-val="average">Schnitt</th>
                  <th class="num sortable" data-tact="club-sort" data-val="highGame">High Game</th>
                  <th class="num sortable" data-tact="club-sort" data-val="totalPins">Pins</th>
                  <th class="num sortable" data-tact="club-sort" data-val="gamesCount">Spiele</th>
                  <th class="num sortable" data-tact="club-sort" data-val="daysCount">Tage</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((r, idx) => `
                  <tr>
                    <td>${idx + 1}.</td>
                    <td><strong>${esc(r.name)}</strong></td>
                    <td class="num"><strong>${r.avgFormatted}</strong></td>
                    <td class="num">${r.high}</td>
                    <td class="num">${r.totalPins.toLocaleString('de-DE')}</td>
                    <td class="num">${r.gamesCount}</td>
                    <td class="num">${r.daysCount}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Vereins-Grafiken (Ölbilder &amp; Verlauf)</h2></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;">
          <div style="grid-column:1 / -1;">
            <div class="pb-label">Verlauf über Trainingstage je Ölbild (Schnitt)</div>
            <div class="chart-box"><canvas id="v5ClubOilProgCanvas"></canvas></div>
          </div>
          <div>
            <div class="pb-label">Vereinsschnitt je Ölbild (Pins)</div>
            <div class="chart-box"><canvas id="v5ClubOilAvgCanvas"></canvas></div>
          </div>
          <div>
            <div class="pb-label">Vereins Strike- &amp; Räum-Quote je Ölbild (%)</div>
            <div class="chart-box"><canvas id="v5ClubOilRatesCanvas"></canvas></div>
          </div>
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Entwicklung über die Trainingsjahre</h2></div>
        <div class="table-scroll">
          <table class="pb-table">
            <thead><tr><th>Jahr</th><th class="num">Spieler</th><th class="num">Tage</th><th class="num">Spiele</th><th class="num">Schnitt</th><th class="num">High</th></tr></thead>
            <tbody>
              ${yearSummary.map(y => `<tr><td><strong>${esc(y.year)}</strong></td><td class="num">${y.players}</td><td class="num">${y.days}</td><td class="num">${y.games}</td><td class="num"><strong>${y.avg}</strong></td><td class="num">${y.high || '-'}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  };

  const renderCompare = (appState, user) => {
    const members = getMembers(appState);
    const others = members.filter(m => m.id !== user.id);
    if (!others.length) return `<div class="pb-card"><div class="pb-muted">Keine weiteren Spieler vorhanden.</div></div>`;
    if (tState.compareIdx >= others.length) tState.compareIdx = 0;
    if (tState.compareIdx < 0) tState.compareIdx = others.length - 1;

    const opp = others[tState.compareIdx];
    const m1 = calculateMetrics(appState, user.id, 'all', 'all');
    const m2 = calculateMetrics(appState, opp.id, 'all', 'all');

    const rows = [
      { label: 'Trainingsschnitt', v1: m1.avg, v2: m2.avg, fmt: v => v ? v.toFixed(2) : '-', hb: true },
      { label: 'High Game', v1: m1.high, v2: m2.high, fmt: v => v || '-', hb: true },
      { label: 'Gesamtpins', v1: m1.totalPins, v2: m2.totalPins, fmt: v => v.toLocaleString('de-DE'), hb: true },
      { label: 'Trainingsspiele', v1: m1.gamesCount, v2: m2.gamesCount, fmt: v => v, hb: true },
      { label: 'Trainingstage', v1: m1.daysCount, v2: m2.daysCount, fmt: v => v, hb: true },
      { label: 'Strike-Quote', v1: m1.strikeRate, v2: m2.strikeRate, fmt: v => v !== null ? `${v}%` : '-', hb: true },
      { label: 'Räum-Quote', v1: m1.spareRate, v2: m2.spareRate, fmt: v => v !== null ? `${v}%` : '-', hb: true },
      { label: 'Längste Kette', v1: m1.longestChain, v2: m2.longestChain, fmt: v => v || '-', hb: true }
    ];

    return `
      <div class="pb-card">
        <div class="compare-switcher">
          <button type="button" class="arrow-btn" data-tact="cmp-step" data-val="-1">◀</button>
          <select class="pb-select" style="flex:1;" data-tact="cmp-pick">
            ${others.map((o, idx) => `<option value="${idx}" ${idx === tState.compareIdx ? 'selected' : ''}>Gegner ${idx + 1}/${others.length}: ${esc(o.name)}</option>`).join('')}
          </select>
          <button type="button" class="arrow-btn" data-tact="cmp-step" data-val="1">▶</button>
        </div>

        <div style="display:flex;justify-content:space-between;font-weight:900;font-size:0.92rem;margin-bottom:8px;padding:0 4px;">
          <span style="color:var(--teal);">${esc(user.name)}</span>
          <span style="color:var(--gold);">${esc(opp.name)}</span>
        </div>

        ${rows.map(r => {
          const valid = r.v1 !== null && r.v2 !== null && r.v1 !== r.v2;
          const w1 = valid && (r.hb ? r.v1 > r.v2 : r.v1 < r.v2);
          const w2 = valid && (r.hb ? r.v2 > r.v1 : r.v2 < r.v1);
          return `
            <div class="compare-row">
              <div class="cmp-l ${w1 ? 'cmp-win' : ''}">${r.fmt(r.v1)}</div>
              <div class="cmp-m">${esc(r.label)}</div>
              <div class="cmp-r ${w2 ? 'cmp-win' : ''}">${r.fmt(r.v2)}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  };

  const renderOilPatterns = () => {
    const oils = getOilList();
    if (tState.selectedOilIdx !== null && oils[tState.selectedOilIdx]) {
      const o = oils[tState.selectedOilIdx];
      return `
        <div class="pb-card" style="text-align:center;">
          <div style="text-align:left;margin-bottom:8px;">
            <button type="button" class="pb-btn" data-tact="close-oil">← Zurück</button>
          </div>
          <h2 style="margin:0 0 14px;font-size:1.5rem;font-weight:900;">${esc(o.name)}</h2>
          <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:14px;">
            <div class="kpi-tile"><div class="kpi-label">Länge</div><div class="kpi-val" style="font-size:1.05rem;">${esc(o.distance)}</div></div>
            <div class="kpi-tile"><div class="kpi-label">Ratio</div><div class="kpi-val" style="font-size:1.05rem;">${esc(o.ratio)}</div></div>
            <div class="kpi-tile"><div class="kpi-label">Volumen</div><div class="kpi-val" style="font-size:1.05rem;">${esc(o.volume)}</div></div>
          </div>
          ${o.image
            ? `<img class="oil-detail-img" src="${esc(o.image)}" alt="${esc(o.name)}" />`
            : `<div class="kpi-tile"><div class="pb-muted">Kein Grafikblatt für dieses Ölbild hinterlegt.</div></div>`}
        </div>
      `;
    }

    return `
      <div class="pb-card">
        <div class="pb-card-head">
          <h2 class="pb-title">Offizielle Ölbilder (${oils.length})</h2>
        </div>
        <div class="tile-grid-3">
          ${oils.map((o, idx) => `
            <button type="button" class="gd-tile" data-tact="open-oil" data-idx="${idx}">
              <div class="gd-date">${esc(o.name)}</div>
              <div class="gd-sub">${esc(o.distance)} · Ratio ${esc(o.ratio)}</div>
              <div class="pb-muted">${esc(o.volume)}</div>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  };

  // =========================================================================
  // POST-RENDER HOOKS (CHART.JS CHARTS ON MY STATS PAGE)
  // =========================================================================
  const afterRender = (pageId, appState) => {
    const user = typeof global.getLoggedInTrainingPlayer === 'function' ? global.getLoggedInTrainingPlayer(appState) : null;
    if (!user || typeof global.Chart === 'undefined') return;

    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const txtColor = isDark ? '#e2e8f0' : '#0f172a';
    const gridColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.10)';

    if (pageId === 'stats') {
      const days = ((appState && appState.trainingDays) || [])
        .filter(d => d.playerId === user.id && (tState.playerYear === 'all' || String(d.date || '').startsWith(tState.playerYear)))
        .filter(d => tState.playerOil === 'all' || d.oilPattern === tState.playerOil)
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

      const formCanvas = document.getElementById('v5PlayerFormCanvas');
      if (formCanvas) {
        if (playerFormChart) playerFormChart.destroy();
        const labels = days.map(d => global.formatDate ? global.formatDate(d.date) : d.date);
        const data = days.map(d => {
          const gs = d.games || [];
          return gs.length ? parseFloat((gs.reduce((s, g) => s + (g.totalPins || 0), 0) / gs.length).toFixed(2)) : 0;
        });
        playerFormChart = new global.Chart(formCanvas.getContext('2d'), {
          type: 'line',
          data: {
            labels: labels.length ? labels : ['Keine Daten'],
            datasets: [{ label: 'Tagesschnitt', data: data.length ? data : [0], borderColor: '#38b2ac', backgroundColor: 'rgba(56,178,172,0.18)', fill: true, tension: 0.25, pointRadius: 4 }]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { labels: { color: txtColor } } },
            scales: { x: { ticks: { color: txtColor }, grid: { color: gridColor } }, y: { suggestedMin: 120, ticks: { color: txtColor }, grid: { color: gridColor } } }
          }
        });
      }

      const byOil = {};
      days.forEach(d => {
        const k = d.oilPattern || 'Open';
        if (!byOil[k]) byOil[k] = [];
        (d.games || []).forEach(g => byOil[k].push(g));
      });
      const oilStats = Object.keys(byOil).map((k, idx) => {
        const gs = byOil[k];
        const pins = gs.reduce((s, g) => s + (g.totalPins || 0), 0);
        const avg = gs.length ? +(pins / gs.length).toFixed(2) : 0;
        const fr = computeFrameStatsFromGames(gs);
        return { name: k, color: getOilColor(k, idx), avg, strikeRate: fr.strikeRate ?? 0, spareRate: fr.spareRate ?? 0 };
      });
      const oilLabels = oilStats.length ? oilStats.map(o => o.name) : ['Keine Daten'];
      const oilColors = oilStats.length ? oilStats.map(o => o.color) : ['#64748b'];

      const oilCanvas = document.getElementById('v5PlayerOilCanvas');
      if (oilCanvas) {
        if (playerOilChart) playerOilChart.destroy();
        playerOilChart = new global.Chart(oilCanvas.getContext('2d'), {
          type: 'bar',
          data: { labels: oilLabels, datasets: [{ label: 'Schnitt (Pins)', data: oilStats.length ? oilStats.map(o => o.avg) : [0], backgroundColor: oilColors, borderRadius: 6 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: txtColor }, grid: { display: false } }, y: { suggestedMin: 120, ticks: { color: txtColor }, grid: { color: gridColor } } } }
        });
      }

      const strCanvas = document.getElementById('v5PlayerStrikesCanvas');
      if (strCanvas) {
        if (playerStrikesChart) playerStrikesChart.destroy();
        playerStrikesChart = new global.Chart(strCanvas.getContext('2d'), {
          type: 'bar',
          data: { labels: oilLabels, datasets: [{ label: 'Strike-Quote (%)', data: oilStats.length ? oilStats.map(o => o.strikeRate) : [0], backgroundColor: oilColors, borderRadius: 6 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: txtColor }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { color: txtColor, callback: v => `${v}%` }, grid: { color: gridColor } } } }
        });
      }

      const sprCanvas = document.getElementById('v5PlayerSparesCanvas');
      if (sprCanvas) {
        if (playerSparesChart) playerSparesChart.destroy();
        playerSparesChart = new global.Chart(sprCanvas.getContext('2d'), {
          type: 'bar',
          data: { labels: oilLabels, datasets: [{ label: 'Räum-Quote (%)', data: oilStats.length ? oilStats.map(o => o.spareRate) : [0], backgroundColor: oilColors, borderRadius: 6 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: txtColor }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { color: txtColor, callback: v => `${v}%` }, grid: { color: gridColor } } } }
        });
      }
      return;
    }

    if (pageId === 'club') {
      const clubDays = ((appState && appState.trainingDays) || [])
        .filter(d => d && !String(d.id || '').startsWith('train_test_') && (tState.clubYear === 'all' || String(d.date || '').startsWith(tState.clubYear)))
        .filter(d => tState.clubOil === 'all' || d.oilPattern === tState.clubOil);

      const patMap = {};
      clubDays.forEach(d => {
        const pName = d.oilPattern || 'Open';
        if (!patMap[pName]) patMap[pName] = { name: pName, days: [] };
        patMap[pName].days.push(d);
      });

      const patterns = Object.values(patMap).map((p, idx) => {
        const byDate = {};
        [...p.days].sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))).forEach(day => {
          const dk = day.date || 'Unbekannt';
          if (!byDate[dk]) byDate[dk] = [];
          (day.games || []).forEach(g => byDate[dk].push(g));
        });
        const sessionAvgs = Object.keys(byDate).sort().map(dk => {
          const gs = byDate[dk];
          return gs.length ? +(gs.reduce((s, g) => s + (g.totalPins || 0), 0) / gs.length).toFixed(2) : null;
        });
        const allGames = p.days.flatMap(d => d.games || []);
        const totalPins = allGames.reduce((s, g) => s + (g.totalPins || 0), 0);
        const fr = computeFrameStatsFromGames(allGames);
        return {
          name: p.name, color: getOilColor(p.name, idx), sessionAvgs,
          avg: allGames.length ? +(totalPins / allGames.length).toFixed(2) : 0,
          strikeRate: fr.strikeRate ?? 0, spareRate: fr.spareRate ?? 0
        };
      });

      const progCanvas = document.getElementById('v5ClubOilProgCanvas');
      if (progCanvas) {
        if (clubProgChart) clubProgChart.destroy();
        const maxLen = Math.max(1, ...patterns.map(p => p.sessionAvgs.length));
        const progLabels = Array.from({ length: maxLen }, (_, i) => `Tag ${i + 1}`);
        clubProgChart = new global.Chart(progCanvas.getContext('2d'), {
          type: 'line',
          data: {
            labels: progLabels,
            datasets: patterns.length ? patterns.map(p => ({ label: p.name, data: p.sessionAvgs, borderColor: p.color, backgroundColor: p.color, borderWidth: 2.5, pointRadius: 4, tension: 0.2 })) : [{ label: 'Keine Daten', data: [0], borderColor: '#64748b' }]
          },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: txtColor } } }, scales: { x: { ticks: { color: txtColor }, grid: { color: gridColor } }, y: { suggestedMin: 140, ticks: { color: txtColor }, grid: { color: gridColor } } } }
        });
      }

      const cLabels = patterns.length ? patterns.map(p => p.name) : ['Keine Daten'];
      const cColors = patterns.length ? patterns.map(p => p.color) : ['#64748b'];

      const cAvgCanvas = document.getElementById('v5ClubOilAvgCanvas');
      if (cAvgCanvas) {
        if (clubOilAvgChart) clubOilAvgChart.destroy();
        clubOilAvgChart = new global.Chart(cAvgCanvas.getContext('2d'), {
          type: 'bar',
          data: { labels: cLabels, datasets: [{ label: 'Vereinsschnitt', data: patterns.length ? patterns.map(p => p.avg) : [0], backgroundColor: cColors, borderRadius: 6 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: txtColor }, grid: { display: false } }, y: { suggestedMin: 120, ticks: { color: txtColor }, grid: { color: gridColor } } } }
        });
      }

      const cRatesCanvas = document.getElementById('v5ClubOilRatesCanvas');
      if (cRatesCanvas) {
        if (clubOilRatesChart) clubOilRatesChart.destroy();
        clubOilRatesChart = new global.Chart(cRatesCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: cLabels,
            datasets: [
              { label: 'Strike-Quote (%)', data: patterns.length ? patterns.map(p => p.strikeRate) : [0], backgroundColor: '#38b2ac', borderRadius: 5 },
              { label: 'Räum-Quote (%)', data: patterns.length ? patterns.map(p => p.spareRate) : [0], backgroundColor: '#f6ad55', borderRadius: 5 }
            ]
          },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: txtColor } } }, scales: { x: { ticks: { color: txtColor }, grid: { display: false } }, y: { min: 0, max: 100, ticks: { color: txtColor, callback: v => `${v}%` }, grid: { color: gridColor } } } }
        });
      }
    }
  };

  // =========================================================================
  // MAIN RENDER & EVENT DELEGATION
  // =========================================================================
  const render = (pageId, appState) => {
    const user = typeof global.getLoggedInTrainingPlayer === 'function' ? global.getLoggedInTrainingPlayer(appState) : null;
    if (!user) return renderLoginGate(appState);

    loadDraftIfNeeded(user.id);
    if (pageId === 'record') return renderTrainingErfassen(user);
    if (pageId === 'stats') return renderMyStats(appState, user);
    if (pageId === 'history') return renderHistorie(appState, user);
    if (pageId === 'club') return renderClubLeaderboard(appState);
    if (pageId === 'compare') return renderCompare(appState, user);
    if (pageId === 'oils') return renderOilPatterns();
    return renderTrainingErfassen(user);
  };

  const handleAction = (el, ctx) => {
    const { appState, refresh, openModal, closeModal, showToast, jumpToPage } = ctx;
    const act = el.getAttribute('data-tact');
    const user = typeof global.getLoggedInTrainingPlayer === 'function' ? global.getLoggedInTrainingPlayer(appState) : null;

    if (act === 'pick-login-player') {
      tState.loginCandidateId = el.getAttribute('data-id');
      tState.loginError = '';
      refresh();
      setTimeout(() => document.getElementById('v5-login-pw')?.focus(), 20);
      return true;
    }

    if (act === 'submit-login') {
      const pw = (document.getElementById('v5-login-pw')?.value || '').trim();
      const res = typeof global.validateTrainingLogin === 'function'
        ? global.validateTrainingLogin(tState.loginCandidateId, pw, appState)
        : { success: false, message: 'Login-Funktion nicht verfügbar.' };
      if (!res.success) {
        tState.loginError = res.message || 'Falsches Passwort.';
        refresh();
        return true;
      }
      tState.loginCandidateId = '';
      tState.loginSearch = '';
      tState.loginError = '';
      showToast(`Angemeldet als ${res.player.name}`);
      refresh();
      return true;
    }

    if (!user) return false;

    if (act === 'toggle-setup') {
      tState.setupExpanded = !tState.setupExpanded;
      refresh();
      return true;
    }

    if (act === 'confirm-start-day') {
      const date = document.getElementById('t-setup-date')?.value || tState.setupDate;
      const center = document.getElementById('t-setup-center')?.value || tState.setupCenter;
      const oil = document.getElementById('t-setup-oil')?.value || tState.setupOil;
      tState.setupDate = date;
      tState.setupCenter = center;
      tState.setupOil = oil;
      if (tState.activeDay) {
        tState.activeDay.date = date;
        tState.activeDay.center = center;
        tState.activeDay.oilPattern = oil;
      } else {
        tState.activeDay = { id: `td_${Date.now()}`, playerId: user.id, date, center, oilPattern: oil, games: [] };
        tState.frames = createEmptyFrames();
        tState.frameIdx = 1;
        tState.rollIdx = 1;
        tState.standingPins = [];
      }
      tState.setupExpanded = false;
      persistDraft();
      refresh();
      return true;
    }

    if (act === 'set-rec-mode') {
      tState.recMode = el.getAttribute('data-val') === 'quick' ? 'quick' : 'pindeck';
      refresh();
      return true;
    }

    if (act === 'toggle-pin') {
      const pin = Number(el.getAttribute('data-pin'));
      if (!getEligiblePins().includes(pin)) return true;
      if (tState.standingPins.includes(pin)) tState.standingPins = tState.standingPins.filter(p => p !== pin);
      else tState.standingPins = [...tState.standingPins, pin].sort((a, b) => a - b);
      refresh();
      return true;
    }

    if (act === 'clear-pins') { tState.standingPins = []; refresh(); return true; }
    if (act === 'all-pins') { tState.standingPins = getEligiblePins(); refresh(); return true; }
    if (act === 'undo-roll') { undoLiveRoll(); refresh(); return true; }
    if (act === 'commit-roll') {
      commitLiveRoll();
      if (tState.frameIdx > 10) showToast('Spiel komplett erfasst!');
      refresh();
      return true;
    }
    if (act === 'edit-frame') {
      const fNum = Number(el.getAttribute('data-frame'));
      openModal({
        title: `Ab Frame ${fNum} neu eintragen?`,
        bodyHtml: `<p class="pb-muted">Alle Würfe ab Frame ${fNum} werden für die Neueingabe zurückgesetzt.</p>`,
        confirmText: 'Zurücksetzen',
        onConfirm: () => {
          clearFrameToEdit(fNum);
          closeModal();
          refresh();
        }
      });
      return true;
    }

    if (act === 'pick-quick') {
      tState.quickScoreInput = el.getAttribute('data-val');
      refresh();
      return true;
    }

    if (act === 'save-next-game') {
      if (!tState.activeDay) return true;
      let totalPins = 0;
      let frames = null;
      if (tState.recMode === 'quick') {
        const val = parseInt(document.getElementById('v5-quick-score')?.value || tState.quickScoreInput, 10);
        if (isNaN(val) || val < 0 || val > 300) { showToast('Bitte gültige Holzzahl (0–300) eingeben.'); return true; }
        totalPins = val;
      } else {
        totalPins = computeScoresForFrames(tState.frames);
        frames = JSON.parse(JSON.stringify(tState.frames));
      }
      tState.activeDay.games.push({
        gameNumber: tState.activeDay.games.length + 1,
        mode: tState.recMode,
        totalPins,
        frames
      });
      tState.frames = createEmptyFrames();
      tState.frameIdx = 1;
      tState.rollIdx = 1;
      tState.standingPins = [];
      tState.quickScoreInput = '';
      persistDraft();
      showToast(`Spiel ${tState.activeDay.games.length} gespeichert (${totalPins} Pins)`);
      refresh();
      return true;
    }

    if (act === 'finish-day') {
      if (!tState.activeDay) return true;
      // Optional unsaved quick score or active frames check
      const hasLiveFrames = tState.recMode === 'pindeck' && tState.frames.some(f => f.rolls.length > 0);
      const qVal = parseInt(document.getElementById('v5-quick-score')?.value || tState.quickScoreInput, 10);
      const hasQuick = tState.recMode === 'quick' && !isNaN(qVal) && qVal >= 0 && qVal <= 300 && String(tState.quickScoreInput).trim() !== '';

      const finalize = () => {
        if (!tState.activeDay.games.length) {
          showToast('Bitte mindestens 1 Spiel erfassen.');
          return;
        }
        if (!Array.isArray(appState.trainingDays)) appState.trainingDays = [];
        const finished = { ...tState.activeDay, _modifiedAt: Date.now() };
        appState.trainingDays.push(finished);
        if (typeof global.saveAppState === 'function') global.saveAppState(appState);
        clearDraft(user.id);
        tState.summaryDay = finished;
        tState.activeDay = null;
        tState.frames = createEmptyFrames();
        tState.frameIdx = 1;
        tState.rollIdx = 1;
        tState.standingPins = [];
        tState.quickScoreInput = '';
        showToast('Trainingstag abgeschlossen & gespeichert');
        refresh();
      };

      if (hasLiveFrames || hasQuick) {
        const pins = hasQuick ? qVal : computeScoresForFrames(tState.frames);
        openModal({
          title: 'Aktuelles Spiel vor Abschluss speichern?',
          bodyHtml: `<p class="pb-muted">Im aktuellen Spiel sind noch ${pins} Pins eingetragen.</p>`,
          confirmText: 'Mit speichern & abschließen',
          onConfirm: () => {
            tState.activeDay.games.push({
              gameNumber: tState.activeDay.games.length + 1,
              mode: tState.recMode,
              totalPins: pins,
              frames: hasQuick ? null : JSON.parse(JSON.stringify(tState.frames))
            });
            closeModal();
            finalize();
          }
        });
      } else {
        finalize();
      }
      return true;
    }

    if (act === 'summary-new-day') { tState.summaryDay = null; refresh(); return true; }
    if (act === 'summary-to-stats') { tState.summaryDay = null; jumpToPage('training', 'stats'); return true; }

    if (act === 'hist-sort') { tState.historySortBy = el.getAttribute('data-val'); refresh(); return true; }
    if (act === 'open-day') { tState.selectedDayId = el.getAttribute('data-day'); refresh(); return true; }
    if (act === 'close-day') { tState.selectedDayId = null; refresh(); return true; }

    if (act === 'admin-edit-game' || act === 'admin-del-game' || act === 'admin-del-day') {
      const dayId = el.getAttribute('data-day');
      const gIdx = el.hasAttribute('data-idx') ? Number(el.getAttribute('data-idx')) : null;
      const day = (appState.trainingDays || []).find(d => d.id === dayId);
      if (!day) return true;
      const titleMap = {
        'admin-edit-game': 'Spiel bearbeiten (Super-Admin)',
        'admin-del-game': 'Spiel löschen (Super-Admin)',
        'admin-del-day': 'Trainingstag löschen (Super-Admin)'
      };
      openModal({
        title: titleMap[act],
        bodyHtml: `
          <p class="pb-muted">Bitte Super-Admin-Passwort eingeben:</p>
          <input type="password" id="v5-sa-pw" class="pb-input" placeholder="Passwort" />
          <div id="v5-sa-err" class="inline-error"></div>
        `,
        confirmText: act === 'admin-edit-game' ? 'Freischalten' : 'Endgültig löschen',
        danger: act !== 'admin-edit-game',
        onConfirm: () => {
          const pw = (document.getElementById('v5-sa-pw')?.value || '').trim();
          if (pw.toLowerCase() !== 'supermarius') {
            const err = document.getElementById('v5-sa-err');
            if (err) err.textContent = 'Falsches Super-Admin-Passwort!';
            return;
          }
          if (act === 'admin-edit-game' && gIdx !== null && day.games?.[gIdx]) {
            const g = day.games[gIdx];
            tState.editingCtx = { dayId: day.id, gameIdx: gIdx, gameNumber: g.gameNumber || gIdx + 1 };
            if (Array.isArray(g.frames) && g.frames.length) {
              tState.recMode = 'pindeck';
              tState.frames = g.frames.map((src, i) => ({
                frameNumber: i + 1,
                rolls: [...(src.rolls || [])],
                standingRoll1: [...(src.standingRoll1 || src.standingRolls?.[0] || [])],
                standingRoll2: [...(src.standingRoll2 || src.standingRolls?.[1] || [])],
                standingRoll3: [...(src.standingRoll3 || src.standingRolls?.[2] || [])],
                isStrike: !!src.isStrike, isSpare: !!src.isSpare, isOpen: !!src.isOpen, score: src.score ?? null
              }));
              const openIdx = tState.frames.findIndex(f => !f.rolls.length);
              tState.frameIdx = openIdx >= 0 ? openIdx + 1 : 11;
              tState.rollIdx = 1;
            } else {
              tState.recMode = 'quick';
              tState.frames = createEmptyFrames();
              tState.quickScoreInput = String(g.totalPins ?? '');
            }
            closeModal();
            jumpToPage('training', 'record');
            return;
          }
          if (act === 'admin-del-game' && gIdx !== null && Array.isArray(day.games) && day.games.length > 1) {
            day.games.splice(gIdx, 1);
            day.games.forEach((x, i) => { x.gameNumber = i + 1; });
            day._modifiedAt = Date.now();
          } else {
            appState.deletedTrainingDayIds = appState.deletedTrainingDayIds || [];
            if (!appState.deletedTrainingDayIds.includes(day.id)) appState.deletedTrainingDayIds.push(day.id);
            appState.trainingDays = appState.trainingDays.filter(d => d.id !== day.id);
            tState.selectedDayId = null;
          }
          if (typeof global.saveAppState === 'function') global.saveAppState(appState);
          closeModal();
          showToast('Änderung gespeichert');
          refresh();
        }
      });
      setTimeout(() => document.getElementById('v5-sa-pw')?.focus(), 50);
      return true;
    }

    if (act === 'reset-edit-frames') {
      tState.frames = createEmptyFrames();
      tState.frameIdx = 1;
      tState.rollIdx = 1;
      tState.standingPins = [];
      refresh();
      return true;
    }

    if (act === 'cancel-edit-saved') {
      const targetDay = tState.editingCtx?.dayId || null;
      tState.editingCtx = null;
      tState.frames = createEmptyFrames();
      tState.frameIdx = 1;
      tState.rollIdx = 1;
      tState.selectedDayId = targetDay;
      jumpToPage('training', 'history');
      return true;
    }

    if (act === 'save-edit-saved') {
      const ctxEd = tState.editingCtx;
      const day = ctxEd && (appState.trainingDays || []).find(d => d.id === ctxEd.dayId);
      if (!day || !day.games?.[ctxEd.gameIdx]) return true;
      let totalPins = 0, frames = null;
      if (tState.recMode === 'quick') {
        const val = parseInt(document.getElementById('v5-quick-score')?.value || tState.quickScoreInput, 10);
        if (isNaN(val) || val < 0 || val > 300) { showToast('Bitte gültige Holzzahl (0–300) eingeben.'); return true; }
        totalPins = val;
      } else {
        totalPins = computeScoresForFrames(tState.frames);
        frames = JSON.parse(JSON.stringify(tState.frames));
      }
      day.games[ctxEd.gameIdx] = { gameNumber: ctxEd.gameNumber, mode: tState.recMode, totalPins, frames };
      day._modifiedAt = Date.now();
      if (typeof global.saveAppState === 'function') global.saveAppState(appState);
      tState.editingCtx = null;
      tState.frames = createEmptyFrames();
      tState.frameIdx = 1;
      tState.rollIdx = 1;
      tState.selectedDayId = day.id;
      showToast('Spiel aktualisiert');
      jumpToPage('training', 'history');
      return true;
    }

    if (act === 'club-sort') { tState.clubSortBy = el.getAttribute('data-val'); refresh(); return true; }
    if (act === 'cmp-step') { tState.compareIdx += Number(el.getAttribute('data-val')) || 0; refresh(); return true; }
    if (act === 'open-oil') { tState.selectedOilIdx = Number(el.getAttribute('data-idx')); refresh(); return true; }
    if (act === 'close-oil') { tState.selectedOilIdx = null; refresh(); return true; }

    return false;
  };

  const handleInput = (target, ctx) => {
    if (target.id === 'v5-login-search') {
      tState.loginSearch = target.value || '';
      const chips = document.getElementById('v5-login-chips');
      if (chips) {
        const members = getMembers(ctx.appState);
        const q = tState.loginSearch.trim().toLowerCase();
        const filtered = members.filter(m => !q || (m.name || '').toLowerCase().includes(q));
        chips.innerHTML = filtered.map(m => `
          <button type="button" class="login-player-chip ${m.id === tState.loginCandidateId ? 'selected' : ''}" data-tact="pick-login-player" data-id="${esc(m.id)}">
            ${esc(typeof global.formatPlayerDisplayName === 'function' ? global.formatPlayerDisplayName(m) : m.name)}
          </button>
        `).join('') || '<span class="pb-muted">Kein Mitglied gefunden.</span>';
      }
      return true;
    }
    if (target.id === 'v5-quick-score') {
      tState.quickScoreInput = target.value;
      return true;
    }
    return false;
  };

  const handleChange = (target, ctx) => {
    const act = target.getAttribute('data-tact');
    if (act === 'set-pyear') { tState.playerYear = target.value; ctx.refresh(); return true; }
    if (act === 'set-poil') { tState.playerOil = target.value; ctx.refresh(); return true; }
    if (act === 'set-cyear') { tState.clubYear = target.value; ctx.refresh(); return true; }
    if (act === 'set-coil') { tState.clubOil = target.value; ctx.refresh(); return true; }
    if (act === 'cmp-pick') { tState.compareIdx = Number(target.value) || 0; ctx.refresh(); return true; }
    return false;
  };

  global.V5Training = {
    PAGES,
    render,
    afterRender,
    handleAction,
    handleInput,
    handleChange,
    resetLoginView: () => { tState.loginCandidateId = ''; tState.loginSearch = ''; tState.loginError = ''; }
  };
})(window);
