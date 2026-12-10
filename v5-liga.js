/**
 * PaderBowler v5 — Liga SPA Module
 * Implementiert alle 5 Liga-Seiten (Variante B Kompakt-Liste & Fokus-Tabs):
 * Mannschaften, Spieltag erfassen, Diagramme, Awards & Kader, PDF-Bericht.
 */
(function (global) {
  'use strict';

  const PAGES = [
    { id: 'teams', title: 'Mannschaften' },
    { id: 'matchday', title: 'Spieltag erfassen' },
    { id: 'charts', title: 'Diagramme' },
    { id: 'awards', title: 'Awards & Kader' },
    { id: 'pdf', title: 'PDF-Bericht' }
  ];

  const lState = {
    seasonId: '',
    teamId: '',
    chartScope: 'team', // 'team' | 'club'
    mdNum: 1,
    gameNum: 1,
    awardsSub: 'awards', // 'awards' | 'urkunde' | 'ceremony' | 'kader'
    selectedUrkundeKey: '',
    ceremonyIdx: 0,
    pdfMode: 'matchday', // 'matchday' | 'season'
    openTeamMenuId: null
  };

  let formChartInst = null;
  let centerChartInst = null;

  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const syncSelection = (appState) => {
    const seasons = Array.isArray(appState.seasons) && appState.seasons.length
      ? appState.seasons
      : [{ id: 's_2026', name: '2026/2027' }];
    if (!lState.seasonId || !seasons.some(s => s.id === lState.seasonId)) {
      lState.seasonId = appState.activeSeasonId || appState.currentSeasonId || seasons[0].id;
    }
    const visibleTeams = (appState.teams || []).filter(t => !t.seasonId || t.seasonId === lState.seasonId);
    const pool = visibleTeams.length ? visibleTeams : (appState.teams || []);
    const storedTeam = localStorage.getItem('paderbowler_active_team');
    if (!lState.teamId || !pool.some(t => t.id === lState.teamId)) {
      lState.teamId = (storedTeam && pool.some(t => t.id === storedTeam)) ? storedTeam : (pool[0]?.id || '');
    }
    return { seasons, visibleTeams: pool, activeTeam: pool.find(t => t.id === lState.teamId) || null };
  };

  const getTeamMatchdaysSafe = (teamId) => (typeof global.getTeamMatchdays === 'function' ? global.getTeamMatchdays(teamId) : {}) || {};

  const persistMatchdaysAndTeam = (appState, team, mds) => {
    if (!team) return;
    if (typeof global.saveTeamMatchdays === 'function') {
      global.saveTeamMatchdays(team.id, mds);
    } else {
      localStorage.setItem(`paderbowler_matchdays_${team.id}`, JSON.stringify(mds));
    }
    let totalPins = 0, totalGames = 0, played = 0, wins = 0, draws = 0, losses = 0;
    Object.values(mds).forEach(md => {
      let has = false;
      for (let g = 1; g <= 5; g++) {
        const opp = md.gameOpponents?.[g] || { pins: 0 };
        const lu = md.gameLineups?.[g] || [];
        let our = 0;
        lu.forEach(pId => { our += md.gamePlayerPins?.[g]?.[pId] || 0; });
        if (our > 0) {
          has = true;
          totalPins += our;
          totalGames += lu.length;
          if (opp.pins > 0) {
            if (our > opp.pins) wins++;
            else if (our === opp.pins) draws++;
            else losses++;
          }
        }
      }
      if (has) played++;
    });
    team.matchdaysCount = played;
    team.totalPins = totalPins;
    team.points = `${wins * 2 + draws} : ${losses * 2 + draws}`;
    team.average = totalGames > 0 ? parseFloat((totalPins / totalGames).toFixed(2)) : 0;
    if (typeof global.saveAppState === 'function') global.saveAppState(appState);
  };

  const getTeamRosterPlayers = (appState, team) => {
    const all = Array.isArray(appState.players) ? appState.players : [];
    if (!team || !Array.isArray(team.playerIds) || !team.playerIds.length) return all.slice(0, 6);
    return team.playerIds.map(id => all.find(p => p.id === id)).filter(Boolean);
  };

  const isEmptyMatchday = (md) => {
    if (!md) return true;
    if (md._userCreated) return false;
    if (Array.isArray(md.presentPlayerIds) && md.presentPlayerIds.length > 0) return false;
    for (let g = 1; g <= 5; g++) {
      if ((md.gameOpponents?.[g]?.pins || 0) > 0) return false;
      const pinsObj = md.gamePlayerPins?.[g] || {};
      if (Object.values(pinsObj).some(v => Number(v) > 0)) return false;
    }
    if (md.matchdayTallies) {
      for (const t of Object.values(md.matchdayTallies)) {
        if ((t.bier || 0) + (t.miss || 0) + (t.gutter || 0) + (t.split || 0) + (t.open9 || 0) + (t.turkey || 0) > 0) {
          return false;
        }
      }
    }
    return true;
  };

  const getMatchdayPresentPool = (md) => {
    if (!md) return [];
    if (Array.isArray(md.presentPlayerIds)) return [...md.presentPlayerIds];
    const seen = new Set();
    for (let g = 1; g <= 5; g++) {
      (md.gameLineups?.[g] || []).forEach(pid => seen.add(pid));
      Object.entries(md.gamePlayerPins?.[g] || {}).forEach(([pid, v]) => {
        if (Number(v) > 0) seen.add(pid);
      });
    }
    return [...seen];
  };

  // =========================================================================
  // CONTEXT ROW IN HEADER (VARIANTE B: TEAM-CHIPS + SAISON)
  // =========================================================================
  const renderContextRow = (appState, activePageId) => {
    const { seasons, visibleTeams } = syncSelection(appState);
    return `
      <div class="liga-ctx-row">
        <div class="chip-strip">
          ${visibleTeams.map(t => `
            <button type="button" class="nav-pill-btn ${t.id === lState.teamId && (activePageId !== 'charts' || lState.chartScope !== 'club') ? 'active' : ''}" data-lact="pick-team" data-id="${esc(t.id)}">
              ${esc(t.name)}
            </button>
          `).join('')}
          ${activePageId === 'charts' ? `
            <button type="button" class="nav-pill-btn ${lState.chartScope === 'club' ? 'active' : ''}" data-lact="set-scope" data-val="club">Gesamtverein</button>
          ` : ''}
        </div>
        <select class="pb-select-inline" data-lact="pick-season" aria-label="Saison">
          ${seasons.map(s => `<option value="${esc(s.id)}" ${s.id === lState.seasonId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
      </div>
    `;
  };

  // =========================================================================
  // PAGE 1: MANNSCHAFTEN (VARIANTE B KOMPAKT-LISTE)
  // =========================================================================
  const renderTeamsPage = (appState) => {
    const { seasons, visibleTeams } = syncSelection(appState);
    const seasonObj = seasons.find(s => s.id === lState.seasonId);
    const totalPinsClub = visibleTeams.reduce((s, t) => s + (t.totalPins || 0), 0);

    return `
      <div class="pb-card">
        <div class="pb-card-head">
          <div>
            <h2 class="pb-title">Mannschaften · ${esc(seasonObj?.name || '')}</h2>
            <div class="pb-muted">${(appState.centers || []).length} Center · ${(appState.players || []).length} Mitglieder · ${totalPinsClub.toLocaleString('de-DE')} Pins</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="pb-btn sm" data-lact="open-club-menu">⋮ Verein &amp; Saison</button>
          </div>
        </div>

        ${visibleTeams.length === 0 ? `<div class="pb-muted">Keine Mannschaften in dieser Saison angelegt.</div>` : `
          <div>
            ${visibleTeams.map(team => {
              const fin = typeof global.isTeamSeasonFinalized === 'function' && global.isTeamSeasonFinalized(team.id, appState);
              return `
                <div class="record-row ${team.id === lState.teamId ? 'active' : ''}" style="position:relative;">
                  <div style="min-width:160px;flex:1;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="text-transform:uppercase;font-size:0.95rem;">${esc(team.name)}</strong>
                      ${fin ? `<span class="meta-pill ok" style="font-size:0.66rem;padding:2px 7px;">Abgeschlossen</span>` : ''}
                    </div>
                    <div class="pb-muted">${esc(team.league || '')} · Punkte <strong>${esc(team.points || '0 : 0')}</strong> · Ø <strong>${team.average > 0 ? Number(team.average).toFixed(2) : '-'}</strong> · Pins ${team.totalPins > 0 ? Number(team.totalPins).toLocaleString('de-DE') : '-'}</div>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center;">
                    <button type="button" class="pb-btn sm primary" data-lact="jump-team-page" data-id="${esc(team.id)}" data-page="matchday">Erfassen</button>
                    <button type="button" class="pb-btn sm" data-lact="jump-team-page" data-id="${esc(team.id)}" data-page="charts">Diagramme</button>
                    <button type="button" class="pb-btn sm" data-lact="toggle-team-menu" data-id="${esc(team.id)}" aria-label="Optionen">⋮</button>
                  </div>
                  ${lState.openTeamMenuId === team.id ? `
                    <div class="menu-box">
                      <button type="button" class="menu-item" data-lact="jump-team-page" data-id="${esc(team.id)}" data-page="awards">Awards &amp; Kader</button>
                      <button type="button" class="menu-item" data-lact="jump-team-page" data-id="${esc(team.id)}" data-page="pdf">PDF-Bericht</button>
                      <button type="button" class="menu-item" data-lact="open-kader-direct" data-id="${esc(team.id)}">Kader bearbeiten</button>
                      ${!fin ? `<button type="button" class="menu-item" data-lact="finish-team-season" data-id="${esc(team.id)}">Saison abschließen</button>` : ''}
                      <button type="button" class="menu-item" style="color:var(--red);" data-lact="delete-team" data-id="${esc(team.id)}">Mannschaft löschen</button>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  };

  // =========================================================================
  // PAGE 2: SPIELTAG ERFASSEN
  // =========================================================================
  const renderMatchdayPage = (appState) => {
    const { activeTeam } = syncSelection(appState);
    if (!activeTeam) return `<div class="pb-card"><div class="pb-muted">Bitte zuerst eine Mannschaft auswählen.</div></div>`;

    const rawMds = getTeamMatchdaysSafe(activeTeam.id);
    // Leere Alt-Spieltage ohne Daten/Spieler ausfiltern (und ggf. bereinigen)
    const mds = {};
    let hadEmptyPruned = false;
    Object.keys(rawMds).forEach(k => {
      if (!isEmptyMatchday(rawMds[k])) mds[k] = rawMds[k];
      else hadEmptyPruned = true;
    });
    if (hadEmptyPruned && Object.keys(rawMds).length !== Object.keys(mds).length) {
      persistMatchdaysAndTeam(appState, activeTeam, mds);
    }

    const mdNums = Object.keys(mds).map(Number).sort((a, b) => a - b);
    if (mdNums.length && !mds[lState.mdNum]) lState.mdNum = mdNums[0];
    const md = (mdNums.length && mds[lState.mdNum]) ? mds[lState.mdNum] : null;
    const roster = getTeamRosterPlayers(appState, activeTeam);

    const tileHtml = `
      <div class="pb-card">
        <div class="pb-card-head">
          <div>
            <h2 class="pb-title">Spieltag erfassen · ${esc(activeTeam.name)}</h2>
            <div class="pb-muted">${esc(activeTeam.league || '')}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="pb-btn sm primary" data-lact="new-matchday">+ Spieltag anlegen</button>
            ${md ? `<button type="button" class="pb-btn sm" data-lact="open-wbu" ${md.isLocked ? 'disabled title="Spieltag gesperrt"' : ''}>WBU-Import</button>` : ''}
            ${md ? `<button type="button" class="pb-btn sm danger" data-lact="delete-matchday">Spieltag löschen</button>` : ''}
          </div>
        </div>
        ${mdNums.length === 0 ? `
          <div class="pb-muted">Noch keine Spieltage angelegt. Klicke oben auf <strong>+ Spieltag anlegen</strong>, um den ersten Spieltag zu erstellen.</div>
        ` : `
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(108px,1fr));gap:6px;">
            ${mdNums.map(n => {
              const curMd = mds[n];
              return `
                <button type="button" class="gd-tile ${n === lState.mdNum ? 'active' : ''}" style="padding:8px;text-align:center;" data-lact="pick-md" data-val="${n}">
                  <div style="font-weight:900;font-size:0.84rem;">Spieltag ${n}</div>
                  <div class="pb-muted" style="font-size:0.7rem;">${curMd.date ? esc(global.formatDate ? global.formatDate(curMd.date) : curMd.date) : 'Kein Datum'}</div>
                </button>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    if (!md) {
      return tileHtml;
    }

    const isLocked = !!md.isLocked;
    const presentIds = getMatchdayPresentPool(md);
    const presentSet = new Set(presentIds);
    const extraPresentPlayers = presentIds
      .filter(pid => !roster.some(r => r.id === pid))
      .map(pid => (appState.players || []).find(p => p.id === pid) || { id: pid, name: pid });
    const allSelectableForDay = [...roster, ...extraPresentPlayers];
    const poolPlayers = presentIds
      .map(pid => allSelectableForDay.find(p => p.id === pid) || (appState.players || []).find(p => p.id === pid) || { id: pid, name: pid });

    const gNum = lState.gameNum;
    const lineup = (md.gameLineups?.[gNum] || []).filter(pid => presentSet.has(pid) || (md.gamePlayerPins?.[gNum]?.[pid] || 0) > 0);
    const opp = md.gameOpponents?.[gNum] || { name: '', pins: 0 };
    const pinsMap = md.gamePlayerPins?.[gNum] || {};
    const ourPins = lineup.reduce((s, pid) => s + (pinsMap[pid] || 0), 0);
    const ptText = (ourPins > 0 && opp.pins > 0) ? (ourPins > opp.pins ? '2 : 0' : (ourPins === opp.pins ? '1 : 1' : '0 : 2')) : '- : -';
    const centers = appState.centers || [];
    const oppsList = activeTeam.opponents || [];

    return `
      ${tileHtml}

      <div class="pb-card" style="border-color:${isLocked ? 'var(--gold)' : 'var(--teal)'};">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <strong>${isLocked ? 'Spieltag gesperrt (Mannschafts-Passwort erforderlich)' : 'Eingabe freigeschaltet'}</strong>
            <div class="pb-muted">${esc(global.formatDate ? global.formatDate(md.date) : md.date)} · ${esc(centers.find(c => c.id === md.centerId)?.name || 'Anlage')}</div>
          </div>
          ${isLocked
            ? `<button type="button" class="pb-btn gold sm" data-lact="unlock-md">Mit Passwort freischalten</button>`
            : `<button type="button" class="pb-btn sm" data-lact="lock-md">Speichern &amp; Sperren</button>`}
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head">
          <div>
            <h3 class="pb-title">1. Anwesende Spieler am Spieltag (Spieler-Pool)</h3>
            <div class="pb-muted">${presentIds.length} Spieler für Spieltag ${md.number} ausgewählt</div>
          </div>
          <button type="button" class="pb-btn sm" data-lact="add-md-sub" ${isLocked ? 'disabled' : ''}>+ Ersatzspieler</button>
        </div>
        <div class="lineup-grid" style="margin-bottom:0;">
          ${allSelectableForDay.map(p => {
            const isPresent = presentSet.has(p.id);
            return `<button type="button" class="nav-pill-btn ${isPresent ? 'active' : ''}" data-lact="toggle-present" data-pid="${esc(p.id)}" ${isLocked ? 'disabled' : ''}>${isPresent ? '✓ ' : ''}${esc(global.formatPlayerDisplayName ? global.formatPlayerDisplayName(p) : p.name)}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head" style="margin-bottom:8px;">
          <h3 class="pb-title">2. Spiele 1–5 &amp; Aufstellung</h3>
        </div>
        <div class="chip-strip" style="margin-bottom:10px;">
          ${[1,2,3,4,5].map(g => `<button type="button" class="nav-pill-btn ${g === gNum ? 'active' : ''}" data-lact="pick-game" data-val="${g}">Spiel ${g}</button>`).join('')}
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:10px;">
          <div>
            <label class="pb-label">Gegner (Spiel ${gNum})</label>
            <select class="pb-select" data-lact="set-opp-name" ${isLocked ? 'disabled' : ''}>
              <option value="">-- Gegner wählen --</option>
              ${oppsList.map(o => `<option value="${esc(o)}" ${opp.name === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
              ${opp.name && !oppsList.includes(opp.name) ? `<option value="${esc(opp.name)}" selected>${esc(opp.name)}</option>` : ''}
            </select>
          </div>
          <div>
            <label class="pb-label">Gegner-Pins</label>
            <input type="number" class="pb-input" data-lact="set-opp-pins" value="${opp.pins || ''}" placeholder="0" ${isLocked ? 'disabled' : ''} />
          </div>
          <div>
            <label class="pb-label">Team-Summe &amp; Punkte</label>
            <div class="kpi-tile" style="padding:7px 10px;">
              <strong>${ourPins}</strong> vs <strong>${opp.pins || 0}</strong> · Punkte <strong>${ptText}</strong>
            </div>
          </div>
        </div>

        <div class="pb-label">Aufstellung Spiel ${gNum} aus Spieler-Pool (${lineup.length}/4 aktiv)</div>
        ${poolPlayers.length === 0 ? `
          <div class="pb-muted" style="margin-bottom:10px;">Bitte oben unter <strong>1. Anwesende Spieler am Spieltag</strong> zuerst die vorhandenen Spieler antippen.</div>
        ` : `
          <div class="lineup-grid">
            ${poolPlayers.map(p => {
              const active = lineup.includes(p.id);
              return `<button type="button" class="nav-pill-btn ${active ? 'active' : ''}" data-lact="toggle-lineup" data-pid="${esc(p.id)}" ${isLocked ? 'disabled' : ''}>${esc(global.formatPlayerDisplayName ? global.formatPlayerDisplayName(p) : p.name)}</button>`;
            }).join('')}
          </div>
        `}

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;">
          ${lineup.map(pid => {
            const p = allSelectableForDay.find(x => x.id === pid) || (appState.players || []).find(x => x.id === pid) || { id: pid, name: pid };
            const val = pinsMap[pid] || 0;
            const flag = val > 210 ? ' >210' : (val > 0 && val < 170 ? ' <170' : '');
            return `
              <div class="kpi-tile">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;">
                  <strong>${esc(p.name)}</strong>
                  <button type="button" class="pb-btn sm ${isLocked ? '' : 'primary'}" data-lact="open-tally" data-pid="${esc(pid)}">
                    ${isLocked ? 'Strichliste 🔒' : 'Strichliste'}
                  </button>
                </div>
                <div style="display:flex;gap:6px;align-items:center;">
                  <button type="button" class="pin-step-btn" data-lact="step-pin" data-pid="${esc(pid)}" data-d="-1" ${isLocked ? 'disabled' : ''}>▼</button>
                  <input type="number" min="0" max="300" class="pb-input" style="text-align:center;font-weight:900;font-size:1.05rem;" data-lact="inp-pin" data-pid="${esc(pid)}" value="${val || ''}" placeholder="0" ${isLocked ? 'disabled' : ''} />
                  <button type="button" class="pin-step-btn" data-lact="step-pin" data-pid="${esc(pid)}" data-d="1" ${isLocked ? 'disabled' : ''}>▲</button>
                </div>
                ${flag ? `<div class="pb-muted" style="margin-top:4px;color:var(--gold);font-weight:800;">Markierung:${flag}</div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  };

  // =========================================================================
  // PAGE 3: DIAGRAMME (TEAM ODER GESAMTVEREIN)
  // =========================================================================
  const renderChartsPage = (appState) => {
    const { visibleTeams, activeTeam } = syncSelection(appState);
    const isClub = lState.chartScope === 'club';
    const teamsToInspect = isClub ? visibleTeams : (activeTeam ? [activeTeam] : []);

    const mdAgg = {};
    const centerAgg = {};
    let allPins = 0, allGames = 0, highGame = 0;

    teamsToInspect.forEach(t => {
      const mds = getTeamMatchdaysSafe(t.id);
      Object.values(mds).forEach(md => {
        const cName = (appState.centers || []).find(c => c.id === md.centerId)?.name || 'Center';
        let mdPins = 0, mdGames = 0;
        for (let g = 1; g <= 5; g++) {
          (md.gameLineups?.[g] || []).forEach(pid => {
            const p = md.gamePlayerPins?.[g]?.[pid] || 0;
            if (p > 0) {
              mdPins += p; mdGames++; allPins += p; allGames++;
              if (p > highGame) highGame = p;
            }
          });
        }
        if (mdGames > 0) {
          if (!mdAgg[md.number]) mdAgg[md.number] = { num: md.number, pins: 0, games: 0 };
          mdAgg[md.number].pins += mdPins;
          mdAgg[md.number].games += mdGames;
          if (!centerAgg[cName]) centerAgg[cName] = { name: cName, pins: 0, games: 0 };
          centerAgg[cName].pins += mdPins;
          centerAgg[cName].games += mdGames;
        }
      });
    });

    const avg = allGames ? (allPins / allGames).toFixed(2) : '0.00';
    const centersList = Object.values(centerAgg).map(c => ({ ...c, avg: c.pins / c.games })).sort((a, b) => b.avg - a.avg);
    const evo = typeof global.calculateMultiSeasonEvolution === 'function' ? global.calculateMultiSeasonEvolution(null, appState) : [];

    return `
      <div class="pb-card">
        <div class="pb-card-head">
          <h2 class="pb-title">${isClub ? 'Vereins-Diagramme (Gesamtverein)' : `Diagramme · ${esc(activeTeam?.name || '')}`}</h2>
          <div style="display:flex;gap:5px;">
            <button type="button" class="nav-pill-btn ${!isClub ? 'active' : ''}" data-lact="set-scope" data-val="team">Team</button>
            <button type="button" class="nav-pill-btn ${isClub ? 'active' : ''}" data-lact="set-scope" data-val="club">Gesamtverein</button>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="kpi-tile highlight"><div class="kpi-label">Schnitt</div><div class="kpi-val">${avg}</div></div>
          <div class="kpi-tile"><div class="kpi-label">Gesamtpins</div><div class="kpi-val">${allPins.toLocaleString('de-DE')}</div></div>
          <div class="kpi-tile"><div class="kpi-label">Einsätze</div><div class="kpi-val">${allGames}</div></div>
          <div class="kpi-tile"><div class="kpi-label">High Game</div><div class="kpi-val">${highGame || '-'}</div></div>
        </div>
      </div>

      <div class="pb-card">
        <div class="pb-card-head"><h2 class="pb-title">Formkurven &amp; Bowlingcenter</h2></div>
        <div class="chart-box" style="margin-bottom:14px;"><canvas id="v5LigaFormCanvas"></canvas></div>
        <div class="chart-box"><canvas id="v5LigaCenterCanvas"></canvas></div>
      </div>

      ${centersList.length ? `
        <div class="pb-card">
          <div class="pb-card-head"><h2 class="pb-title">Bowlingcenter Übersicht</h2></div>
          <div class="table-scroll">
            <table class="pb-table">
              <thead><tr><th>Center</th><th class="num">Einsätze</th><th class="num">Pins</th><th class="num">Schnitt</th></tr></thead>
              <tbody>
                ${centersList.map(c => `<tr><td><strong>${esc(c.name)}</strong></td><td class="num">${c.games}</td><td class="num">${c.pins.toLocaleString('de-DE')}</td><td class="num"><strong>${c.avg.toFixed(2)}</strong></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      ${evo.length ? `
        <div class="pb-card">
          <div class="pb-card-head"><h2 class="pb-title">Mehrjahres-Trend</h2></div>
          <div class="table-scroll">
            <table class="pb-table">
              <thead><tr><th>Saison</th><th class="num">Teams</th><th class="num">Pins</th><th class="num">Schnitt</th></tr></thead>
              <tbody>
                ${evo.map(e => `<tr><td><strong>${esc(e.seasonName || e.seasonId)}</strong></td><td class="num">${e.teamsCount ?? '-'}</td><td class="num">${(e.totalPins || 0).toLocaleString('de-DE')}</td><td class="num"><strong>${e.clubAvg ? Number(e.clubAvg).toFixed(2) : '-'}</strong></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;
  };

  // =========================================================================
  // PAGE 4: AWARDS & KADER (VARIANTE B FOKUS-SUBTABS)
  // =========================================================================
  const renderAwardsPage = (appState) => {
    const { activeTeam } = syncSelection(appState);
    if (!activeTeam) return `<div class="pb-card"><div class="pb-muted">Bitte zuerst eine Mannschaft auswählen.</div></div>`;

    const locked = !(typeof global.isTeamSeasonFinalized === 'function' && global.isTeamSeasonFinalized(activeTeam.id, appState));
    const stats = typeof global.calculatePlayerStatsForTeam === 'function' ? global.calculatePlayerStatsForTeam(activeTeam.id, appState) : [];
    const defs = Array.isArray(global.AWARD_DEFINITIONS) ? global.AWARD_DEFINITIONS : [];
    const awardsWithWinners = defs.map(a => {
      const sorted = [...stats].sort((x, y) => (y[a.metricKey] || 0) - (x[a.metricKey] || 0));
      const top = sorted[0]?.[a.metricKey] || 0;
      const winners = sorted.filter(p => (p[a.metricKey] || 0) === top && top > 0);
      return { ...a, topScore: top, winnerNames: top > 0 ? winners.map(w => w.displayName || w.name).join(' & ') : 'Noch kein Wert', podium: sorted.slice(0, 3) };
    });

    if (!lState.selectedUrkundeKey && awardsWithWinners.length) lState.selectedUrkundeKey = awardsWithWinners[0].key || awardsWithWinners[0].title;
    const activeUrkunde = awardsWithWinners.find(a => (a.key || a.title) === lState.selectedUrkundeKey) || awardsWithWinners[0];
    const ceremonyAward = awardsWithWinners[lState.ceremonyIdx % Math.max(1, awardsWithWinners.length)];

    let body = '';
    if (lState.awardsSub === 'awards') {
      body = `
        ${locked ? `
          <div class="pb-card" style="border-color:var(--gold);">
            <div class="pb-card-head">
              <div><strong>Saison-Awards unter Verschluss</strong><div class="pb-muted">Werden mit Saisonabschluss für ${esc(activeTeam.name)} freigeschaltet.</div></div>
              <button type="button" class="pb-btn gold sm" data-lact="finish-team-season" data-id="${esc(activeTeam.id)}">Saison abschließen</button>
            </div>
          </div>
        ` : ''}
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
          ${awardsWithWinners.map(a => `
            <div class="kpi-tile">
              <div style="font-weight:900;font-size:0.9rem;">${esc(a.title)}</div>
              <div class="pb-muted" style="margin-bottom:6px;">${esc(a.subtitle || '')}</div>
              <div style="font-weight:900;color:${locked ? 'var(--gold)' : 'var(--green)'};">
                ${locked ? 'Geheim bis Saisonende' : `${esc(a.winnerNames)} (${a.topScore})`}
              </div>
            </div>
          `).join('')}
        </div>
      `;
    } else if (lState.awardsSub === 'urkunde') {
      body = activeUrkunde ? `
        <div class="filter-row">
          <select class="pb-select-inline" data-lact="pick-urkunde">
            ${awardsWithWinners.map(a => `<option value="${esc(a.key || a.title)}" ${(a.key || a.title) === (activeUrkunde.key || activeUrkunde.title) ? 'selected' : ''}>${esc(a.title)}</option>`).join('')}
          </select>
        </div>
        <div class="urkunde-box">
          <div style="font-size:0.75rem;font-weight:900;letter-spacing:0.12em;">EHRENURKUNDE</div>
          <h3 style="margin:8px 0;font-size:1.45rem;font-weight:900;">${esc(activeUrkunde.title)}</h3>
          <div style="font-size:0.9rem;margin-bottom:10px;">${esc(activeUrkunde.subtitle || '')}</div>
          <div style="font-size:1.35rem;font-weight:900;">${locked ? 'Noch unter Verschluss' : esc(activeUrkunde.winnerNames)}</div>
          <div style="font-size:0.84rem;margin-top:6px;">${esc(activeTeam.name)} · ${locked ? '' : `Wert: ${activeUrkunde.topScore}`}</div>
        </div>
      ` : `<div class="pb-muted">Keine Awards definiert.</div>`;
    } else if (lState.awardsSub === 'ceremony') {
      body = locked ? `<div class="pb-muted">Bitte zuerst die Saison abschließen, um die Siegerehrung zu starten.</div>` : (ceremonyAward ? `
        <div style="text-align:center;padding:12px;">
          <div class="pb-muted">Schritt ${(lState.ceremonyIdx % awardsWithWinners.length) + 1} von ${awardsWithWinners.length}</div>
          <h3 style="margin:6px 0;font-size:1.5rem;font-weight:900;color:var(--gold);">${esc(ceremonyAward.title)}</h3>
          <div style="font-size:1.3rem;font-weight:900;margin:8px 0;">${esc(ceremonyAward.winnerNames)}</div>
          <div class="pb-muted" style="margin-bottom:12px;">Wert: ${ceremonyAward.topScore}</div>
          <div style="display:flex;justify-content:center;gap:8px;">
            <button type="button" class="pb-btn" data-lact="ceremony-step" data-val="-1">◀ Zurück</button>
            <button type="button" class="pb-btn primary" data-lact="ceremony-step" data-val="1">Nächster ▶</button>
          </div>
        </div>
      ` : '');
    } else {
      const members = [...(appState.players || [])].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
      const squadSet = new Set(activeTeam.playerIds || []);
      body = `
        <div class="pb-card-head">
          <div class="pb-muted">Stamm- &amp; Ersatzspieler für <strong>${esc(activeTeam.name)}</strong> (${squadSet.size} gewählt)</div>
          <button type="button" class="pb-btn primary sm" data-lact="save-kader-inline">Kader speichern</button>
        </div>
        <div class="login-player-grid" style="max-height:320px;">
          ${members.map(m => `
            <label class="login-player-chip ${squadSet.has(m.id) ? 'selected' : ''}" style="display:inline-flex;align-items:center;gap:6px;">
              <input type="checkbox" class="v5-kader-chk" value="${esc(m.id)}" ${squadSet.has(m.id) ? 'checked' : ''} />
              <span>${esc(m.name)}</span>
            </label>
          `).join('')}
        </div>
      `;
    }

    return `
      <div class="pb-card">
        <div class="chip-strip" style="margin-bottom:12px;">
          ${[
            { k: 'awards', l: 'Awards' },
            { k: 'urkunde', l: 'Ehrenurkunde' },
            { k: 'ceremony', l: 'Zeremonie' },
            { k: 'kader', l: 'Kader' }
          ].map(s => `<button type="button" class="nav-pill-btn ${lState.awardsSub === s.k ? 'active' : ''}" data-lact="awards-sub" data-val="${s.k}">${s.l}</button>`).join('')}
        </div>
        ${body}
      </div>
    `;
  };

  // =========================================================================
  // PAGE 5: PDF-BERICHT (A4 & @MEDIA PRINT)
  // =========================================================================
  const renderPdfPage = (appState) => {
    const { seasons, activeTeam } = syncSelection(appState);
    if (!activeTeam) return `<div class="pb-card"><div class="pb-muted">Bitte zuerst eine Mannschaft auswählen.</div></div>`;

    const seasonName = seasons.find(s => s.id === lState.seasonId)?.name || '';
    const mds = getTeamMatchdaysSafe(activeTeam.id);
    const mdNums = Object.keys(mds).map(Number).sort((a, b) => a - b);
    const md = mds[lState.mdNum] || (mdNums.length ? mds[mdNums[0]] : null);
    const roster = getTeamRosterPlayers(appState, activeTeam);

    let tableRowsHtml = '';
    let tallyHtml = '';
    let mdSummary = { pins: 0, games: 0, wins: 0, draws: 0, losses: 0, centerName: '' };
    let oppRowHtml = '';

    if (md && lState.pdfMode === 'matchday') {
      mdSummary.centerName = (appState.centers || []).find(c => c.id === md.centerId)?.name || 'Bowling-Anlage';
      const playerTotals = {};
      roster.forEach(p => { playerTotals[p.id] = { name: p.name, games: ['-', '-', '-', '-', '-'], sum: 0, count: 0 }; });
      const teamSums = [0, 0, 0, 0, 0];
      const oppCells = [];
      let grandSum = 0, grandGames = 0;

      for (let g = 1; g <= 5; g++) {
        let gOur = 0;
        (md.gameLineups?.[g] || []).forEach(pid => {
          const val = md.gamePlayerPins?.[g]?.[pid] || 0;
          if (!playerTotals[pid]) playerTotals[pid] = { name: pid, games: ['-', '-', '-', '-', '-'], sum: 0, count: 0 };
          if (val > 0) {
            playerTotals[pid].games[g - 1] = val;
            playerTotals[pid].sum += val;
            playerTotals[pid].count++;
            teamSums[g - 1] += val;
            gOur += val;
            grandSum += val;
            grandGames++;
          }
        });
        const oppObj = md.gameOpponents?.[g] || { name: '', pins: 0 };
        const oppPins = oppObj.pins || 0;
        if (gOur > 0 && oppPins > 0) {
          if (gOur > oppPins) mdSummary.wins++;
          else if (gOur === oppPins) mdSummary.draws++;
          else mdSummary.losses++;
        }
        oppCells.push(oppPins > 0 ? `${oppPins}` : '-');
      }
      mdSummary.pins = grandSum;
      mdSummary.games = grandGames;

      tableRowsHtml = Object.values(playerTotals).filter(r => r.count > 0).map(r => `
        <tr>
          <td><strong>${esc(r.name)}</strong></td>
          ${r.games.map(v => `<td>${v}</td>`).join('')}
          <td><strong>${r.sum}</strong></td>
          <td><strong>${(r.sum / r.count).toFixed(2)}</strong></td>
        </tr>
      `).join('') + `
        <tr class="a4-sum-row">
          <td>Mannschafts-Summe</td>
          ${teamSums.map(s => `<td>${s || '-'}</td>`).join('')}
          <td>${grandSum}</td>
          <td>${grandGames ? (grandSum / grandGames).toFixed(2) : '-'}</td>
        </tr>
      `;

      if (oppCells.some(c => c !== '-')) {
        oppRowHtml = `
          <tr>
            <td>Gegner-Pins</td>
            ${oppCells.map(c => `<td>${c}</td>`).join('')}
            <td>-</td>
            <td>-</td>
          </tr>
        `;
      }

      const tSum = { miss: 0, bier: 0, gutter: 0, split: 0, open9: 0, turkey: 0 };
      Object.values(md.matchdayTallies || {}).forEach(tl => {
        Object.keys(tSum).forEach(k => { tSum[k] += (tl[k] || 0); });
      });
      tallyHtml = `Räumfehler: <strong>${tSum.miss}</strong> &nbsp;|&nbsp; Bierframe: <strong>${tSum.bier}</strong> &nbsp;|&nbsp; Gutter: <strong>${tSum.gutter}</strong> &nbsp;|&nbsp; Split ≤50%: <strong>${tSum.split}</strong> &nbsp;|&nbsp; 9. Frame offen: <strong>${tSum.open9}</strong> &nbsp;|&nbsp; Drilling: <strong>${tSum.turkey}</strong>`;
    }

    const mdPtsWon = mdSummary.wins * 2 + mdSummary.draws;
    const mdPtsLost = mdSummary.losses * 2 + mdSummary.draws;
    const mdAvgStr = mdSummary.games ? (mdSummary.pins / mdSummary.games).toFixed(2) : '-';

    return `
      <div class="pb-card no-print">
        <div class="pb-card-head">
          <div>
            <h2 class="pb-title">PDF- &amp; Druck-Bericht · ${esc(activeTeam.name)}</h2>
            <div class="pb-muted">Kopfzeile &amp; Steuerelemente werden beim Drucken ausgeblendet.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <select class="pb-select-inline" data-lact="pdf-md">
              ${(mdNums.length ? mdNums : [1]).map(n => `<option value="${n}" ${n === lState.mdNum ? 'selected' : ''}>Spieltag ${n}</option>`).join('')}
            </select>
            <button type="button" class="pb-btn primary sm" data-lact="print-pdf">Als PDF drucken</button>
            <button type="button" class="pb-btn sm" data-lact="copy-report-mail">Text für E-Mail kopieren</button>
          </div>
        </div>
      </div>

      <div class="a4-scroll-wrap">
        <div class="a4-sheet a4-page">
          <div class="a4-header-band">
            <div>
              <div class="a4-sub">Pader-Bowler 06 e.V. · Offizieller Spieltagsbericht</div>
              <h2 style="margin:3px 0 0;font-size:1.3rem;font-weight:900;color:#000000;text-transform:uppercase;">${esc(activeTeam.name)} — ${esc(activeTeam.league || '')}</h2>
            </div>
            <div style="text-align:right;font-size:0.86rem;color:#000000;">
              <strong>${md ? `Spieltag ${md.number}` : 'Kein Spieltag'}</strong><br/>
              ${md?.date ? esc(global.formatDate ? global.formatDate(md.date) : md.date) : ''} · Saison ${esc(seasonName)}
            </div>
          </div>

          ${!tableRowsHtml ? `<p style="margin-top:16px;font-size:0.92rem;font-weight:700;color:#111827;">Für diesen Spieltag liegen noch keine eingetragenen Pins vor.</p>` : `
            <div class="a4-meta-grid">
              <div class="a4-meta-box"><div class="a4-meta-label">Anlage</div><div class="a4-meta-val" style="font-size:0.84rem;">${esc(mdSummary.centerName)}</div></div>
              <div class="a4-meta-box"><div class="a4-meta-label">Spielpunkte</div><div class="a4-meta-val">${mdPtsWon} : ${mdPtsLost}</div></div>
              <div class="a4-meta-box"><div class="a4-meta-label">Gesamtpins</div><div class="a4-meta-val">${mdSummary.pins.toLocaleString('de-DE')}</div></div>
              <div class="a4-meta-box"><div class="a4-meta-label">Mannschaftsschnitt</div><div class="a4-meta-val">${mdAvgStr}</div></div>
            </div>

            <table class="a4-table">
              <thead><tr><th>Spieler</th><th>Sp 1</th><th>Sp 2</th><th>Sp 3</th><th>Sp 4</th><th>Sp 5</th><th>Summe</th><th>Schnitt</th></tr></thead>
              <tbody>${tableRowsHtml}${oppRowHtml}</tbody>
            </table>
            <div class="a4-tally-box">
              <strong>Strichliste Spieltag ${md.number}:</strong><br/>${tallyHtml}
            </div>
          `}
        </div>
      </div>
    `;
  };

  // =========================================================================
  // CHART.JS POST-RENDER
  // =========================================================================
  const afterRender = (pageId, appState) => {
    if (pageId !== 'charts' || typeof global.Chart === 'undefined') return;
    const { visibleTeams, activeTeam } = syncSelection(appState);
    const isClub = lState.chartScope === 'club';
    const teams = isClub ? visibleTeams : (activeTeam ? [activeTeam] : []);

    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const txtColor = isDark ? '#e2e8f0' : '#0f172a';
    const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
    const palette = ['#38b2ac', '#f6ad55', '#4299e1', '#68d391', '#fc8181'];

    const mdNums = [1,2,3,4,5,6,7,8,9];
    const datasets = [];
    teams.forEach((t, idx) => {
      const mds = getTeamMatchdaysSafe(t.id);
      const pts = mdNums.map(n => {
        const md = mds[n];
        if (!md) return null;
        let pins = 0, games = 0;
        for (let g = 1; g <= 5; g++) {
          (md.gameLineups?.[g] || []).forEach(pid => {
            const p = md.gamePlayerPins?.[g]?.[pid] || 0;
            if (p > 0) { pins += p; games++; }
          });
        }
        return games ? parseFloat((pins / games).toFixed(2)) : null;
      });
      if (pts.some(v => v !== null)) {
        datasets.push({ label: t.name, data: pts, borderColor: palette[idx % palette.length], tension: 0.25, spanGaps: true });
      }
    });

    const formCanvas = document.getElementById('v5LigaFormCanvas');
    if (formCanvas) {
      if (formChartInst) formChartInst.destroy();
      formChartInst = new global.Chart(formCanvas.getContext('2d'), {
        type: 'line',
        data: { labels: mdNums.map(n => `ST ${n}`), datasets: datasets.length ? datasets : [{ label: 'Keine Daten', data: [], borderColor: '#38b2ac' }] },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: txtColor } } },
          scales: { x: { ticks: { color: txtColor }, grid: { color: gridColor } }, y: { ticks: { color: txtColor }, grid: { color: gridColor } } }
        }
      });
    }

    const centerMap = {};
    teams.forEach(t => {
      Object.values(getTeamMatchdaysSafe(t.id)).forEach(md => {
        const cName = (appState.centers || []).find(c => c.id === md.centerId)?.name?.split(',')[0] || 'Center';
        for (let g = 1; g <= 5; g++) {
          (md.gameLineups?.[g] || []).forEach(pid => {
            const p = md.gamePlayerPins?.[g]?.[pid] || 0;
            if (p > 0) {
              if (!centerMap[cName]) centerMap[cName] = { pins: 0, games: 0 };
              centerMap[cName].pins += p; centerMap[cName].games++;
            }
          });
        }
      });
    });

    const centerCanvas = document.getElementById('v5LigaCenterCanvas');
    if (centerCanvas) {
      if (centerChartInst) centerChartInst.destroy();
      const cKeys = Object.keys(centerMap);
      centerChartInst = new global.Chart(centerCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: cKeys.length ? cKeys : ['Keine Centerdaten'],
          datasets: [{ label: 'Schnitt je Bowlingcenter', data: cKeys.length ? cKeys.map(k => +(centerMap[k].pins / centerMap[k].games).toFixed(2)) : [0], backgroundColor: '#4299e1' }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: txtColor } } },
          scales: { x: { ticks: { color: txtColor }, grid: { color: gridColor } }, y: { ticks: { color: txtColor }, grid: { color: gridColor } } }
        }
      });
    }
  };

  // =========================================================================
  // RENDER & EVENT HANDLER
  // =========================================================================
  const render = (pageId, appState) => {
    if (pageId === 'teams') return renderTeamsPage(appState);
    if (pageId === 'matchday') return renderMatchdayPage(appState);
    if (pageId === 'charts') return renderChartsPage(appState);
    if (pageId === 'awards') return renderAwardsPage(appState);
    if (pageId === 'pdf') return renderPdfPage(appState);
    return renderTeamsPage(appState);
  };

  const handleAction = (el, ctx) => {
    const { appState, refresh, openModal, closeModal, showToast, jumpToPage } = ctx;
    const act = el.getAttribute('data-lact');
    const { activeTeam } = syncSelection(appState);

    if (act === 'pick-team') {
      lState.teamId = el.getAttribute('data-id');
      lState.chartScope = 'team';
      localStorage.setItem('paderbowler_active_team', lState.teamId);
      refresh();
      return true;
    }
    if (act === 'set-scope') { lState.chartScope = el.getAttribute('data-val'); refresh(); return true; }
    if (act === 'jump-team-page') {
      lState.teamId = el.getAttribute('data-id');
      lState.openTeamMenuId = null;
      localStorage.setItem('paderbowler_active_team', lState.teamId);
      jumpToPage('liga', el.getAttribute('data-page'));
      return true;
    }
    if (act === 'toggle-team-menu') {
      const id = el.getAttribute('data-id');
      lState.openTeamMenuId = lState.openTeamMenuId === id ? null : id;
      refresh();
      return true;
    }
    if (act === 'open-kader-direct') {
      lState.teamId = el.getAttribute('data-id');
      lState.openTeamMenuId = null;
      lState.awardsSub = 'kader';
      jumpToPage('liga', 'awards');
      return true;
    }

    if (act === 'open-club-menu') {
      openModal({
        title: 'Verein & Saison verwalten',
        hideFooter: true,
        bodyHtml: `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="pb-btn primary" data-lact="add-season-prompt">+ Neue Saison (Super-Admin)</button>
            <button type="button" class="pb-btn" data-lact="add-team-prompt">+ Neue Mannschaft</button>
            <button type="button" class="pb-btn" data-lact="backup-json">JSON Backup exportieren</button>
            <button type="button" class="pb-btn" data-lact="open-cloud-cfg">Cloud-Sync Einstellungen</button>
            <button type="button" class="pb-btn danger" data-lact="del-season-prompt">Aktive Saison löschen (Super-Admin)</button>
          </div>
        `
      });
      return true;
    }

    if (act === 'backup-json') {
      if (typeof global.exportAllAppDataAsJson === 'function') {
        const json = global.exportAllAppDataAsJson();
        const blob = new Blob([json], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `paderbowler-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        showToast('Backup heruntergeladen');
      }
      closeModal();
      return true;
    }

    if (act === 'open-cloud-cfg') {
      closeModal();
      if (typeof global.openCloudSyncModal === 'function') global.openCloudSyncModal();
      return true;
    }

    if (act === 'add-season-prompt') {
      openModal({
        title: 'Neue Saison anlegen (Super-Admin)',
        bodyHtml: `
          <label class="pb-label">Saisonname (z. B. 2027/2028)</label>
          <input type="text" id="v5-new-sname" class="pb-input" placeholder="2027/2028" style="margin-bottom:10px;" />
          <label class="pb-label">Super-Admin-Passwort</label>
          <input type="password" id="v5-sa-s-pw" class="pb-input" placeholder="Passwort" />
          <div id="v5-sa-s-err" class="inline-error"></div>
        `,
        confirmText: 'Anlegen',
        onConfirm: () => {
          const name = (document.getElementById('v5-new-sname')?.value || '').trim();
          const pw = (document.getElementById('v5-sa-s-pw')?.value || '').trim();
          if (pw.toLowerCase() !== 'supermarius') { document.getElementById('v5-sa-s-err').textContent = 'Falsches Super-Admin-Passwort!'; return; }
          if (!name) { document.getElementById('v5-sa-s-err').textContent = 'Bitte Saisonname eingeben.'; return; }
          const newId = `s_${Date.now()}`;
          if (!Array.isArray(appState.seasons)) appState.seasons = [];
          appState.seasons.push({ id: newId, name });
          appState.activeSeasonId = newId;
          appState.currentSeasonId = newId;
          lState.seasonId = newId;
          if (typeof global.saveAppState === 'function') global.saveAppState(appState);
          closeModal();
          showToast(`Saison ${name} angelegt`);
          refresh();
        }
      });
      return true;
    }

    if (act === 'add-team-prompt') {
      openModal({
        title: 'Neue Mannschaft anlegen',
        bodyHtml: `
          <label class="pb-label">Teamname</label>
          <input type="text" id="v5-tname" class="pb-input" placeholder="Pader-Bowler 5" style="margin-bottom:8px;" />
          <label class="pb-label">Liga</label>
          <input type="text" id="v5-tleague" class="pb-input" placeholder="Bezirksliga" style="margin-bottom:8px;" />
          <label class="pb-label">Mannschafts-Passwort</label>
          <input type="text" id="v5-tpw" class="pb-input" placeholder="paderbowler5" />
        `,
        confirmText: 'Mannschaft anlegen',
        onConfirm: () => {
          const name = (document.getElementById('v5-tname')?.value || '').trim();
          const league = (document.getElementById('v5-tleague')?.value || '').trim();
          const pw = (document.getElementById('v5-tpw')?.value || '').trim() || 'paderbowler';
          if (!name) return;
          const newTeam = {
            id: `team_custom_${Date.now()}`, name, league, seasonId: lState.seasonId, password: pw,
            playerIds: [], opponents: [], points: '0 : 0', average: 0, totalPins: 0, matchdaysCount: 0
          };
          appState.teams.push(newTeam);
          lState.teamId = newTeam.id;
          if (typeof global.saveAppState === 'function') global.saveAppState(appState);
          closeModal();
          showToast(`${name} angelegt`);
          refresh();
        }
      });
      return true;
    }

    if (act === 'del-season-prompt') {
      openModal({
        title: 'Aktive Saison löschen (Super-Admin)',
        danger: true,
        bodyHtml: `
          <p class="pb-muted">Super-Admin-Passwort eingeben, um die gewählte Saison zu löschen:</p>
          <input type="password" id="v5-sa-del-s" class="pb-input" placeholder="Passwort" />
          <div id="v5-sa-del-err" class="inline-error"></div>
        `,
        confirmText: 'Saison löschen',
        onConfirm: () => {
          const pw = (document.getElementById('v5-sa-del-s')?.value || '').trim();
          if (pw.toLowerCase() !== 'supermarius') { document.getElementById('v5-sa-del-err').textContent = 'Falsches Passwort!'; return; }
          if ((appState.seasons || []).length <= 1) { document.getElementById('v5-sa-del-err').textContent = 'Mindestens eine Saison muss bestehen bleiben.'; return; }
          appState.seasons = appState.seasons.filter(s => s.id !== lState.seasonId);
          appState.teams = (appState.teams || []).filter(t => t.seasonId !== lState.seasonId);
          lState.seasonId = appState.seasons[0].id;
          if (typeof global.saveAppState === 'function') global.saveAppState(appState);
          closeModal();
          showToast('Saison gelöscht');
          refresh();
        }
      });
      return true;
    }

    if (act === 'finish-team-season') {
      const targetId = el.getAttribute('data-id');
      lState.openTeamMenuId = null;
      openModal({
        title: 'Saison offiziell abschließen',
        bodyHtml: `
          <p class="pb-muted">Mannschafts-Passwort (oder Super-Admin) eingeben, um Awards &amp; Zeremonie freizuschalten:</p>
          <input type="password" id="v5-fin-pw" class="pb-input" placeholder="Passwort" />
          <div id="v5-fin-err" class="inline-error"></div>
        `,
        confirmText: 'Saison abschließen',
        onConfirm: () => {
          const pw = (document.getElementById('v5-fin-pw')?.value || '').trim();
          const res = typeof global.finalizeTeamSeason === 'function' ? global.finalizeTeamSeason(targetId, pw, appState) : { success: false };
          if (!res.success && pw.toLowerCase() !== 'supermarius') {
            document.getElementById('v5-fin-err').textContent = res.message || 'Falsches Passwort!';
            return;
          }
          if (!res.success && pw.toLowerCase() === 'supermarius') {
            if (!Array.isArray(appState.finalizedTeamIds)) appState.finalizedTeamIds = [];
            if (!appState.finalizedTeamIds.includes(targetId)) appState.finalizedTeamIds.push(targetId);
            if (typeof global.saveAppState === 'function') global.saveAppState(appState);
          }
          closeModal();
          showToast('Saison abgeschlossen!');
          refresh();
        }
      });
      return true;
    }

    if (act === 'delete-team') {
      const targetId = el.getAttribute('data-id');
      const team = (appState.teams || []).find(t => t.id === targetId);
      lState.openTeamMenuId = null;
      if (!team) return true;
      openModal({
        title: `Mannschaft löschen: ${team.name}`,
        danger: true,
        bodyHtml: `
          <p class="pb-muted">Bitte Lösch-Passwort (<code>12345</code> oder <code>SuperMarius</code>) eingeben:</p>
          <input type="password" id="v5-del-tpw" class="pb-input" placeholder="Passwort" />
          <div id="v5-del-terr" class="inline-error"></div>
        `,
        confirmText: 'Löschen',
        onConfirm: () => {
          const pw = (document.getElementById('v5-del-tpw')?.value || '').trim();
          if (pw !== '12345' && pw.toLowerCase() !== 'supermarius') {
            document.getElementById('v5-del-terr').textContent = 'Falsches Passwort!';
            return;
          }
          appState.deletedTeamIds = appState.deletedTeamIds || [];
          if (!appState.deletedTeamIds.includes(targetId)) appState.deletedTeamIds.push(targetId);
          appState.teams = appState.teams.filter(t => t.id !== targetId);
          if (typeof global.saveAppState === 'function') global.saveAppState(appState);
          closeModal();
          showToast('Mannschaft gelöscht');
          refresh();
        }
      });
      return true;
    }

    if (act === 'pick-md') { lState.mdNum = Number(el.getAttribute('data-val')) || 1; refresh(); return true; }
    if (act === 'pick-game') { lState.gameNum = Number(el.getAttribute('data-val')) || 1; refresh(); return true; }

    if (act === 'new-matchday' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      let suggestedNum = 1;
      while (mds[suggestedNum]) suggestedNum++;
      const centers = appState.centers || [];
      openModal({
        title: 'Neuen Spieltag anlegen',
        bodyHtml: `
          <label class="pb-label">Spieltag-Nummer</label>
          <input type="number" id="v5-md-num" min="1" max="20" class="pb-input" value="${suggestedNum}" style="margin-bottom:8px;" />
          <label class="pb-label">Datum</label>
          <input type="date" id="v5-md-date" class="pb-input" value="${new Date().toISOString().slice(0, 10)}" style="margin-bottom:8px;" />
          <label class="pb-label">Bowling-Anlage</label>
          <select id="v5-md-center" class="pb-select">
            ${centers.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
          </select>
          <div id="v5-md-create-err" class="inline-error"></div>
        `,
        confirmText: 'Anlegen',
        onConfirm: () => {
          const num = parseInt(document.getElementById('v5-md-num')?.value, 10);
          if (!num || num < 1) {
            document.getElementById('v5-md-create-err').textContent = 'Bitte gültige Spieltag-Nummer eingeben.';
            return;
          }
          if (mds[num]) {
            document.getElementById('v5-md-create-err').textContent = `Spieltag ${num} existiert bereits.`;
            return;
          }
          const date = document.getElementById('v5-md-date')?.value || '';
          const centerId = document.getElementById('v5-md-center')?.value || centers[0]?.id || '';
          const mdObj = {
            number: num, date, centerId, isLocked: false, _userCreated: true,
            presentPlayerIds: [],
            gameOpponents: {}, gameLineups: {}, gamePlayerPins: {}, matchdayTallies: {}
          };
          for (let g = 1; g <= 5; g++) {
            mdObj.gameOpponents[g] = { id: '', name: '', pins: 0 };
            mdObj.gameLineups[g] = [];
            mdObj.gamePlayerPins[g] = {};
          }
          getTeamRosterPlayers(appState, activeTeam).forEach(p => {
            mdObj.matchdayTallies[p.id] = { bier: 0, miss: 0, gutter: 0, split: 0, open9: 0, turkey: 0 };
          });
          mds[num] = mdObj;
          lState.mdNum = num;
          lState.gameNum = 1;
          persistMatchdaysAndTeam(appState, activeTeam, mds);
          closeModal();
          showToast(`Spieltag ${num} angelegt – jetzt anwesende Spieler wählen`);
          refresh();
        }
      });
      return true;
    }

    if (act === 'toggle-present' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md || md.isLocked) return true;
      const pid = el.getAttribute('data-pid');
      const pool = getMatchdayPresentPool(md);
      if (pool.includes(pid)) {
        const hasPins = [1,2,3,4,5].some(g => Number(md.gamePlayerPins?.[g]?.[pid] || 0) > 0);
        if (hasPins) {
          showToast('Spieler hat bereits eingetragene Pins – zuerst Pins auf 0 setzen');
          return true;
        }
        md.presentPlayerIds = pool.filter(id => id !== pid);
        for (let g = 1; g <= 5; g++) {
          md.gameLineups[g] = (md.gameLineups[g] || []).filter(id => id !== pid);
        }
      } else {
        md.presentPlayerIds = [...pool, pid];
        if (!md.matchdayTallies) md.matchdayTallies = {};
        if (!md.matchdayTallies[pid]) md.matchdayTallies[pid] = { bier: 0, miss: 0, gutter: 0, split: 0, open9: 0, turkey: 0 };
      }
      md._userCreated = true;
      persistMatchdaysAndTeam(appState, activeTeam, mds);
      refresh();
      return true;
    }

    if (act === 'add-md-sub' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md || md.isLocked) return true;
      const curPool = new Set(getMatchdayPresentPool(md));
      const candidates = [...(appState.players || [])]
        .filter(p => !curPool.has(p.id))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
      openModal({
        title: `Ersatzspieler für Spieltag ${md.number} wählen`,
        confirmText: 'Zum Spieltag hinzufügen',
        bodyHtml: candidates.length ? `
          <label class="pb-label" for="v5-md-sub-sel">Vereinsmitglied auswählen</label>
          <select id="v5-md-sub-sel" class="pb-select">
            ${candidates.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
          </select>
        ` : `<p class="pb-muted">Alle Vereinsmitglieder sind bereits im Spieltags-Pool.</p>`,
        onConfirm: () => {
          const sel = document.getElementById('v5-md-sub-sel');
          const subId = sel ? sel.value : '';
          if (!subId) { closeModal(); return; }
          md.presentPlayerIds = [...getMatchdayPresentPool(md), subId];
          md._userCreated = true;
          if (!md.matchdayTallies) md.matchdayTallies = {};
          if (!md.matchdayTallies[subId]) md.matchdayTallies[subId] = { bier: 0, miss: 0, gutter: 0, split: 0, open9: 0, turkey: 0 };
          persistMatchdaysAndTeam(appState, activeTeam, mds);
          closeModal();
          showToast('Ersatzspieler zum Spieltag hinzugefügt');
          refresh();
        }
      });
      return true;
    }

    if ((act === 'unlock-md' || act === 'lock-md') && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md) return true;
      if (act === 'lock-md') {
        md.isLocked = true;
        persistMatchdaysAndTeam(appState, activeTeam, mds);
        showToast('Spieltag gespeichert & gesperrt');
        refresh();
        return true;
      }
      openModal({
        title: `Spieltag ${md.number} entsperren`,
        bodyHtml: `
          <p class="pb-muted">Mannschafts-Passwort für <strong>${esc(activeTeam.name)}</strong> (oder SuperMarius) eingeben:</p>
          <input type="password" id="v5-md-pw" class="pb-input" placeholder="Passwort" />
          <div id="v5-md-err" class="inline-error"></div>
        `,
        confirmText: 'Freischalten',
        onConfirm: () => {
          const pw = (document.getElementById('v5-md-pw')?.value || '').trim();
          const expected = activeTeam.password || ('paderbowler' + (activeTeam.id || '').replace('team_pb', ''));
          if (pw !== expected && pw.toLowerCase() !== 'supermarius') {
            document.getElementById('v5-md-err').textContent = 'Falsches Passwort!';
            return;
          }
          md.isLocked = false;
          persistMatchdaysAndTeam(appState, activeTeam, mds);
          closeModal();
          showToast('Spieltag freigeschaltet');
          refresh();
        }
      });
      return true;
    }

    if (act === 'delete-matchday' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      if (!mds[lState.mdNum]) return true;
      openModal({
        title: `Spieltag ${lState.mdNum} löschen`,
        danger: true,
        bodyHtml: `
          <p class="pb-muted">Mannschafts-Passwort (oder SuperMarius) zum Löschen eingeben:</p>
          <input type="password" id="v5-md-delpw" class="pb-input" placeholder="Passwort" />
          <div id="v5-md-delerr" class="inline-error"></div>
        `,
        confirmText: 'Löschen',
        onConfirm: () => {
          const pw = (document.getElementById('v5-md-delpw')?.value || '').trim();
          const expected = activeTeam.password || ('paderbowler' + (activeTeam.id || '').replace('team_pb', ''));
          if (pw !== expected && pw.toLowerCase() !== 'supermarius') {
            document.getElementById('v5-md-delerr').textContent = 'Falsches Passwort!';
            return;
          }
          delete mds[lState.mdNum];
          persistMatchdaysAndTeam(appState, activeTeam, mds);
          closeModal();
          showToast(`Spieltag ${lState.mdNum} gelöscht`);
          refresh();
        }
      });
      return true;
    }

    if (act === 'toggle-lineup' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md || md.isLocked) return true;
      const pid = el.getAttribute('data-pid');
      const pool = getMatchdayPresentPool(md);
      if (!pool.includes(pid)) {
        showToast('Bitte Spieler zuerst oben für den Spieltag aktivieren');
        return true;
      }
      const lu = md.gameLineups[lState.gameNum] || [];
      if (lu.includes(pid)) {
        if (Number(md.gamePlayerPins?.[lState.gameNum]?.[pid] || 0) > 0) {
          showToast('Spieler hat Pins in diesem Spiel – zuerst Pins auf 0 setzen');
          return true;
        }
        md.gameLineups[lState.gameNum] = lu.filter(id => id !== pid);
      } else if (lu.length < 4) {
        md.gameLineups[lState.gameNum] = [...lu, pid];
      } else {
        showToast('Maximal 4 Spieler je Spiel');
        return true;
      }
      persistMatchdaysAndTeam(appState, activeTeam, mds);
      refresh();
      return true;
    }

    if (act === 'step-pin' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md || md.isLocked) return true;
      const pid = el.getAttribute('data-pid');
      const d = Number(el.getAttribute('data-d')) || 0;
      if (!md.gamePlayerPins[lState.gameNum]) md.gamePlayerPins[lState.gameNum] = {};
      const cur = md.gamePlayerPins[lState.gameNum][pid] || 0;
      md.gamePlayerPins[lState.gameNum][pid] = Math.max(0, Math.min(300, cur + d));
      persistMatchdaysAndTeam(appState, activeTeam, mds);
      refresh();
      return true;
    }

    if (act === 'open-tally' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md) return true;
      const isLocked = !!md.isLocked;
      const pid = el.getAttribute('data-pid');
      const pName = (appState.players || []).find(p => p.id === pid)?.name || pid;
      if (!md.matchdayTallies[pid]) md.matchdayTallies[pid] = { miss: 0, bier: 0, gutter: 0, split: 0, open9: 0, turkey: 0 };
      const tl = md.matchdayTallies[pid];
      const draftTallies = {
        miss: Number(tl.miss || 0),
        bier: Number(tl.bier || 0),
        gutter: Number(tl.gutter || 0),
        split: Number(tl.split || 0),
        open9: Number(tl.open9 || 0),
        turkey: Number(tl.turkey || 0)
      };
      const fields = [
        { k: 'miss', l: 'Räumfehler' },
        { k: 'bier', l: 'Bierframe' },
        { k: 'gutter', l: 'Gutter Anwurf' },
        { k: 'split', l: 'Split ≤ 50 %' },
        { k: 'open9', l: '9. Frame offen' },
        { k: 'turkey', l: 'Drilling' }
      ];
      openModal({
        title: `Strichliste · ${pName}`,
        hideFooter: isLocked,
        confirmText: 'Speichern',
        bodyHtml: `
          ${isLocked ? `
            <div class="pb-card" style="border-color:var(--gold);padding:10px 12px;margin-bottom:12px;">
              <div style="font-weight:900;color:var(--gold);font-size:0.86rem;">🔒 Spieltag ${md.number} ist gesperrt</div>
              <div class="pb-muted" style="margin:3px 0 8px;">Die Strichliste kann nur bearbeitet werden, nachdem der Spieltag mit dem Mannschafts-Passwort freigeschaltet wurde.</div>
              <button type="button" class="pb-btn gold sm" data-lact="unlock-md">Mit Passwort freischalten</button>
            </div>
          ` : ''}
          <div class="tally-grid">
            ${fields.map(f => `
              <div class="tally-card">
                <div class="kpi-label">${f.l}</div>
                <div class="tally-stepper">
                  <button type="button" class="tally-step-btn down" data-lact="tally-step" data-key="${f.k}" data-d="-1" aria-label="${f.l} verringern" ${isLocked ? 'disabled' : ''}>▼</button>
                  <span class="tally-val" id="v5-tl-val-${f.k}" data-key="${f.k}">${draftTallies[f.k]}</span>
                  <button type="button" class="tally-step-btn up" data-lact="tally-step" data-key="${f.k}" data-d="1" aria-label="${f.l} erhöhen" ${isLocked ? 'disabled' : ''}>▲</button>
                </div>
              </div>
            `).join('')}
          </div>
          ${isLocked ? `<div style="display:flex;justify-content:flex-end;margin-top:12px;"><button type="button" class="pb-btn" data-mclose="1">Schließen</button></div>` : ''}
        `,
        onConfirm: () => {
          const freshMds = getTeamMatchdaysSafe(activeTeam.id);
          const freshMd = freshMds[lState.mdNum];
          if (!freshMd || freshMd.isLocked) {
            showToast('Spieltag ist gesperrt – keine Änderung möglich');
            closeModal();
            return;
          }
          if (!freshMd.matchdayTallies[pid]) freshMd.matchdayTallies[pid] = {};
          fields.forEach(f => {
            const valEl = document.getElementById(`v5-tl-val-${f.k}`);
            const parsed = valEl ? parseInt(valEl.textContent, 10) : draftTallies[f.k];
            freshMd.matchdayTallies[pid][f.k] = Math.max(0, isNaN(parsed) ? 0 : parsed);
          });
          persistMatchdaysAndTeam(appState, activeTeam, freshMds);
          closeModal();
          showToast('Strichliste gespeichert');
          refresh();
        }
      });
      return true;
    }

    if (act === 'tally-step' && activeTeam) {
      const mds = getTeamMatchdaysSafe(activeTeam.id);
      const md = mds[lState.mdNum];
      if (!md || md.isLocked) {
        showToast('Spieltag ist gesperrt – bitte zuerst freischalten');
        return true;
      }
      const key = el.getAttribute('data-key');
      const d = Number(el.getAttribute('data-d')) || 0;
      const valEl = document.getElementById(`v5-tl-val-${key}`);
      if (valEl) {
        const cur = parseInt(valEl.textContent, 10) || 0;
        valEl.textContent = String(Math.max(0, cur + d));
      }
      return true;
    }

    if (act === 'open-wbu' && activeTeam) {
      const checkMd = getTeamMatchdaysSafe(activeTeam.id)[lState.mdNum];
      if (!checkMd || checkMd.isLocked) {
        showToast('Spieltag ist gesperrt – zum Importieren zuerst freischalten');
        return true;
      }
      openModal({
        title: 'WBU Liga-Text importieren',
        bodyHtml: `
          <p class="pb-muted">Spielernamen &amp; 5-Spiele-Reihen einfügen:</p>
          <textarea id="v5-wbu-txt" rows="6" class="pb-textarea" placeholder="Nachname, Vorname 190 201 185 212 195"></textarea>
        `,
        confirmText: 'Importieren',
        onConfirm: () => {
          const text = (document.getElementById('v5-wbu-txt')?.value || '').trim();
          const mds = getTeamMatchdaysSafe(activeTeam.id);
          const md = mds[lState.mdNum];
          const roster = getTeamRosterPlayers(appState, activeTeam);
          if (!text || !md || md.isLocked) return;
          let count = 0;
          text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
            const nums = line.match(/\b([5-9]\d|[12]\d\d|300)\b/g);
            if (nums && nums.length >= 3) {
              const idx = line.search(/\b([5-9]\d|[12]\d\d|300)\b/);
              const rawName = line.substring(0, idx).toLowerCase();
              const target = roster.find(p => {
                const last = (p.name || '').trim().split(' ').slice(-1)[0].toLowerCase();
                return last && rawName.includes(last);
              });
              if (target) {
                nums.slice(0, 5).forEach((v, gi) => {
                  const score = parseInt(v, 10);
                  const g = gi + 1;
                  if (score > 0) {
                    md.gamePlayerPins[g][target.id] = score;
                    if (!md.gameLineups[g].includes(target.id) && md.gameLineups[g].length < 4) md.gameLineups[g].push(target.id);
                  }
                });
                count++;
              }
            }
          });
          persistMatchdaysAndTeam(appState, activeTeam, mds);
          closeModal();
          showToast(`${count} Spielerzeilen importiert`);
          refresh();
        }
      });
      return true;
    }

    if (act === 'awards-sub') { lState.awardsSub = el.getAttribute('data-val'); refresh(); return true; }
    if (act === 'ceremony-step') { lState.ceremonyIdx = Math.max(0, lState.ceremonyIdx + (Number(el.getAttribute('data-val')) || 0)); refresh(); return true; }

    if (act === 'save-kader-inline' && activeTeam) {
      const checked = [...document.querySelectorAll('.v5-kader-chk:checked')].map(c => c.value);
      activeTeam.playerIds = checked;
      activeTeam._customSquadConfigured = true;
      if (typeof global.saveAppState === 'function') global.saveAppState(appState);
      showToast(`Kader gespeichert (${checked.length} Spieler)`);
      refresh();
      return true;
    }

    if (act === 'print-pdf') { global.print(); return true; }
    if (act === 'copy-report-mail' && activeTeam) {
      const msg = `Spieltagsbericht ${activeTeam.name} · Spieltag ${lState.mdNum}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(msg).then(() => showToast('Berichtstext kopiert')).catch(() => showToast(msg));
      } else {
        showToast(msg);
      }
      return true;
    }

    return false;
  };

  const handleChange = (target, ctx) => {
    const { appState, refresh } = ctx;
    const act = target.getAttribute('data-lact');
    const { activeTeam } = syncSelection(appState);

    if (act === 'pick-season') { lState.seasonId = target.value; lState.teamId = ''; refresh(); return true; }
    if (act === 'pick-urkunde') { lState.selectedUrkundeKey = target.value; refresh(); return true; }
    if (act === 'pdf-md') { lState.mdNum = Number(target.value) || 1; refresh(); return true; }

    if (!activeTeam) return false;
    const mds = getTeamMatchdaysSafe(activeTeam.id);
    const md = mds[lState.mdNum];
    if (!md || md.isLocked) return false;

    if (act === 'set-opp-name') {
      md.gameOpponents[lState.gameNum] = { ...(md.gameOpponents[lState.gameNum] || {}), name: target.value };
      persistMatchdaysAndTeam(appState, activeTeam, mds);
      refresh();
      return true;
    }
    if (act === 'set-opp-pins') {
      const val = Math.max(0, parseInt(target.value, 10) || 0);
      md.gameOpponents[lState.gameNum] = { ...(md.gameOpponents[lState.gameNum] || {}), pins: val };
      persistMatchdaysAndTeam(appState, activeTeam, mds);
      refresh();
      return true;
    }
    if (act === 'inp-pin') {
      const pid = target.getAttribute('data-pid');
      const val = Math.max(0, Math.min(300, parseInt(target.value, 10) || 0));
      if (!md.gamePlayerPins[lState.gameNum]) md.gamePlayerPins[lState.gameNum] = {};
      md.gamePlayerPins[lState.gameNum][pid] = val;
      persistMatchdaysAndTeam(appState, activeTeam, mds);
      refresh();
      return true;
    }
    return false;
  };

  global.V5Liga = {
    PAGES,
    renderContextRow,
    render,
    afterRender,
    handleAction,
    handleChange
  };
})(window);
