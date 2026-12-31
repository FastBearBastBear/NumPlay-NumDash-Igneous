/* Run Port browser game, published-level launcher and per-account save bridge. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const screen = $('runPortScreen');
  const openButton = $('openRunPort');
  if (!screen || !openButton) return;

  let client = null;
  let session = null;
  let activeTab = 'builtin';
  let page = 0;
  let searchTerm = '';
  let selectedPublishedLevel = null;
  let saveTimer = null;
  let saveData = {};
  let saveUpdatedAt = 0;
  let saveOwnerId = null;
  let runtimeFrame = null;
  let nativeTop10Entries = [];
  let nativeTop10Loaded = false;
  let authListenerReady = false;
  const PAGE_SIZE = 6;
  const SAVE_SCHEMA_VERSION = 1;
  const EMPTY_SAVE = () => ({
    builtInLevels: {},
    publishedLevels: {},
    settings: {},
    unlocks: {},
    schemaVersion: SAVE_SCHEMA_VERSION
  });

  function setSaveStatus(message) {
    const el = $('runPortSaveStatus');
    if (el) el.textContent = message;
  }
  function guestSaveKey() { return 'numdash-run-port-guest-save'; }
  function accountSaveKey(userId) { return 'numdash-run-port-save:' + userId; }
  function gameStorageKey(baseKey) {
    const userId = session && session.user && session.user.id;
    return baseKey + ':' + (userId || 'guest');
  }
  window.numdashRunPortStorageKey = gameStorageKey;
  window.numdashRunPortOnStorageChanged = encoded => {
    if (typeof encoded !== 'string') return;
    saveData = Object.assign({}, saveData, { gameStorageBase64: encoded });
    queueSave(saveData);
  };
  function applyGameStorageToLocal() {
    if (typeof saveData.gameStorageBase64 !== 'string') return;
    try {
      localStorage.setItem(gameStorageKey('numplay:numdash'), saveData.gameStorageBase64);
    } catch (error) {
      setSaveStatus('Could not stage the account save for the game: ' + (error.message || String(error)));
    }
  }
  function readLocal(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && parsed.data && typeof parsed.data === 'object'
        ? parsed : null;
    } catch (_) { return null; }
  }
  function writeLocal(key, data, updatedAt) {
    try {
      localStorage.setItem(key, JSON.stringify({
        schemaVersion: SAVE_SCHEMA_VERSION,
        updatedAt,
        data
      }));
    } catch (error) {
      setSaveStatus('Local save unavailable: ' + (error.message || String(error)));
    }
  }
  function ensureClient() {
    if (client) return client;
    const cfg = window.NUMDASH_SUPABASE;
    if (!window.supabase || !cfg || !cfg.url || !cfg.publishableKey) {
      throw new Error('The Level Hub account service is not available.');
    }
    client = window.supabase.createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    if (!authListenerReady) {
      client.auth.onAuthStateChange((_event, nextSession) => {
        const nextUserId = nextSession && nextSession.user ? nextSession.user.id : null;
        if (runtimeFrame && saveOwnerId !== nextUserId) {
          runtimeFrame.remove();
          runtimeFrame = null;
          resetGameStage();
          setSaveStatus('Account changed. The next launch will load the newly signed-in account’s save.');
        }
        session = nextSession;
        window.setTimeout(() => activateAccountSave().catch(error =>
          setSaveStatus('Save sync failed: ' + (error.message || String(error)))), 0);
      });
      authListenerReady = true;
    }
    return client;
  }

  async function activateAccountSave() {
    const sb = ensureClient();
    const userId = session && session.user && session.user.id;
    if (!userId) {
      saveOwnerId = null;
      const guest = readLocal(guestSaveKey());
      saveData = guest ? guest.data : EMPTY_SAVE();
      saveUpdatedAt = guest ? Number(guest.updatedAt) || 0 : 0;
      applyGameStorageToLocal();
      setSaveStatus('Guest save on this browser only — sign in to sync across devices.');
      return saveData;
    }
    saveOwnerId = userId;
    const local = readLocal(accountSaveKey(userId));
    const result = await sb.from('run_port_saves')
      .select('save_data,schema_version,updated_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (result.error) {
      saveData = local ? local.data : EMPTY_SAVE();
      saveUpdatedAt = local ? (Number(local.updatedAt) || Date.now()) : Date.now();
      if (!local) writeLocal(accountSaveKey(userId), saveData, saveUpdatedAt);
      applyGameStorageToLocal();
      setSaveStatus(local
        ? 'Offline: using this account’s cached save. Cloud sync will retry when connected.'
        : 'Offline: started a new local save for this account. Cloud sync will retry when connected.');
      return saveData;
    }
    const cloud = result.data ? {
      data: result.data.save_data || EMPTY_SAVE(),
      updatedAt: Date.parse(result.data.updated_at) || 0
    } : null;
    if (local && (!cloud || Number(local.updatedAt) > cloud.updatedAt)) {
      saveData = local.data;
      saveUpdatedAt = Number(local.updatedAt) || Date.now();
      try { await writeCloudSave(); }
      catch (_) { setSaveStatus('Using the newer local save; cloud sync will retry when connected.'); }
    } else if (cloud) {
      saveData = cloud.data;
      saveUpdatedAt = cloud.updatedAt;
      writeLocal(accountSaveKey(userId), saveData, saveUpdatedAt);
    } else {
      saveData = EMPTY_SAVE();
      saveUpdatedAt = Date.now();
      writeLocal(accountSaveKey(userId), saveData, saveUpdatedAt);
      try { await writeCloudSave(); }
      catch (_) { setSaveStatus('Local account save created; cloud sync will retry when connected.'); }
    }
    applyGameStorageToLocal();
    if (!/retry when connected|Offline:/.test($('runPortSaveStatus').textContent))
      setSaveStatus('Cloud save synced for this account.');
    return saveData;
  }

  async function writeCloudSave(ownerId = saveOwnerId) {
    if (!ownerId || !session || !session.user || session.user.id !== ownerId || saveOwnerId !== ownerId) return false;
    const sb = ensureClient();
    const userId = ownerId;
    const updatedAt = new Date().toISOString();
    const result = await sb.from('run_port_saves').upsert({
      user_id: userId,
      save_data: saveData,
      schema_version: SAVE_SCHEMA_VERSION,
      updated_at: updatedAt
    }, { onConflict: 'user_id' });
    if (result.error) throw result.error;
    saveUpdatedAt = Date.parse(updatedAt);
    writeLocal(accountSaveKey(userId), saveData, saveUpdatedAt);
    setSaveStatus('Saved to your account.');
    return true;
  }

  function queueSave(nextData) {
    if (!nextData || typeof nextData !== 'object' || Array.isArray(nextData)) {
      throw new TypeError('Run Port save must be a JSON object.');
    }
    saveData = nextData;
    saveOwnerId = session && session.user ? session.user.id : null;
    const ownerId = saveOwnerId;
    const key = ownerId ? accountSaveKey(ownerId) : guestSaveKey();
    saveUpdatedAt = Date.now();
    writeLocal(key, saveData, saveUpdatedAt);
    setSaveStatus(session ? 'Saving to your account…' : 'Saved locally — sign in to sync across devices.');
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      if (ownerId) writeCloudSave(ownerId).catch(error =>
        setSaveStatus('Cloud save failed; local copy kept. ' + (error.message || String(error))));
    }, 900);
  }

  window.numdashRunPortOnGameAttempt = levelId => {
    if (!levelId) return;
    if (!saveData.publishedLevels) saveData.publishedLevels = {};
    const entry = saveData.publishedLevels[levelId] ||
      (saveData.publishedLevels[levelId] = { bestPercent: 0, attempts: 0, coins: [] });
    entry.attempts = (Number(entry.attempts) || 0) + 1;
    queueSave(saveData);
  };
  function reconcilePublishedStars(entry, officialStars) {
    if (!entry || typeof entry !== 'object') return false;
    const official = Math.max(0, Number(officialStars) || 0);
    const previousAvailable = Math.max(0, Number(entry.availableStars) || 0);
    let silver = Math.max(0, Number(entry.silverStars) || 0);
    let gold = Math.max(0, Number(entry.goldStars) || 0);
    let changed = false;

    // Migrate saves created before separate silver/gold totals were tracked.
    if (entry.silverStars == null && entry.goldStars == null) {
      const legacyEarned = Math.max(0, Number(entry.earnedStars) || 0);
      if (official > 0 && previousAvailable > 0 && legacyEarned > 0) {
        gold = Math.min(legacyEarned, official);
        silver = Math.max(0, legacyEarned - gold);
      } else {
        silver = legacyEarned;
      }
      changed = true;
    }

    // When a formerly silver-rated level receives an official rating, promote
    // the already-earned amount without granting any additional stars.
    if (official > 0 && silver > 0) {
      const promoted = Math.min(silver, Math.max(0, official - gold));
      if (promoted > 0) {
        silver -= promoted;
        gold += promoted;
        changed = true;
      }
    }

    if (entry.silverStars !== silver || entry.goldStars !== gold ||
        entry.earnedStars !== silver + gold || entry.availableStars !== official ||
        entry.officialStars !== official) changed = true;
    entry.silverStars = silver;
    entry.goldStars = gold;
    entry.earnedStars = silver + gold;
    entry.availableStars = official;
    entry.officialStars = official;
    return changed;
  }

  window.numdashRunPortOnGameResult = (levelId, percent, coinMask) => {
    if (!levelId) return;
    if (!saveData.publishedLevels) saveData.publishedLevels = {};
    const entry = saveData.publishedLevels[levelId] ||
      (saveData.publishedLevels[levelId] = { bestPercent: 0, attempts: 0, coins: [] });
    entry.bestPercent = Math.max(Number(entry.bestPercent) || 0, Math.max(0, Math.min(100, Number(percent) || 0)));
    if (Number(percent) >= 100) {
      const award = Math.max(0, Number(entry.availableStars) || 0);
      if (Number(entry.officialStars) > 0) {
        entry.goldStars = Math.max(Number(entry.goldStars) || 0, Math.min(award, Number(entry.officialStars)));
      } else {
        entry.silverStars = Math.max(Number(entry.silverStars) || 0, award);
      }
      entry.earnedStars = (Number(entry.silverStars) || 0) + (Number(entry.goldStars) || 0);
    }
    const coins = new Set(Array.isArray(entry.coins) ? entry.coins : []);
    for (let i = 0; i < 3; i++) if ((Number(coinMask) || 0) & (1 << i)) coins.add(i);
    entry.coins = Array.from(coins).sort((a, b) => a - b);
    queueSave(saveData);
  };

  window.numdashRunPortSave = Object.freeze({
    load: () => saveData,
    save: queueSave,
    isSignedIn: () => !!(session && session.user && session.user.id),
    isGameActive: () => !!(runtimeFrame && runtimeFrame.isConnected),
    getGameStorage: () => typeof saveData.gameStorageBase64 === 'string' ? saveData.gameStorageBase64 : null,
    setGameStorage: encoded => {
      if (!session || !session.user || !session.user.id) throw new Error('Sign in to use your account’s Virtual Calculator save.');
      if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new TypeError('Virtual Calculator storage data is invalid.');
      queueSave(Object.assign({}, saveData, { gameStorageBase64: encoded }));
      applyGameStorageToLocal();
    },
    flush: async () => {
      if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; }
      if (session) return writeCloudSave();
      return false;
    }
  });

  async function launchGame(level = null) {
    const sb = ensureClient();
    const { data, error } = await sb.auth.getSession();
    if (error) throw error;
    session = data.session;
    await activateAccountSave();
    let bytes = null;
    if (level) {
      if (!level.storage_path) throw new Error('The published level file is unavailable.');
      const signed = await sb.storage.from('levels').createSignedUrl(level.storage_path, 60);
      if (signed.error || !signed.data || !signed.data.signedUrl)
        throw new Error(signed.error ? signed.error.message : 'Could not prepare the published level download.');
      const response = await fetch(signed.data.signedUrl);
      if (!response.ok) throw new Error('The published level download failed (' + response.status + ').');
      bytes = new Uint8Array(await response.arrayBuffer());
      if (!window.numdashValidateLevelBytes) throw new Error('The NumDash level validator is unavailable.');
      window.numdashValidateLevelBytes(bytes);
    }
    const stage = $('runPortGameStage');
    const frame = document.createElement('iframe');
    frame.title = 'NumDash Run Port';
    frame.allow = 'fullscreen';
    frame.setAttribute('allowfullscreen', '');
    frame.addEventListener('load', () => {
      try {
        frame.contentDocument.addEventListener('keydown', handlePortEscape, true);
        /* Prevent browser history navigation and forward Backspace to SDL's focused canvas. */
        frame.contentDocument.addEventListener('keydown', preventPortBackspaceNavigation, true);
        frame.contentDocument.addEventListener('pointerdown', focusPortCanvas, true);
      } catch (_) { /* The game frame is expected to be same-origin; parent handling remains available. */ }
      if (frame.contentWindow && nativeTop10Loaded) frame.contentWindow.postMessage({ type: 'NUMDASH_RUNPORT_TOP10', entries: nativeTop10Entries }, location.origin);
      if (level && bytes && frame.contentWindow) {
        frame.contentWindow.postMessage({
          type: 'NUMDASH_RUNPORT_PLAY',
          bytes,
          name: level.name || 'Published Level',
          id: level.id
        }, location.origin);
      }
    }, { once: true });
    frame.src = 'run-port/game/numdash.html';
    stage.replaceChildren(frame);
    if (fullscreenExitButton) stage.appendChild(fullscreenExitButton);
    runtimeFrame = frame;
  }

  window.numdashRunPortSnapshot = async (levelBytes, name, cameraX, cameraY) => {
    if (!(levelBytes instanceof Uint8Array) || !levelBytes.length) throw new Error('A valid NumDash level file is required.');
    if (!Number.isInteger(cameraX) || cameraX < 0 || cameraX > 2100 ||
        !Number.isInteger(cameraY) || cameraY < 0 || cameraY > 39)
      throw new Error('The saved thumbnail camera position is invalid.');
    const frame = document.createElement('iframe');
    frame.title = 'NumDash snapshot renderer';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:240px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(frame);
    try {
      await new Promise((resolve, reject) => {
        frame.addEventListener('load', resolve, { once: true });
        frame.addEventListener('error', () => reject(new Error('Could not load the NumDash snapshot renderer.')), { once: true });
        frame.src = 'run-port/game/numdash.html';
      });
      const started = Date.now();
      let module = null;
      let runtimeInitialized = !!(frame.contentWindow && frame.contentWindow.numdashPortRuntimeInitialized);
      const markRuntimeInitialized = () => { runtimeInitialized = true; };
      frame.contentWindow.addEventListener('numdash-port-runtime-initialized', markRuntimeInitialized, { once: true });
      while (Date.now() - started < 30000) {
        module = frame.contentWindow && frame.contentWindow.Module;
        const exportsReady = module &&
          typeof module._np_runport_snapshot_ready === 'function' &&
          typeof module._np_runport_snapshot_level === 'function' &&
          typeof module._malloc === 'function' &&
          typeof module._free === 'function' &&
          module.HEAPU8 instanceof Uint8Array;
        runtimeInitialized = runtimeInitialized || !!(frame.contentWindow && frame.contentWindow.numdashPortRuntimeInitialized);
        if (exportsReady && runtimeInitialized && module._np_runport_snapshot_ready()) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!module || !runtimeInitialized || typeof module._np_runport_snapshot_level !== 'function' ||
          typeof module._np_runport_snapshot_ready !== 'function' ||
          typeof module._malloc !== 'function' || typeof module._free !== 'function' ||
          !(module.HEAPU8 instanceof Uint8Array) || !module._np_runport_snapshot_ready())
        throw new Error('The NumDash Port runtime did not expose the snapshot memory functions.');
      const ptr = module._malloc(levelBytes.length);
      if (!ptr) throw new Error('Could not allocate memory for the snapshot level.');
      try {
        module.HEAPU8.set(levelBytes, ptr);
        module._np_runport_snapshot_level(ptr, levelBytes.length, 0, cameraX, cameraY);
      } finally {
        module._free(ptr);
      }
      await new Promise(resolve => frame.contentWindow.requestAnimationFrame(() =>
        frame.contentWindow.requestAnimationFrame(resolve)));
      const canvas = frame.contentDocument.querySelector('canvas');
      if (!canvas) throw new Error('The NumDash Port canvas was not found.');
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not capture the NumDash Port canvas.')), 'image/png'));
      return blob;
    } finally {
      frame.remove();
    }
  };

  function resetGameStage() {
    const stage = $('runPortGameStage');
    if (!stage) return;
    stage.innerHTML = '<div class="runport-stage-inner"><h3>RUN PORT</h3>' +
      '<p>The browser version runs the NumDash game with its built-in levels and Igneous features.</p>' +
      '<p class="runport-not-ready">Play the built-in levels or choose a published community level.</p>' +
      '<button class="green" id="runPortLaunchGame" type="button">PLAY BUILT-IN LEVELS</button></div>';
  }
  function showScreen(show) {
    if (!show) {
      if (runtimeFrame) {
        runtimeFrame.remove();
        runtimeFrame = null;
      }
      selectedPublishedLevel = null;
      resetGameStage();
      window.numdashRunPortSave.flush().catch(error =>
        setSaveStatus('Save sync delayed; local save retained. ' + (error.message || String(error))));
    }
    screen.hidden = !show;
    document.body.style.overflow = show ? 'hidden' : '';
    if (show) {
      ensureClient();
      client.auth.getSession().then(({ data, error }) => {
        if (error) throw error;
        session = data.session;
        return activateAccountSave();
      }).catch(error => setSaveStatus('Account/save setup failed: ' + (error.message || String(error))));
      if (activeTab === 'published') loadPublished();
      loadNativeTop10().catch(error => setSaveStatus('Could not load native Top 10 pages: ' + (error.message || String(error))));
    }
  }
  openButton.addEventListener('click', () => showScreen(true));
  $('closeRunPort').addEventListener('click', () => showScreen(false));
  const gameStage = $('runPortGameStage');
  let fullscreenExitButton = null;
  function syncPortFullscreen() {
    const active = document.fullscreenElement === gameStage;
    gameStage.classList.toggle('runport-stage-fullscreen', active);
    $('runPortFullscreen').textContent = active ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
    if (fullscreenExitButton) fullscreenExitButton.hidden = !active;
  }
  function exitPortFullscreen() {
    if (document.fullscreenElement === gameStage && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    syncPortFullscreen();
  }
  function handlePortEscape(event) {
    /* Escape now follows the browser's native fullscreen behavior. The game
       back arrows and the fullscreen exit button are clickable. */
    if (event.key === 'Escape' && screen.hidden) return;
  }
  function focusPortCanvas() {
    if (!runtimeFrame || !runtimeFrame.isConnected) return;
    try {
      const doc = runtimeFrame.contentDocument;
      const canvas = doc && doc.querySelector('canvas');
      if (canvas) {
        if (!canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '0');
        canvas.focus({ preventScroll: true });
      } else {
        runtimeFrame.focus();
        runtimeFrame.contentWindow && runtimeFrame.contentWindow.focus();
      }
    } catch (_) { /* Focus may be restricted until the game is clicked. */ }
  }
  function dispatchPortBackspace() {
    try {
      const doc = runtimeFrame && runtimeFrame.contentDocument;
      const win = runtimeFrame && runtimeFrame.contentWindow;
      if (!doc || !win) return;
      const canvas = doc.querySelector('canvas');
      const target = canvas || doc.activeElement || doc.body;
      if (canvas && !canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '0');
      if (canvas && doc.activeElement !== canvas) canvas.focus({ preventScroll: true });
      target.dispatchEvent(new win.KeyboardEvent('keydown', {
        key: 'Backspace', code: 'Backspace', keyCode: 8, which: 8,
        bubbles: true, cancelable: true
      }));
      target.dispatchEvent(new win.KeyboardEvent('keyup', {
        key: 'Backspace', code: 'Backspace', keyCode: 8, which: 8,
        bubbles: true, cancelable: true
      }));
    } catch (_) { /* Physical Backspace remains available when the canvas is focused. */ }
  }
  function preventPortBackspaceNavigation(event) {
    if (event.key !== 'Backspace' || screen.hidden) return;
    event.preventDefault();
    const doc = runtimeFrame && runtimeFrame.contentDocument;
    const canvas = doc && doc.querySelector('canvas');
    if (canvas && event.target !== canvas) {
      focusPortCanvas();
      dispatchPortBackspace();
      event.stopImmediatePropagation();
    }
  }
  function forwardPortBackspace(event) {
    if (event.key !== 'Backspace' || screen.hidden || !runtimeFrame || !runtimeFrame.isConnected) return;
    const target = event.target;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''))) return;
    event.preventDefault();
    dispatchPortBackspace();
  }
  fullscreenExitButton = document.createElement('button');
  fullscreenExitButton.type = 'button';
  fullscreenExitButton.className = 'runport-fullscreen-exit';
  fullscreenExitButton.textContent = 'EXIT FULLSCREEN';
  fullscreenExitButton.hidden = true;
  fullscreenExitButton.addEventListener('click', exitPortFullscreen);
  gameStage.appendChild(fullscreenExitButton);
  $('runPortFullscreen').addEventListener('click', async () => {
    if (!runtimeFrame || !runtimeFrame.isConnected) {
      setSaveStatus('Launch NumDash before entering fullscreen.');
      return;
    }
    if (document.fullscreenElement === gameStage) {
      exitPortFullscreen();
      return;
    }
    if (!gameStage.requestFullscreen) {
      setSaveStatus('Fullscreen is not supported by this browser.');
      return;
    }
    try {
      await gameStage.requestFullscreen({ navigationUI: 'hide' });
      syncPortFullscreen();
      focusPortCanvas();
    } catch (error) {
      setSaveStatus('Could not enter fullscreen: ' + (error.message || String(error)));
    }
  });
  document.addEventListener('fullscreenchange', syncPortFullscreen);
  gameStage.addEventListener('pointerdown', () => window.setTimeout(focusPortCanvas, 0));
  $('runPortGameStage').addEventListener('click', async event => {
    const button = event.target.closest('#runPortLaunchGame');
    if (!button) return;
    button.disabled = true;
    try {
      await launchGame(activeTab === 'published' ? selectedPublishedLevel : null);
    } catch (error) {
      setSaveStatus('Could not launch NumDash: ' + (error.message || String(error)));
      button.disabled = false;
    }
  });
  document.addEventListener('keydown', handlePortEscape, true);
  document.addEventListener('keydown', forwardPortBackspace, true);

  function setLevelTab(tab) {
    activeTab = tab;
    if (tab === 'builtin') {
      selectedPublishedLevel = null;
      /* Keep the running WASM iframe attached. Replacing its DOM node while
         switching tabs tears down the Emscripten main loop; the same game
         instance must survive Built-in -> Published -> Built-in navigation. */
    }
    $('runPortBuiltInPanel').hidden = tab !== 'builtin';
    $('runPortPublishedPanel').hidden = tab !== 'published';
    $('runPortBuiltInTab').classList.toggle('runport-tab-active', tab === 'builtin');
    $('runPortPublishedTab').classList.toggle('runport-tab-active', tab === 'published');
    if (tab === 'published') loadPublished();
  }
  $('runPortBuiltInTab').addEventListener('click', () => setLevelTab('builtin'));
  $('runPortPublishedTab').addEventListener('click', () => setLevelTab('published'));

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    })[char]);
  }
  function renderPublished(rows, count) {
    const host = $('runPortPublishedLevels');
    if (!rows.length) {
      host.innerHTML = '<div class="runport-empty">No published levels found.</div>';
    } else {
      host.innerHTML = rows.map(row => {
        const saved = saveData.publishedLevels && saveData.publishedLevels[row.id] || {};
        const stars = Number(row.official_stars) || 0;
        const migrated = reconcilePublishedStars(saved, stars);
        if (migrated) queueSave(saveData);
        const silver = Number(saved.silverStars) || 0;
        const gold = Math.min(stars, Number(saved.goldStars) || 0);
        const best = Math.max(0, Math.min(100, Number(saved.bestPercent) || 0));
        const coins = new Set(Array.isArray(saved.coins) ? saved.coins : []).size;
        return '<button type="button" class="runport-level-row" data-level-id="' + escapeHtml(row.id) + '">' +
          '<span class="runport-slot-main"><strong>' + escapeHtml(row.name) + '</strong>' +
          '<small>' + escapeHtml(row.creator_name || 'Unknown creator') + ' · ID ' + escapeHtml(row.level_number) + '</small>' +
          '<small class="runport-slot-stats">' +
          (stars ? '☆ ' + silver + '　★ ' + gold + '/' + stars : '☆ ' + silver + '　★ N/A') +
          '　' + best + '%　' + coins + '/3 COINS　' + (Number(saved.attempts) || 0) + ' ATTEMPTS</small></span>' +
          '<span class="runport-slot-play">PLAY</span></button>';
      }).join('');
      host.querySelectorAll('[data-level-id]').forEach(button => {
        button.addEventListener('click', () => {
          selectedPublishedLevel = rows.find(row => row.id === button.dataset.levelId) || null;
          if (!selectedPublishedLevel) return;
          $('runPortGameStage').innerHTML =
            '<div class="runport-stage-inner"><h3>' + escapeHtml(selectedPublishedLevel.name) + '</h3>' +
            '<p>By ' + escapeHtml(selectedPublishedLevel.creator_name || 'Unknown creator') + '</p>' +
            '<button class="green" id="runPortLaunchGame" type="button">PLAY THIS LEVEL</button></div>';
          const key = selectedPublishedLevel.id;
          if (!saveData.publishedLevels) saveData.publishedLevels = {};
          if (!saveData.publishedLevels[key]) {
            saveData.publishedLevels[key] = { bestPercent: 0, attempts: 0, coins: [], earnedStars: 0, silverStars: 0, goldStars: 0, availableStars: Number(selectedPublishedLevel.official_stars) || 0, officialStars: Number(selectedPublishedLevel.official_stars) || 0 };
            queueSave(saveData);
          } else {
            const entry = saveData.publishedLevels[key];
            if (reconcilePublishedStars(entry, Number(selectedPublishedLevel.official_stars) || 0)) queueSave(saveData);
            if (Number(entry.bestPercent) >= 100) {
              const available = Number(entry.availableStars) || 0;
              if (Number(entry.officialStars) > 0)
                entry.goldStars = Math.max(Number(entry.goldStars) || 0, Math.min(available, Number(entry.officialStars)));
              else
                entry.silverStars = Math.max(Number(entry.silverStars) || 0, available);
              entry.earnedStars = (Number(entry.silverStars) || 0) + (Number(entry.goldStars) || 0);
              queueSave(saveData);
            }
          }
        });
      });
    }
    const pages = Math.max(1, Math.ceil((count || 0) / PAGE_SIZE));
    $('runPortPageLabel').textContent = 'PAGE ' + (page + 1) + ' / ' + pages;
    $('runPortPrev').disabled = page <= 0;
    $('runPortNext').disabled = page + 1 >= pages;
  }

  async function loadPublished() {
    const host = $('runPortPublishedLevels');
    if (!host) return;
    host.innerHTML = '<div class="runport-empty">Loading published levels…</div>';
    try {
      const sb = ensureClient();
      const term = searchTerm.trim();
      let query = sb.from('levels')
        .select('id,level_number,name,creator_name,description,official_stars,difficulty_override,storage_path', { count: 'exact' })
        .eq('status', 'published')
        .order('level_number', { ascending: false });
      if (term) {
        if (/^\d+$/.test(term)) {
          query = query.eq('level_number', Number(term));
        } else if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(term)) {
          query = query.eq('id', term);
        } else {
          query = query.ilike('name', '%' + term.replace(/[%_*]/g, '') + '%')
            .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
        }
      } else {
        query = query.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      }
      const { data, error, count } = await query;
      if (error) throw error;
      renderPublished(data || [], count || 0);
    } catch (error) {
      host.innerHTML = '<div class="runport-empty">Could not load published levels: ' + escapeHtml(error.message || String(error)) + '</div>';
    }
  }
  function submitSearch() {
    searchTerm = $('runPortSearch').value.trim();
    page = 0;
    loadPublished();
  }
  $('runPortSearchButton').addEventListener('click', submitSearch);
  $('runPortSearch').addEventListener('keydown', event => {
    if (event.key === 'Enter') submitSearch();
  });
  $('runPortPrev').addEventListener('click', () => { if (page > 0) { page--; loadPublished(); } });
  $('runPortNext').addEventListener('click', () => { page++; loadPublished(); });

  async function loadNativeTop10() {
    const sb = ensureClient();
    const entries = [];
    for (const [listIndex, type] of [[0, 'calclist'], [1, 'impossible']]) {
      const result = await sb.from('calclist_entries').select('level_id,position').eq('list_type', type).order('position', { ascending: true }).limit(10);
      if (result.error) throw result.error;
      const ids = (result.data || []).map(row => row.level_id);
      let byId = {};
      if (ids.length) {
        const levels = await sb.from('levels').select('id,name,storage_path').in('id', ids).eq('status', 'published');
        if (levels.error) throw levels.error;
        byId = Object.fromEntries((levels.data || []).map(level => [level.id, level]));
      }
      for (let position = 0; position < 10; position++) {
        const row = (result.data || [])[position];
        const level = row && byId[row.level_id];
        if (!level || !level.storage_path) { entries.push({ list: listIndex, position, bytes: new Uint8Array(0), name: '' }); continue; }
        const signed = await sb.storage.from('levels').createSignedUrl(level.storage_path, 300);
        if (signed.error || !signed.data || !signed.data.signedUrl) throw signed.error || new Error('Could not sign a Top 10 level.');
        const response = await fetch(signed.data.signedUrl);
        if (!response.ok) throw new Error('Top 10 level download failed (' + response.status + ').');
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!window.numdashValidateLevelBytes) throw new Error('The NumDash level validator is unavailable.');
        window.numdashValidateLevelBytes(bytes);
        entries.push({ list: listIndex, position, bytes, name: level.name || 'Top 10 Level' });
      }
    }
    nativeTop10Entries = entries;
    nativeTop10Loaded = true;
    if (runtimeFrame && runtimeFrame.contentWindow) runtimeFrame.contentWindow.postMessage({ type: 'NUMDASH_RUNPORT_TOP10', entries }, location.origin);
  }


  // Establish the existing Hub account session immediately, not only after the
  // player opens Run Port, so save calls from the future WASM runtime can work.
  try {
    const sb = ensureClient();
    sb.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      session = data.session;
      return activateAccountSave();
    }).catch(error => setSaveStatus('Run Port save setup failed: ' + (error.message || String(error))));
  } catch (error) {
    setSaveStatus(error.message || String(error));
  }
})();
