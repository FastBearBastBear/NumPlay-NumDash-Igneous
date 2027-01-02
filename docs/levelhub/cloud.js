/* NumDash Level Hub cloud integration.
 * Copy config.example.js to config.js and fill in the Supabase URL and publishable key.
 */
(() => {
  const $ = id => document.getElementById(id);
  let client = null;
  let session = null;
  let currentRows = [];
  let authListenerRegistered = false;
  function ensureClient() {
    if (!client) {
      if (!configured()) throw new Error('The online service did not initialize. Check config.js and the Supabase client script, then refresh.');
      client = window.supabase.createClient(window.NUMDASH_SUPABASE.url, window.NUMDASH_SUPABASE.publishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
    }
    // Supabase requires this listener to stay synchronous. In particular, do
    // not call refresh() (which makes Supabase requests) inside this callback:
    // doing so can deadlock the client's auth lock and break later sign-ins.
    if (!authListenerRegistered) {
      client.auth.onAuthStateChange((event, nextSession) => {
        session = nextSession;
        controls();
        status(session ? 'Signed in as ' + (session.user.email || 'account') + '.' : 'Not signed in.');
        if (event !== 'INITIAL_SESSION') {
          window.setTimeout(() => refresh().catch(e => status('Could not refresh account data: ' + (e.message || String(e)))), 0);
        }
      });
      authListenerRegistered = true;
    }
    return client;
  }
  // Bind Google sign-in immediately so unrelated setup code cannot prevent the
  // button from receiving a click. All entry points share the same client.
  $('googleSignIn').addEventListener('click', async () => {
    const button = $('googleSignIn');
    if (button.disabled) return;
    button.disabled = true;
    status('Connecting to Google…');
    try {
      ensureClient();
      const {data, error} = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: 'https://fastbearbastbear.github.io/NumPlay-NumDash-Igneous/docs/levelhub/' }
      });
      if (error) throw error;
      if (!data || !data.url) throw new Error('Supabase did not return a Google sign-in URL.');
      window.location.assign(data.url);
    } catch (e) {
      status('Google sign-in failed: ' + (e.message || String(e)));
      alert('Google sign-in failed: ' + (e.message || String(e)));
      button.disabled = false;
    }
  });
  const recordSortNewestFirst = Object.create(null);
  let adminDeskPublished = [];
  let adminDeskApproved = [];
  let adminDeskSelectedId = null;
  function renderSelectedAdminLevel() {
    const id = adminDeskSelectedId;
    const level = adminDeskPublished.find(r => r.id === id);
    if (!level) {
      $('ratingLevels').innerHTML = '<div class="empty">CHOOSE A PUBLISHED LEVEL TO MANAGE ITS RATING.</div>';
      $('adminRecordLevels').innerHTML = '<div class="empty">CHOOSE A PUBLISHED LEVEL TO MANAGE ITS WORLD RECORDS AND COMPLETIONS.</div>';
      $('adminRecordLevelsPagination')?.classList.add('hidden');
      return;
    }
    $('ratingLevels').innerHTML = '<article class="clouditem">' + (window.numdashDifficultyHtml ? window.numdashDifficultyHtml(level.official_stars || level.requested_stars, level.official_stars ? 'gold' : 'silver', level.difficulty_override) : '') + '<h3>' + esc(level.name) + '</h3><p>REQUESTED: ' + (level.requested_stars || 'N/A') + ' · OFFICIAL: ' + (level.official_stars ? '<span class="gold">★ ' + level.official_stars + '</span>' : 'NOT RATED') + '</p><div class="actions"><button class="goldbtn" data-rate="' + level.id + '">SET RATING</button><button class="purple" data-difficulty="' + level.id + '">SET DIFFICULTY</button></div></article>';
    const records = adminDeskApproved.filter(x => x.level_id === id);
    setAdminLevelPageRenderer('adminRecordLevels',renderSelectedAdminLevel);
    renderAdminLevelPage('adminRecordLevels',records,x=>{
      const completions = records.filter(y => Number(y.percent) === 100).sort((a,b) => (Number(a.display_order)||999999)-(Number(b.display_order)||999999) || String(a.created_at).localeCompare(String(b.created_at)));
      const role = Number(x.percent) === 100 ? completionRole(completions.findIndex(y => y.id === x.id) + 1) : 'WORLD RECORD';
      return '<article class="clouditem"><p>' + esc(x.username) + ' · ' + Number(x.percent) + '% · ' + esc(role) + '</p><button class="red" data-record-remove="' + x.id + '">REMOVE RECORD</button></article>';
    },'<div class="empty">NO APPROVED WORLD RECORDS OR COMPLETIONS FOR THIS LEVEL.</div>','adminRecordLevels');
    document.querySelectorAll('[data-rate]').forEach(b => b.onclick = () => rate(b.dataset.rate));
    document.querySelectorAll('[data-difficulty]').forEach(b => b.onclick = () => setDifficulty(b.dataset.difficulty));
    document.querySelectorAll('[data-record-remove]').forEach(b => b.onclick = () => removeLevelRecord(b.dataset.recordRemove));
  }
  window.numdashAdminSelectLevel = id => {
    adminDeskSelectedId = id || null;
    renderSelectedAdminLevel();
    if (id) $('ratingDesk').scrollIntoView({behavior:'smooth',block:'nearest'});
  };

  function status(message) { $('accountStatus').textContent = message; }
  let storageRefreshTimer = null;
  function formatStorageBytes(value) {
    const n = Math.max(0, Number(value) || 0);
    if (n < 1024) return n + ' B';
    const units = ['KB','MB','GB','TB'];
    let size = n, index = -1;
    do { size /= 1024; index++; } while (size >= 1024 && index < units.length - 1);
    return size.toFixed(2) + ' ' + units[index];
  }
  async function refreshStorageUsage() {
    const panel = $('adminStorageMeter');
    if (!panel || panel.classList.contains('hidden') || panel.classList.contains('is-collapsed')) return;
    if (!session || !client) {
      $('storageUsed').textContent = 'Usage unavailable';
      $('storageRemaining').textContent = 'Sign in with the administrator account to view server storage.';
      $('storageBuckets').innerHTML = '';
      return;
    }
    $('storageUsed').textContent = 'Refreshing…';
    $('storageRemaining').textContent = 'Contacting the storage usage service…';
    try {
      const result = await client.rpc('admin_get_storage_usage');
      if (result.error) throw result.error;
      const data = Array.isArray(result.data) ? (result.data[0] || {}) : (result.data || {});
      const used = Math.max(0, Number(data.total_bytes) || 0);
      const quota = Math.max(1, Number(data.quota_bytes) || 1073741824);
      const remaining = Math.max(0, quota - used);
      const percent = used / quota * 100;
      $('storageUsed').textContent = formatStorageBytes(used) + ' used';
      $('storageQuota').textContent = 'of ' + formatStorageBytes(quota) + ' Free plan allowance';
      $('storageFill').style.width = Math.min(100, percent).toFixed(2) + '%';
      $('storageFill').style.background = percent >= 90
        ? 'linear-gradient(90deg,#ffb15e,#ff626f)'
        : 'linear-gradient(90deg,#a8ff45,#55f4ff)';
      $('storageRemaining').textContent = remaining > 0
        ? formatStorageBytes(remaining) + ' remaining · ' + percent.toFixed(4) + '% used'
        : 'Quota reached · ' + percent.toFixed(2) + '% used';
      const buckets = Array.isArray(data.buckets) ? data.buckets : [];
      $('storageBuckets').innerHTML = buckets.map(b =>
        '<div class="storage-bucket"><span>' + esc(b.bucket_name || b.bucket_id || 'Storage bucket') +
        ' (' + Number(b.object_count || 0) + ')</span><strong>' + formatStorageBytes(b.bytes) + '</strong></div>'
      ).join('') || '<div class="storage-muted">No storage buckets found.</div>';
      $('storageMeasured').textContent = 'All Storage buckets · updated ' +
        (data.measured_at ? new Date(data.measured_at).toLocaleTimeString() : 'just now');
    } catch (error) {
      $('storageUsed').textContent = 'Usage unavailable';
      $('storageRemaining').textContent = error?.message || 'Could not read server storage. Press REFRESH to try again.';
      $('storageBuckets').innerHTML = '<div class="storage-muted">Storage usage could not be loaded.</div>';
    }
  }
  function showAdminStorageMeter(isAdmin) {
    const panel = $('adminStorageMeter');
    if (!panel) return;
    panel.classList.toggle('hidden', !isAdmin);
    if (storageRefreshTimer) { clearInterval(storageRefreshTimer); storageRefreshTimer = null; }
    if (isAdmin) {
      refreshStorageUsage();
      storageRefreshTimer = setInterval(refreshStorageUsage, 60000);
    }
  }
  (()=>{
    const panel=$('adminStorageMeter'),button=$('storageCollapse');
    if(!panel||!button)return;
    try{if(localStorage.getItem('numdash-levelhub-server-storage')==='expanded')panel.classList.remove('is-collapsed');}catch{}
    const sync=()=>{
      const collapsed=panel.classList.contains('is-collapsed');
      button.textContent=collapsed?'▸':'▾';
      button.setAttribute('aria-expanded',collapsed?'false':'true');
      button.setAttribute('aria-label',(collapsed?'Expand':'Collapse')+' Server Storage');
      button.title=(collapsed?'Expand':'Collapse')+' Server Storage';
    };
    sync();
    button.addEventListener('click',()=>{
      const collapsed=panel.classList.toggle('is-collapsed');
      try{localStorage.setItem('numdash-levelhub-server-storage',collapsed?'collapsed':'expanded');}catch{}
      sync();
      if(!collapsed)refreshStorageUsage();
    });
  })();
  async function refreshNotifications() {
    const panel = $('accountInbox');
    if (!session) { panel.classList.add('hidden'); return; }
    // Loading notifications must not open the inbox; visibility is controlled only by the INBOX button.
    await refreshMutedUsernames();
    const result = await client.from('account_notifications')
      .select('id,event_type,title,body,created_at,read_at')
      .order('created_at',{ascending:false}).limit(100);
    if (result.error) {
      $('notificationRows').innerHTML = '<div class="empty">Could not load your inbox: '+esc(result.error.message)+'</div>';
      $('notificationUnread').textContent = '';
      return;
    }
    const rows = result.data || [];
    const unread = rows.filter(x=>!x.read_at).length;
    $('notificationUnread').textContent = unread ? '('+unread+' UNREAD)' : '(0 UNREAD)';
    $('markAllNotificationsRead').disabled = unread === 0;
    $('notificationRows').innerHTML = rows.length ? rows.map(x =>
      '<article class="clouditem" style="'+(x.read_at?'opacity:.68;':'border-color:#ffe45e;')+'"><div class="cloudbar" style="justify-content:space-between"><strong>'+esc(x.title)+'</strong><span class="calclist-meta">'+(x.read_at?'READ':'UNREAD')+'</span></div><p>'+esc(x.body)+'</p><div class="cloudbar" style="justify-content:space-between"><span class="calclist-meta">'+esc(new Date(x.created_at).toLocaleString())+'</span>'+(x.read_at?'':'<button class="blue" data-notification-read="'+x.id+'">MARK AS READ</button>')+'</div></article>'
    ).join('') : '<div class="empty">YOUR INBOX IS EMPTY. New account notifications will appear here.</div>';
    document.querySelectorAll('[data-notification-read]').forEach(b=>b.onclick=()=>markNotificationRead(b.dataset.notificationRead));
  }

  async function refreshMutedUsernames() {
    const target = $('mutedUsernameRows');
    const result = await client.from('account_notification_username_mutes')
      .select('id,username').order('username',{ascending:true});
    if (result.error) {
      target.innerHTML = '<div class="empty">Could not load username filters: '+esc(result.error.message)+'</div>';
      return;
    }
    const rows = result.data || [];
    target.innerHTML = rows.length ? rows.map(x =>
      '<article class="clouditem"><div class="cloudbar" style="justify-content:space-between;align-items:center"><strong>'+esc(x.username)+'</strong><button class="red" data-unmute-username="'+x.id+'">UNMUTE</button></div></article>'
    ).join('') : '<div class="empty">NO MUTED USERNAMES. Username-based notifications are enabled.</div>';
    target.querySelectorAll('[data-unmute-username]').forEach(b=>b.onclick=()=>unmuteUsername(b.dataset.unmuteUsername));
  }
  async function muteUsername() {
    const input = $('muteUsernameInput');
    const username = input.value.trim();
    if (!username) { alert('Enter a username to mute.'); return; }
    if (username.length > 32) { alert('Usernames can be at most 32 characters.'); return; }
    const result = await client.from('account_notification_username_mutes').insert({username});
    if (result.error) {
      alert(result.error.code === '23505' ? 'That username is already muted on this account.' : 'Could not mute username: '+result.error.message);
      return;
    }
    input.value = '';
    await refreshMutedUsernames();
  }
  async function unmuteUsername(id) {
    const result = await client.from('account_notification_username_mutes').delete().eq('id',id);
    if (result.error) { alert('Could not unmute username: '+result.error.message); return; }
    await refreshMutedUsernames();
  }
  $('muteUsernameAdd').onclick = muteUsername;
  $('muteUsernameInput').addEventListener('keydown',e=>{if(e.key==='Enter')muteUsername();});
  async function markNotificationRead(id) {
    const result=await client.from('account_notifications').update({read_at:new Date().toISOString()}).eq('id',id).is('read_at',null);
    if(result.error){alert('Could not mark notification as read: '+result.error.message);return;}
    await refreshNotifications();
  }
  async function markAllNotificationsRead() {
    const result=await client.from('account_notifications').update({read_at:new Date().toISOString()}).is('read_at',null);
    if(result.error){alert('Could not mark notifications as read: '+result.error.message);return;}
    await refreshNotifications();
  }
  $('markAllNotificationsRead').onclick=markAllNotificationsRead;
  function configured() {
    const c = window.NUMDASH_SUPABASE;
    return !!(c && c.url && c.publishableKey && window.supabase && window.supabase.createClient);
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load ' + src));
      document.head.appendChild(script);
    });
  }
  async function ensureDependencies() {
    // A stale or partially cached Pages response can occasionally leave the
    // public config or Supabase CDN global unavailable. Retry with fresh URLs
    // before declaring the online service unconfigured.
    if (!window.NUMDASH_SUPABASE || !window.NUMDASH_SUPABASE.url || !window.NUMDASH_SUPABASE.publishableKey) {
      try { await loadScript('./config.js?v=levelhub-config-20261223-2'); } catch (_) {}
    }
    if (!window.supabase || !window.supabase.createClient) {
      try { await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'); } catch (_) {}
    }
    if (!window.supabase || !window.supabase.createClient) {
      try { await loadScript('https://unpkg.com/@supabase/supabase-js@2'); } catch (_) {}
    }
    if (!window.NUMDASH_SUPABASE || !window.NUMDASH_SUPABASE.url || !window.NUMDASH_SUPABASE.publishableKey) {
      throw new Error('The Level Hub configuration file could not be loaded. Please refresh in a moment; local library features are still available.');
    }
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error('The Supabase client library could not be loaded. Check your connection or content blockers, then refresh.');
    }
  }
  function controls() {
    const ready = !!client;
    const signed = !!session;
    $('authOptions').classList.toggle('hidden', signed);
    $('signOut').classList.toggle('hidden', !signed);
    $('submitCloud').disabled = !ready || !signed || !window.numdashSelectedRecord;
    $('refreshCloud').disabled = !ready;
  }
  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  async function auth(kind) {
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    if (!email || !password) { alert('Enter your email address and password.'); return; }
    const result = kind === 'signup'
      ? await client.auth.signUp({email, password, options: { emailRedirectTo: 'https://fastbearbastbear.github.io/NumPlay-NumDash-Igneous/docs/levelhub/' }})
      : await client.auth.signInWithPassword({email, password});
    if (result.error) { alert(result.error.message); return; }
    if (kind === 'signup' && !result.data.session) status('Account created. Check your email to confirm it, then sign in.');
    else status('Signed in.');
  }
  const COMMUNITY_LEVELS_PER_PAGE=6;
  let communityCurrentPage=1;
  let communityCardMarkup=[];
  function renderCommunityPagination(pageCount) {
    const nav=$('communityLevelPagination');
    if(!nav)return;
    if(pageCount<=1){nav.innerHTML='';nav.classList.add('hidden');return;}
    nav.classList.remove('hidden');
    const dots=Array.from({length:pageCount},(_,i)=>'<button type="button" class="community-page-dot'+(i+1===communityCurrentPage?' active':'')+'" data-community-page="'+(i+1)+'" aria-label="Go to page '+(i+1)+'" aria-current="'+(i+1===communityCurrentPage?'page':'false')+'"></button>').join('');
    nav.innerHTML='<button type="button" class="community-page-arrow" data-community-page="'+Math.max(1,communityCurrentPage-1)+'" aria-label="Previous page" '+(communityCurrentPage===1?'disabled':'')+'>‹</button><span class="community-page-number">'+communityCurrentPage+' / '+pageCount+'</span><div class="community-page-dots">'+dots+'</div><button type="button" class="community-page-arrow" data-community-page="'+Math.min(pageCount,communityCurrentPage+1)+'" aria-label="Next page" '+(communityCurrentPage===pageCount?'disabled':'')+'>›</button>';
    nav.querySelectorAll('[data-community-page]').forEach(b=>b.onclick=()=>{
      const next=Number(b.dataset.communityPage);
      if(!Number.isInteger(next)||next<1||next>pageCount||next===communityCurrentPage)return;
      communityCurrentPage=next;filterCommunityLevels();
      $('communityLevelsHeading')?.scrollIntoView({behavior:'smooth',block:'start'});
    });
  }
  function filterCommunityLevels() {
    const input=$('communityLevelSearch');
    const query=String(input&&input.value||'').trim().toLocaleLowerCase().replace(/^#/,'');
    const host=$('cloudLevels');
    const matches=communityCardMarkup.filter(card=>!query||card.search.includes(query));
    const pageCount=Math.max(1,Math.ceil(matches.length/COMMUNITY_LEVELS_PER_PAGE));
    if(communityCurrentPage>pageCount)communityCurrentPage=pageCount;
    const start=(communityCurrentPage-1)*COMMUNITY_LEVELS_PER_PAGE;
    host.innerHTML=matches.length?matches.slice(start,start+COMMUNITY_LEVELS_PER_PAGE).map(card=>card.html).join(''):'<div class="empty">'+(query?'NO PUBLISHED LEVELS MATCH THAT ID OR NAME.':'NO PUBLISHED LEVELS YET.')+'</div>';
    const count=$('communitySearchCount');
    if(count)count.textContent=query?matches.length+' MATCHING LEVEL'+(matches.length===1?'':'S'):(currentRows.length+' PUBLISHED LEVEL'+(currentRows.length===1?'':'S'));
    renderCommunityPagination(pageCount);
  }

  async function refresh() {
    if (!client) return;
    const cloudHost=$('cloudLevels');
    cloudHost.setAttribute('aria-busy','true');
    // Keep existing cards visible while refreshing. Replacing the entire list
    // with a short loader collapses content above the viewport and causes jumps.
    if(!cloudHost.children.length) cloudHost.innerHTML='<div class="empty">LOADING COMMUNITY LEVELS…</div>';
    const result = await client.from('levels')
      .select('id,level_number,owner_id,name,creator_name,description,file_format,requested_stars,official_stars,difficulty_override,storage_path,version,created_at')
      .eq('status', 'published').order('level_number', {ascending:false}).limit(1000);
    if (result.error) {
      if(!currentRows.length) cloudHost.innerHTML='<div class="empty">Could not load levels: '+esc(result.error.message)+'</div>';
      cloudHost.setAttribute('aria-busy','false');
      return;
    }
    currentRows = result.data || [];
    const adminResult = session ? await client.rpc('is_levelhub_admin') : {data:false,error:null};
    const isAdmin = !!(adminResult && !adminResult.error && adminResult.data === true);
    showAdminStorageMeter(isAdmin);
    const recordsResult = currentRows.length
      ? await client.from('level_records').select('id,level_id,username,percent,status,display_order,created_at').in('level_id',currentRows.map(r=>r.id)).eq('status','approved')
      : {data:[],error:null};
    const approvedRecords = recordsResult.data || [];
    await loadAllCalclists();
    communityCardMarkup = currentRows.length ? currentRows.map(r => {
      const rating = r.official_stars
        ? '<span class="gold">★ ' + r.official_stars + '</span> OFFICIAL'
        : r.requested_stars
          ? '<span class="silver">' + '★'.repeat(r.requested_stars) + '</span> REQUESTED'
          : 'N/A';
      const difficulty = window.numdashDifficultyHtml
        ? window.numdashDifficultyHtml(r.official_stars || r.requested_stars, r.official_stars ? 'gold' : 'silver', r.difficulty_override)
        : '';
      const canDelete = !!session && (r.owner_id === session.user.id || isAdmin);
      const levelRecords = approvedRecords.filter(x=>x.level_id===r.id);
      const completions = levelRecords.filter(x=>Number(x.percent)===100).sort((a,b)=>
        (Number(a.display_order)||999999)-(Number(b.display_order)||999999) || String(a.created_at).localeCompare(String(b.created_at)));
      let recordDisplay = '';
      if(recordsResult.error) {
        recordDisplay = '<div class="record-box">WORLD RECORD DATA COULD NOT BE LOADED.</div>';
      } else if(completions.length) {
        const shown = recordSortNewestFirst[r.id] ? [...completions].reverse() : completions;
        recordDisplay = '<div class="record-box"><strong>COMPLETIONS</strong> <button class="sort-arrow" data-record-sort="' + r.id + '">' +
          (recordSortNewestFirst[r.id] ? '↑ NEWEST FIRST' : '↓ OLDEST FIRST') + '</button><ol class="record-list">' +
          shown.map(x=>'<li><strong>' + esc(completionRole(completions.findIndex(y=>y.id===x.id)+1)) + ':</strong> ' + esc(x.username) + '</li>').join('') +
          '</ol></div>';
      } else {
        const bestRecord = levelRecords.reduce((best,x) => {
          const percent = Number(x.percent) || 0;
          if (!best || percent > Number(best.percent) ||
              (percent === Number(best.percent) && String(x.created_at).localeCompare(String(best.created_at)) > 0)) return x;
          return best;
        }, null);
        recordDisplay = '<div class="record-box"><strong>WR: ' +
          (bestRecord ? Number(bestRecord.percent) + '% by ' + esc(bestRecord.username) : 'N/A') +
          '</strong></div>';
      }
      const localVersion = window.numdashGetCloudVersion ? window.numdashGetCloudVersion(r.id) : null;
      const hasUpdate = localVersion !== null && localVersion < (Number(r.version) || 1);
      const downloadButton = hasUpdate
        ? '<button class="purple" data-download="' + r.id + '" data-update="1">UPDATE</button>'
        : localVersion !== null
          ? '<button class="green" disabled>IN LIBRARY</button>'
          : '<button class="blue" data-download="' + r.id + '">ADD TO LIBRARY</button>';
      const recordForm = session
        ? '<div class="record-form"><input class="field" data-record-username="' + r.id + '" maxlength="32" placeholder="Preferred username"><button class="green" data-record-submit="' + r.id + '">SUBMIT CALCULATOR RESULT</button></div>'
        : '<p class="record-meta">Sign in to submit a World Record or completion from your calculator.</p>';
      return '<article class="clouditem community-level-card" data-admin-level="' + r.id + '" data-level-search="' + esc(String(r.level_number || '') + ' ' + String(r.name || '')).toLocaleLowerCase() + '" style="cursor:pointer">' +
        '<div class="community-card-difficulty">' + difficulty + '</div><div class="community-card-info">' +
        '<p class="community-level-number">LEVEL ID: ' + Number(r.level_number || 0) + '</p><h3>' + esc(r.name) + '</h3><p class="community-card-by">BY ' + esc(r.creator_name || 'UNKNOWN') + ' · ' + esc(r.file_format) + '</p><p class="community-card-rating">' + rating + '</p><p class="community-card-description">' + esc(r.description || 'No description.') + '</p>' +
        recordDisplay + recordForm + '<div class="actions">' + downloadButton +
        (canDelete ? '<button class="red" data-cloud-delete="' + r.id + '">DELETE FROM SERVER</button>' : '') +
        (isAdmin ? '<button class="goldbtn" data-difficulty="' + r.id + '">SET DIFFICULTY</button><button class="purple" data-admin-add-record="' + r.id + '">ADMIN ADD RECORD</button>' : '') +
        '</div></div></article>';
    }).map(html=>({html,search:String((html.match(/data-level-search="([^"]*)"/)||[])[1]||'').toLocaleLowerCase()})) : [];
    communityCurrentPage=1;
    cloudHost.insertAdjacentHTML('beforeend','<div class="empty hidden" id="communitySearchEmpty">NO PUBLISHED LEVELS MATCH THAT ID OR NAME.</div>');
    filterCommunityLevels();
    cloudHost.setAttribute('aria-busy','false');
    window.numdashIsLevelHubAdmin = isAdmin;
    document.querySelectorAll('[data-admin-level]').forEach(card => card.onclick = event => {
      if (event.target.closest('button,input,a')) return;
      if (window.numdashIsLevelHubAdmin) window.numdashAdminSelectLevel(card.dataset.adminLevel);
    });
    document.querySelectorAll('[data-download]').forEach(b => b.onclick = () => download(b.dataset.download, b.dataset.update === '1'));
    document.querySelectorAll('[data-difficulty]').forEach(b => b.onclick = () => setDifficulty(b.dataset.difficulty));
    document.querySelectorAll('[data-cloud-delete]').forEach(b => b.onclick = () => deleteServerLevel(b.dataset.cloudDelete));
    document.querySelectorAll('[data-record-submit]').forEach(b => b.onclick = () => submitLevelRecord(b.dataset.recordSubmit));
    document.querySelectorAll('[data-record-sort]').forEach(b => b.onclick = () => { recordSortNewestFirst[b.dataset.recordSort]=!recordSortNewestFirst[b.dataset.recordSort]; refresh(); });
    document.querySelectorAll('[data-admin-add-record]').forEach(b => b.onclick = () => adminAddLevelRecord(b.dataset.adminAddRecord));
    if (session) { await refreshMySubmissions(); await refreshMyRecordSubmissions(); await refreshMyCompletionHistory(); } else { $('mySubmissions').classList.add('hidden'); $('myRecordSubmissions').classList.add('hidden'); $('myCompletionHistory').classList.add('hidden'); }
    await refreshNotifications();
    if (session) await refreshModeration();
    else {
      await refreshMyLevelWips();
      window.numdashBatchAdmin=false;
      $('openBatchUpload')?.classList.add('hidden');
      $('batchUploadScreen')?.classList.add('hidden');
      $('moderationPanel').classList.add('hidden');
      $('ratingDesk').classList.add('hidden');
    }
    await refreshMyLevelWips();
  }
  async function saveSelectedLevelWip() {
    if(!session){alert('Sign in to save a private level WIP.');return;}
    const r=window.numdashSelectedRecord;
    if(!r||!(r.bytes instanceof Uint8Array)||!r.bytes.length){alert('Select a local level before saving it as a WIP.');return;}
    if(typeof window.numdashRunPortSnapshot!=='function'){alert('The NumDash Port thumbnail renderer is not ready. Refresh the page and try again.');return;}
    const bytes=r.bytes;
    const meta=window.numdashValidateLevelBytes?window.numdashValidateLevelBytes(bytes):null;
    const cameraX=meta&&meta.thumbnailCameraSet?Number(meta.thumbnailX):0;
    const cameraY=meta&&meta.thumbnailCameraSet?Number(meta.thumbnailY):0;
    const suggested=String(r.name||'Untitled Level').trim().slice(0,80);
    const button=$('saveLevelWip'),dialog=$('myWipPreviewDialog'),imageHost=$('myWipPreviewImage');
    if(button)button.disabled=true;
    $('myWipStatus').textContent='Rendering selected level for identification…';
    let previewUrl='';
    try{
      const previewBytes=withSnapshotCamera(bytes,cameraX,cameraY);
      const preview=await window.numdashRunPortSnapshot(previewBytes,suggested||'WIP preview',cameraX,cameraY);
      previewUrl=URL.createObjectURL(preview);
      const previewImage=new Image();
      previewImage.alt='Selected level preview rendered by NumDash Port';
      previewImage.style.cssText='display:block;width:min(100%,680px);max-height:52vh;object-fit:contain';
      previewImage.src=previewUrl;
      await previewImage.decode();
      imageHost.replaceChildren(previewImage);
      const nameInput=$('myWipNameInput');
      nameInput.value=suggested;
      $('myWipPreviewStatus').textContent='Confirm the level shown above, then enter or edit its private name.';
      dialog.classList.remove('hidden');
      const clean=await new Promise(resolve=>{
        const finish=value=>{dialog.classList.add('hidden');$('confirmWipSave').onclick=null;$('cancelWipSave').onclick=null;resolve(value);};
        $('confirmWipSave').onclick=()=>finish(nameInput.value.trim());
        $('cancelWipSave').onclick=()=>finish(null);
        nameInput.focus();
        nameInput.select();
      });
      if(clean===null){$('myWipStatus').textContent='WIP save cancelled.';return;}
      if(!clean||clean.length>80){alert('Enter a WIP name between 1 and 80 characters.');return;}
      const id=crypto.randomUUID(),path=session.user.id+'/'+id+'.ndl';
      const format=new TextDecoder().decode(bytes.slice(0,4));
      $('myWipStatus').textContent='Saving private level…';
      const thumbnailPath=path+'.thumbnail.jpg';
      const upload=await client.storage.from('levels').upload(path,bytes,{contentType:'application/octet-stream',upsert:false});
      if(upload.error)throw upload.error;
      const jpegPreview=await compressSnapshotToJpeg(preview);
      const thumbnailUpload=await client.storage.from('levels').upload(thumbnailPath,jpegPreview,{contentType:'image/jpeg',upsert:false});
      if(thumbnailUpload.error){await client.storage.from('levels').remove([path]);throw thumbnailUpload.error;}
      const inserted=await client.from('levels').insert({
        owner_id:session.user.id,name:clean,creator_name:String(r.creator||'').trim().slice(0,48)||'PRIVATE WIP',
        description:String(r.description||'').slice(0,2000),storage_path:path,file_format:format,
        file_size_bytes:bytes.length,thumbnail_path:thumbnailPath,requested_stars:Number(r.requested)>0?Math.max(1,Math.min(30,Math.round(Number(r.requested)))):null,status:'wip'
      }).select('id').single();
      if(inserted.error){await client.storage.from('levels').remove([path,thumbnailPath]);throw inserted.error;}
      if(window.numdashLinkWipToLibrary)window.numdashLinkWipToLibrary(inserted.data.id,r.id);
      $('myWipStatus').textContent='Saved privately. Only your signed-in account can access this WIP.';
      await refreshMyLevelWips();
    }catch(e){$('myWipStatus').textContent='Could not save WIP: '+(e.message||String(e));}
    finally{
      dialog.classList.add('hidden');
      if(previewUrl)URL.revokeObjectURL(previewUrl);
      imageHost.replaceChildren();
      if(button)button.disabled=false;
    }
  }
  async function refreshMyLevelWips(){
    const host=$('myLevelWipRows');if(!host)return;
    if(!session){host.innerHTML='<div class="empty">SIGN IN TO VIEW YOUR PRIVATE LEVEL WIPS.</div>';return;}
    const result=await client.from('levels').select('id,name,creator_name,description,storage_path,thumbnail_path,file_format,file_size_bytes,requested_stars,created_at')
      .eq('owner_id',session.user.id).eq('status','wip').order('created_at',{ascending:false}).limit(100);
    if(result.error){host.innerHTML='<div class="empty">Could not load your WIPs: '+esc(result.error.message)+'</div>';return;}
    const rows=result.data||[];
    // cloud.js is loaded immediately before run-port.js; wait briefly for its renderer before handling legacy WIPs.
    if(rows.some(row=>!row.thumbnail_path)&&typeof window.numdashRunPortSnapshot!=='function'){
      const deadline=Date.now()+10000;
      while(Date.now()<deadline&&typeof window.numdashRunPortSnapshot!=='function')await new Promise(resolve=>setTimeout(resolve,50));
    }
    // Older WIPs predate saved thumbnails. Render and persist those once so every WIP has a real preview.
    for(const row of rows){
      if(row.thumbnail_path)continue;
      try{
        const downloaded=await client.storage.from('levels').download(row.storage_path);
        if(downloaded.error)throw downloaded.error;
        const bytes=new Uint8Array(await downloaded.data.arrayBuffer());
        const meta=window.numdashValidateLevelBytes?window.numdashValidateLevelBytes(bytes):null;
        if(!meta||typeof window.numdashRunPortSnapshot!=='function')continue;
        const x=meta.thumbnailCameraSet?Number(meta.thumbnailX):0,y=meta.thumbnailCameraSet?Number(meta.thumbnailY):0;
        const blob=await window.numdashRunPortSnapshot(withSnapshotCamera(bytes,x,y),row.name||'WIP thumbnail',x,y);
        const path=row.storage_path+'.thumbnail.jpg';
        const jpeg=await compressSnapshotToJpeg(blob);
        const uploaded=await client.storage.from('levels').upload(path,jpeg,{contentType:'image/jpeg',upsert:true});
        if(uploaded.error)throw uploaded.error;
        const saved=await client.from('levels').update({thumbnail_path:path}).eq('id',row.id).eq('owner_id',session.user.id).eq('status','wip');
        if(saved.error)throw saved.error;
        row.thumbnail_path=path;
      }catch(error){row.thumbnail_error=error.message||String(error);}
    }
    const cards=await Promise.all(rows.map(async row=>{
      let preview='';
      if(row.thumbnail_path){
        const signed=await client.storage.from('levels').createSignedUrl(row.thumbnail_path,3600);
        if(!signed.error&&signed.data?.signedUrl)preview='<img src="'+esc(signed.data.signedUrl)+'" alt="Rendered thumbnail for '+esc(row.name)+'" style="display:block;width:100%;height:92px;object-fit:cover;border:1px solid #75c7e8;border-radius:5px;background:#061629">';
        else preview='<div class="status">Thumbnail could not be loaded: '+esc(signed.error?.message||'unknown error')+'</div>';
      }else preview='<div class="status">'+esc(row.thumbnail_error?'Preview unavailable: '+row.thumbnail_error:'Rendering thumbnail preview…')+'</div>';
      const starOptions='<option value="">NO STAR REQUEST</option>'+Array.from({length:30},(_,i)=>'<option value="'+(i+1)+'" '+(Number(row.requested_stars)==i+1?'selected':'')+'>'+(i+1)+' STAR'+(i?'S':'')+'</option>').join('');
      return '<article class="clouditem"><div style="display:grid;grid-template-columns:112px minmax(0,1fr);gap:10px;align-items:start"><div>'+preview+'</div><div><h3>'+esc(row.name)+'</h3><p>PRIVATE · '+esc(row.creator_name||'')+' · '+Number(row.file_size_bytes||0).toLocaleString()+' bytes</p><label>REQUESTED STARS (OPTIONAL · 1–30)</label><select class="field" data-wip-stars="'+row.id+'" style="width:100%">'+starOptions+'</select><button class="blue" type="button" data-save-wip-stars="'+row.id+'">SAVE STAR REQUEST</button><label class="status" style="display:block;margin-top:8px">UPDATE WIP FILE (.NDL)</label><input type="file" accept=".ndl" data-wip-file="'+row.id+'" class="field" style="width:100%"><button class="goldbtn" type="button" data-update-wip="'+row.id+'">UPDATE FROM .NDL FILE</button><button class="purple" type="button" data-update-wip-calculator="'+row.id+'">UPDATE FROM CONNECTED CALCULATOR</button></div></div><div class="actions"><button class="green" data-submit-wip="'+row.id+'">PUBLISH</button><button class="red" data-delete-wip="'+row.id+'">DELETE WIP</button></div></article>';
    }));
    host.innerHTML=cards.join('')||'<div class="empty">NO PRIVATE LEVEL WIPS YET. SELECT A LEVEL FROM YOUR BROWSER LIBRARY AND SAVE IT HERE.</div>';
  }
  async function updateSavedWipFromCalculator(id,button){
    if(!session)return;
    if(typeof window.numdashReadCalculatorLevel!=='function'){alert('Calculator transfer is unavailable. Refresh, then connect your calculator or choose Use Port.');return;}
    const original=button.textContent;button.disabled=true;button.textContent='READING CALCULATOR…';
    try{
      const result=await window.numdashReadCalculatorLevel();
      if(!result||!(result.bytes instanceof Uint8Array))throw new Error('The selected calculator slot did not return a valid NumDash level.');
      await updateSavedWipFile(id,new File([result.bytes],'calculator-slot-'+Number(result.slot||0)+'.ndl',{type:'application/octet-stream'}));
    }catch(error){alert('Could not update WIP from calculator: '+(error.message||String(error)));}
    finally{button.disabled=false;button.textContent=original;}
  }
  async function updateSavedWipStars(id,value){
    if(!session)return;
    const requested=value===''?null:Number(value);
    if(requested!==null&&(!Number.isInteger(requested)||requested<1||requested>30)){alert('Requested stars must be optional or between 1 and 30.');return;}
    const result=await client.from('levels').update({requested_stars:requested}).eq('id',id).eq('owner_id',session.user.id).eq('status','wip').select('id').maybeSingle();
    if(result.error||!result.data){alert('Could not update the WIP star request: '+(result.error?.message||'WIP not found or not owned by this account.'));return;}
    await refreshMyLevelWips();
  }
  async function updateSavedWipFile(id,file){
    if(!session||!file)return;
    if(!/\.ndl$/i.test(file.name)){alert('Choose a NumDash .ndl file.');return;}
    const current=await client.from('levels').select('id,name,storage_path,thumbnail_path,requested_stars').eq('id',id).eq('owner_id',session.user.id).eq('status','wip').maybeSingle();
    if(current.error||!current.data){alert('That WIP could not be found.');return;}
    const bytes=new Uint8Array(await file.arrayBuffer());
    const meta=window.numdashValidateLevelBytes?window.numdashValidateLevelBytes(bytes):null;
    if(!meta){alert('The selected file is not a valid NumDash level.');return;}
    if(typeof window.numdashRunPortSnapshot!=='function'){alert('The NumDash Port thumbnail renderer is not ready. Refresh the page and try again.');return;}
    const x=meta.thumbnailCameraSet?Number(meta.thumbnailX):0,y=meta.thumbnailCameraSet?Number(meta.thumbnailY):0;
    const base=session.user.id+'/'+crypto.randomUUID()+'.ndl',thumbPath=base+'.thumbnail.jpg';
    try{
      const snapshot=await window.numdashRunPortSnapshot(withSnapshotCamera(bytes,x,y),current.data.name||'WIP thumbnail',x,y);
      const upload=await client.storage.from('levels').upload(base,bytes,{contentType:'application/octet-stream',upsert:false});
      if(upload.error)throw upload.error;
      const jpegSnapshot=await compressSnapshotToJpeg(snapshot);
      const thumb=await client.storage.from('levels').upload(thumbPath,jpegSnapshot,{contentType:'image/jpeg',upsert:false});
      if(thumb.error){await client.storage.from('levels').remove([base]);throw thumb.error;}
      const saved=await client.from('levels').update({storage_path:base,thumbnail_path:thumbPath,file_format:new TextDecoder().decode(bytes.slice(0,4)),file_size_bytes:bytes.length})
        .eq('id',id).eq('owner_id',session.user.id).eq('status','wip').select('id').maybeSingle();
      if(saved.error||!saved.data){await client.storage.from('levels').remove([base,thumbPath]);throw saved.error||new Error('WIP ownership check failed.');}
      await client.storage.from('levels').remove([current.data.storage_path,current.data.thumbnail_path].filter(Boolean));
      await refreshMyLevelWips();
      alert('WIP file and rendered thumbnail updated.');
    }catch(error){alert('Could not update WIP file: '+(error.message||String(error)));}
  }
  async function submitSavedWip(id){
    if(!session)return;
    const found=await client.from('levels').select('id,owner_id,name,creator_name,description,storage_path,requested_stars,file_format,file_size_bytes')
      .eq('id',id).eq('owner_id',session.user.id).eq('status','wip').maybeSingle();
    if(found.error||!found.data){alert('That private WIP could not be found. Refresh the list and try again.');return;}
    const file=await client.storage.from('levels').download(found.data.storage_path);
    if(file.error){alert('Could not load your private WIP file: '+file.error.message);return;}
    const bytes=new Uint8Array(await file.data.arrayBuffer());
    if(window.numdashValidateLevelBytes&&!window.numdashValidateLevelBytes(bytes)){alert('This WIP file failed its NumDash integrity check.');return;}
    window.numdashSelectedRecord={id:'wip-'+id,name:found.data.name,creator:found.data.creator_name,description:found.data.description,requested:found.data.requested_stars,bytes};
    publishingWipId=id;publishingUpdateLevelId=null;
    await openPublishForm();
    $('publishForm').scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function deleteSavedWip(id){
    if(!session||!confirm('Permanently delete this private WIP?'))return;
    const found=await client.from('levels').select('id,storage_path,thumbnail_path').eq('id',id).eq('owner_id',session.user.id).eq('status','wip').maybeSingle();
    if(found.error||!found.data){alert('That WIP is no longer available.');return;}
    const removed=await client.from('levels').delete().eq('id',id).eq('owner_id',session.user.id).eq('status','wip');
    if(removed.error){alert('Could not delete WIP: '+removed.error.message);return;}
    await client.storage.from('levels').remove([found.data.storage_path,found.data.thumbnail_path].filter(Boolean));
    await refreshMyLevelWips();
  }
  async function refreshMySubmissions() {
    const panel = $('mySubmissions');
    const result = await client.from('levels')
      .select('id,level_number,owner_id,name,creator_name,description,status,rejection_reason,storage_path')
      .eq('owner_id', session.user.id).neq('status','wip').order('created_at', {ascending:false}).limit(100);
    if (result.error) { panel.classList.remove('hidden'); $('mySubmissionRows').innerHTML = '<div class="empty">Could not load your submissions: ' + esc(result.error.message) + '</div>'; return; }
    const rows = result.data || [];
    const updatesResult = rows.length ? await client.from('level_updates').select('id,level_id,status,rejection_reason,created_at').in('level_id',rows.map(x=>x.id)).order('created_at',{ascending:false}) : {data:[],error:null};
    const updatesByLevel = new Map();
    (updatesResult.data||[]).forEach(x=>{if(!updatesByLevel.has(x.level_id))updatesByLevel.set(x.level_id,[]);updatesByLevel.get(x.level_id).push(x)});
    panel.classList.toggle('hidden', !rows.length);
    $('mySubmissionRows').innerHTML = rows.length ? rows.map(r => {
      const updates=updatesByLevel.get(r.id)||[];
      const updateStatus=updates.map(x=>'<p>UPDATE · '+esc(String(x.status||'').toUpperCase())+(x.rejection_reason?' · '+esc(x.rejection_reason):'')+'</p>').join('');
      return '<article class="clouditem"><p class="community-level-number">LEVEL ID: ' + Number(r.level_number || 0) + '</p><h3>' + esc(r.name) + '</h3><p>' + esc(r.creator_name || 'UNKNOWN') + ' · ' + esc(String(r.status || '').toUpperCase()) + '</p>' + updateStatus +
      (r.rejection_reason ? '<p>' + esc(r.rejection_reason) + '</p>' : '') +
      (r.status === 'published' ? '<button class="purple" data-my-calculator-update="' + r.id + '">Update Level File</button><button class="blue" data-my-edit-description="' + r.id + '">EDIT ONLINE DESCRIPTION</button><p class="record-meta">Connect your calculator, choose the slot containing your revised level, then upload that slot as a pending update.</p>' : '') +
      '<button class="red" data-my-delete="' + r.id + '">DELETE MY LEVEL</button></article>';
    }).join('') : '';
    document.querySelectorAll('[data-my-delete]').forEach(b => b.onclick = () => deleteServerLevel(b.dataset.myDelete));
    document.querySelectorAll('[data-my-edit-description]').forEach(b => b.onclick = () => editOnlineDescription(b.dataset.myEditDescription));
    document.querySelectorAll('[data-my-calculator-update]').forEach(b => b.onclick = () => submitCalculatorLevelUpdate(b.dataset.myCalculatorUpdate));
  }
  async function editOnlineDescription(id) {
    const row = currentRows.find(r => r.id === id);
    const submission = row || null;
    const owned = submission && submission.owner_id === session.user.id && submission.status === 'published'
      ? submission
      : (await client.from('levels').select('id,owner_id,name,description,status').eq('id',id).eq('owner_id',session.user.id).eq('status','published').maybeSingle()).data;
    if (!owned) { alert('This published level is no longer available to edit from your uploader account. Refresh and try again.'); return; }
    const description = prompt('Edit the online description for "' + owned.name + '":', owned.description || '');
    if (description === null) return;
    const value = description.trim();
    if (value.length > 5000) { alert('Descriptions can be at most 5,000 characters.'); return; }
    const result = await client.from('levels')
      .update({description:value})
      .eq('id',id)
      .eq('owner_id',session.user.id)
      .eq('status','published')
      .select('id')
      .maybeSingle();
    if (result.error) { alert('Could not update the online description: ' + result.error.message); return; }
    if (!result.data) { alert('The description was not changed. Only the account that uploaded this published level can edit it.'); return; }
    status('Updated the online description for "' + owned.name + '".');
    await refresh();
  }
  async function refreshMyRecordSubmissions() {
    const panel=$('myRecordSubmissions');
    const result=await client.from('level_records').select('id,level_id,username,percent,status,rejection_reason,created_at')
      .eq('submitted_by',session.user.id).order('created_at',{ascending:false}).limit(100);
    if(result.error){panel.classList.remove('hidden');$('myRecordRows').innerHTML='<div class="empty">Could not load record submissions: '+esc(result.error.message)+'</div>';return;}
    const rows=result.data||[];
    panel.classList.toggle('hidden',!rows.length);
    $('myRecordRows').innerHTML=rows.length?rows.map(x=>{
      const level=currentRows.find(r=>r.id===x.level_id);
      return '<article class="clouditem"><h3>'+esc(level?level.name:'Community level')+'</h3><p>'+esc(x.username)+' · '+Number(x.percent)+'% · '+esc(String(x.status).toUpperCase())+'</p>'+
        (x.rejection_reason?'<p>'+esc(x.rejection_reason)+'</p>':'')+'</article>';
    }).join(''):'';
  }
  let myCompletionHistoryRows = [];
  let myCompletionUsernames = [];
  function renderMyCompletionHistory() {
    const selected = $('completionIdentity').value || 'all';
    const matching = myCompletionHistoryRows.filter(x => {
      if (selected === 'all') return x.submitted_by === session.user.id || myCompletionUsernames.some(n => n.toLowerCase() === String(x.username||'').toLowerCase());
      if (selected === 'account') return x.submitted_by === session.user.id;
      return String(x.username||'').toLowerCase() === selected.toLowerCase();
    });
    const verified = matching.filter(x => Number(x.display_order) === 1);
    const victories = matching.filter(x => Number(x.display_order) > 1);
    const renderRows = rows => rows.length ? rows.map(x =>
      '<div class="record-box"><strong>'+esc(x.levels?.name || 'Published level')+'</strong><div class="record-meta">'+esc(x.username)+' · '+esc(completionRole(Number(x.display_order)||1))+'</div></div>'
    ).join('') : '<div class="empty">NO LEVELS FOUND FOR THIS IDENTITY.</div>';
    $('myVerifiedLevels').innerHTML = renderRows(verified);
    $('myVictories').innerHTML = renderRows(victories);
  }
  async function refreshMyCompletionHistory() {
    const panel = $('myCompletionHistory');
    panel.classList.remove('hidden');
    const own = await client.from('level_records').select('username,created_at')
      .eq('submitted_by',session.user.id).eq('percent',100).order('created_at',{ascending:true}).limit(1000);
    if (own.error) {
      $('myVerifiedLevels').innerHTML = '<div class="empty">Could not load your completion usernames: '+esc(own.error.message)+'</div>';
      $('myVictories').innerHTML = '';
      return;
    }
    const seen = new Set();
    myCompletionUsernames = [];
    for (const row of own.data || []) {
      const name = String(row.username || '').trim();
      const key = name.toLowerCase();
      if (name && !seen.has(key)) { seen.add(key); myCompletionUsernames.push(name); }
    }
    const select = $('completionIdentity');
    const previous = select.value || 'all';
    select.innerHTML = '<option value="all">SHOW ALL</option><option value="account">THIS ACCOUNT</option>' +
      myCompletionUsernames.map(name => '<option value="'+esc(name)+'">'+esc(name)+'</option>').join('');
    if ([...select.options].some(o => o.value === previous)) select.value = previous;
    const records = await client.from('level_records')
      .select('id,level_id,submitted_by,username,percent,display_order,created_at,levels!inner(id,name,status)')
      .eq('status','approved').eq('percent',100).eq('levels.status','published')
      .order('created_at',{ascending:true}).limit(5000);
    if (records.error) {
      $('myVerifiedLevels').innerHTML = '<div class="empty">Could not load approved completions: '+esc(records.error.message)+'</div>';
      $('myVictories').innerHTML = '';
      return;
    }
    myCompletionHistoryRows = records.data || [];
    renderMyCompletionHistory();
    select.onchange = renderMyCompletionHistory;
  }
  function completionRole(position) {
    const names=['Verifier','First Victor','Second Victor','Third Victor','Fourth Victor','Fifth Victor','Sixth Victor','Seventh Victor','Eighth Victor','Ninth Victor','Tenth Victor'];
    if(position<=names.length)return names[position-1];
    const n=position-1, mod100=n%100, suffix=mod100>=11&&mod100<=13?'th':n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th';
    return n+suffix+' Victor';
  }
  async function submitLevelRecord(id) {
    if(!session){alert('Sign in before submitting a World Record or completion.');return;}
    const row=currentRows.find(x=>x.id===id);
    if(!row){alert('That published level could not be found. Refresh and try again.');return;}
    const username=String(document.querySelector('[data-record-username="'+id+'"]')?.value||'').trim();
    if(!username){alert('Enter the username you want displayed on the record.');return;}
    if(username.length>32){alert('Usernames must be 32 characters or fewer.');return;}
    if(typeof window.numdashReadCalculatorProgress!=='function'){alert('The calculator transfer module is not ready. Refresh the page.');return;}
    try{
      status('Reading the selected calculator slot and validating its saved progress…');
      const calcResult=await window.numdashReadCalculatorProgress();
      if(calcResult.percent<1)throw new Error('The selected calculator slot has no Normal Mode progress to submit.');
      const stored=await client.storage.from('levels').download(row.storage_path);
      if(stored.error)throw stored.error;
      const serverBytes=new Uint8Array(await stored.data.arrayBuffer()), localBytes=calcResult.bytes;
      if(serverBytes.length!==localBytes.length)throw new Error('The selected calculator slot does not contain this exact published level. Download the published level into that slot first.');
      for(let i=0;i<serverBytes.length;i++)if(serverBytes[i]!==localBytes[i])
        throw new Error('The selected calculator slot does not contain this exact published level. Download the published level into that slot first.');
      const source=calcResult.source==='port'?'port':'calculator';
      const saved=await client.rpc('submit_level_record_with_source',{p_level_id:id,p_username:username,p_percent:calcResult.percent,p_source:source});
      if(saved.error)throw saved.error;
      status((window.numdashIsLevelHubAdmin?'Administrator record approved immediately. ':'Submission received and awaiting administrator approval. ')+row.name+' · '+calcResult.percent+'%.');
      alert(window.numdashIsLevelHubAdmin?'Your record was approved immediately.':'Your record was submitted for administrator approval.');
      await refresh();
    }catch(e){alert('Record submission failed: '+(e.message||String(e)));status('Record submission failed: '+(e.message||String(e)));}
  }
  async function adminAddLevelRecord(id) {
    if(!window.numdashIsLevelHubAdmin)return;
    const username=prompt('Username to record as a completion or World Record:');
    if(username===null)return;
    const percentText=prompt('Verified Normal Mode percentage (1–100):','100');
    if(percentText===null)return;
    const percent=Number(percentText);
    if(!Number.isInteger(percent)||percent<1||percent>100){alert('Enter a whole percentage from 1 to 100.');return;}
    let position=null;
    if(percent===100){
      const textPosition=prompt('Completion position (1 = Verifier, 2 = First Victor, etc.). Leave blank to append as the newest completion.','');
      if(textPosition===null)return;
      if(textPosition.trim()!==''){
        position=Number(textPosition);
        if(!Number.isInteger(position)||position<1){alert('Enter a positive whole-number position, or leave it blank.');return;}
      }
    }
    const result=await client.rpc('admin_add_level_record',{p_level_id:id,p_username:username.trim(),p_percent:percent,p_position:position});
    if(result.error){alert('Could not add record: '+result.error.message);return;}
    await refresh();
  }
  async function addVerifiedImpossibleLevelToCalclist(recordId) {
    const record=await client.from('level_records').select('level_id').eq('id',recordId).maybeSingle();
    if(record.error)throw record.error;
    if(!record.data?.level_id)return;
    const levelId=record.data.level_id;
    const impossible=await client.from('calclist_entries').select('level_id').eq('list_type','impossible').eq('level_id',levelId).maybeSingle();
    if(impossible.error)throw impossible.error;
    if(!impossible.data)return;
    const existing=await client.from('calclist_entries').select('level_id,position,levels!inner(official_stars,requested_stars)').eq('list_type','calclist').order('position',{ascending:true});
    if(existing.error)throw existing.error;
    const rows=existing.data||[];
    if(rows.some(row=>row.level_id===levelId))return;
    const level=await client.from('levels').select('official_stars,requested_stars,status').eq('id',levelId).maybeSingle();
    if(level.error)throw level.error;
    if(!level.data||level.data.status!=='published')return;
    const selectedStars=Number(level.data.official_stars)||Number(level.data.requested_stars)||0;
    let position=rows.length;
    if(selectedStars>0&&rows.length){
      const rated=rows.map(row=>({row,stars:Number(row.levels?.official_stars)||Number(row.levels?.requested_stars)||0}))
        .filter(item=>item.stars>0).sort((a,b)=>Number(a.row.position)-Number(b.row.position));
      if(rated.length){
        const highest=Math.max(...rated.map(item=>item.stars));
        const lowest=Math.min(...rated.map(item=>item.stars));
        if(selectedStars>highest)position=Number(rated[0].row.position);
        else if(selectedStars<lowest)position=rows.length;
        else {
          const next=rated.find(item=>item.stars<=selectedStars);
          position=next?Number(next.row.position):rows.length;
        }
      }
    }
    position=Math.max(0,Math.min(rows.length,position));
    for(const row of rows.filter(item=>Number(item.position)>=position).sort((a,b)=>Number(b.position)-Number(a.position))){
      const shifted=await client.from('calclist_entries').update({position:Number(row.position)+1}).eq('list_type','calclist').eq('level_id',row.level_id);
      if(shifted.error)throw shifted.error;
    }
    const saved=await client.from('calclist_entries').insert({list_type:'calclist',level_id:levelId,position});
    if(saved.error)throw saved.error;
  }
  async function reviewLevelRecord(id,nextStatus) {
    const reason=nextStatus==='rejected'?prompt('Optional reason for rejecting this record:'):'';
    if(reason===null)return;
    const result=await client.rpc('admin_review_level_record',{p_record_id:id,p_status:nextStatus,p_rejection_reason:reason||''});
    if(result.error){alert(result.error.message);return;}
    if(nextStatus==='approved'){
      try{await addVerifiedImpossibleLevelToCalclist(id);}
      catch(error){alert('The record was approved, but the Impossible Calclist level could not be added to the normal Calclist: '+(error.message||String(error)));}
    }
    await refresh();
    if(nextStatus==='approved')await loadAllCalclists();
  }
  async function removeLevelRecord(id) {
    if(!confirm('Permanently remove this World Record or completion? This may change the displayed WR or completion order.'))return;
    const result=await client.rpc('admin_remove_level_record',{p_record_id:id});
    if(result.error){alert(result.error.message);return;}
    await refresh();
  }
  async function deleteServerLevel(id) {
    const row = currentRows.find(r => r.id === id);
    let target = row;
    if (!target) {
      const found = await client.from('levels').select('id,owner_id,name,storage_path').eq('id', id).maybeSingle();
      if (found.error || !found.data) { alert('Could not find that server level. Refresh and try again.'); return; }
      target = found.data;
    }
    if (!session) { alert('Sign in to delete a server level.'); return; }
    const adminCheck = await client.rpc('is_levelhub_admin');
    const isAdmin = !adminCheck.error && adminCheck.data === true;
    if (target.owner_id !== session.user.id && !isAdmin) { alert('You can only delete levels uploaded by your account.'); return; }
    if (!confirm('Permanently delete "' + target.name + '" from the server? This cannot be undone.')) return;
    const updateFiles = await client.from('level_updates').select('storage_path').eq('level_id',id);
    if (updateFiles.error) { alert('Could not check stored update files: ' + updateFiles.error.message); return; }
    const paths = [target.storage_path, ...(updateFiles.data||[]).map(x=>x.storage_path)].filter(Boolean);
    const fileResult = await client.storage.from('levels').remove(paths);
    if (fileResult.error) { alert('The level or its update files could not be deleted: ' + fileResult.error.message); return; }
    const rowResult = await client.from('levels').delete().eq('id', id);
    if (rowResult.error) {
      alert('The file was removed, but the level record could not be deleted. Please contact an administrator. ' + rowResult.error.message);
      return;
    }
    status('Deleted "' + target.name + '" from the server.');
    await refresh();
  }
  async function download(id, isUpdate = false) {
    const row = currentRows.find(r => r.id === id);
    if (!row) return;
    try {
      const {data, error} = await client.storage.from('levels').createSignedUrl(row.storage_path, 60);
      if (error) throw error;
      const response = await fetch(data.signedUrl);
      if (!response.ok) throw new Error('The community level download failed (' + response.status + ').');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!window.numdashAddCloudLevel) throw new Error('The browser level library is not ready. Refresh the page and try again.');
      await window.numdashAddCloudLevel(bytes, {
        name: row.name, creator: row.creator_name || '', description: row.description || '',
        requestedStars: Number(row.requested_stars) || 0, officialStars: Number(row.official_stars) || 0, difficultyOverride: row.difficulty_override || '', cloudLevelId: row.id, cloudVersion: Number(row.version) || 1
      });
      status((isUpdate ? 'Updated “' : 'Added “') + row.name + '” in My Browser Library. Select a calculator slot and choose DOWNLOAD TO CALCULATOR to transfer it.');
    } catch (e) { alert('Could not add community level: ' + (e.message || String(e))); }
  }
  function safeName(s) { return String(s || 'level').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 48) || 'level'; }
  let publishingUpdateLevelId = null;
  let publishingWipId = null;
  let snapshotCamera = { x: 0, y: 0 };
  let snapshotPreviewBlob = null;
  function snapshotCrc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  async function compressSnapshotToJpeg(blob) {
    if (!(blob instanceof Blob)) throw new Error('The generated level thumbnail is not a valid image.');
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d', {alpha:false});
      if (!context) throw new Error('Could not prepare the JPEG thumbnail encoder.');
      context.fillStyle = '#ffffff';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0);
      const jpeg = await new Promise((resolve,reject) => canvas.toBlob(
        result => result ? resolve(result) : reject(new Error('Could not encode the level thumbnail as JPEG.')),
        'image/jpeg',0.88
      ));
      return jpeg;
    } finally {
      bitmap.close();
    }
  }
  function withSnapshotCamera(source, x, y) {
    if (!(source instanceof Uint8Array) || source.length < 16) throw new Error('The selected level file is invalid.');
    if (!Number.isInteger(x) || x < 0 || x > 2100 || !Number.isInteger(y) || y < 0 || y > 39)
      throw new Error('Choose a camera position within the allowed grid.');
    const magic = new TextDecoder().decode(source.slice(0, 4));
    if (!['NDL1','NDL2','NDL3','NDL4','NDL5'].includes(magic)) throw new Error('Unsupported NumDash level format.');
    const oldHeader = magic === 'NDL5' ? 24 : magic === 'NDL4' ? 19 : magic === 'NDL3' ? 17 : 16;
    const payloadLength = source[8] | (source[9] << 8);
    const objectEnd = oldHeader + payloadLength;
    if (objectEnd > source.length) throw new Error('The level object data is truncated.');
    const output = new Uint8Array(24 + payloadLength);
    output.set(source.slice(0, 8), 0);
    output.set(source.slice(10, 16), 10);
    output[16] = magic === 'NDL1' || magic === 'NDL2' ? source[15] : source[16];
    if (magic === 'NDL4' || magic === 'NDL5') output.set(source.slice(17, 19), 17);
    output[19] = 1;
    output[20] = x & 255; output[21] = x >>> 8;
    output[22] = y & 255; output[23] = y >>> 8;
    output.set(source.slice(oldHeader, objectEnd), 24);
    output[0] = 78; output[1] = 68; output[2] = 76; output[3] = 53;
    output[8] = payloadLength & 255; output[9] = payloadLength >>> 8;
    const crc = snapshotCrc32(output.subarray(8));
    output[4] = crc & 255; output[5] = (crc >>> 8) & 255;
    output[6] = (crc >>> 16) & 255; output[7] = (crc >>> 24) & 255;
    return output;
  }
  function setSnapshotCameraUi(x, y) {
    snapshotCamera = { x: Math.max(0, Math.min(2100, Math.round(x))), y: Math.max(0, Math.min(39, Math.round(y))) };
    $('snapshotCameraX').value = String(snapshotCamera.x);
    $('snapshotCameraY').value = String(snapshotCamera.y);
    $('snapshotCameraXValue').textContent = String(snapshotCamera.x);
    $('snapshotCameraYValue').textContent = String(snapshotCamera.y);
    snapshotPreviewBlob = null;
    $('snapshotStatus').textContent = 'Position changed. Preview this position before submitting.';
  }
  async function renderSnapshotPreview() {
    const r = window.numdashSelectedRecord;
    if (!r || typeof window.numdashRunPortSnapshot !== 'function') throw new Error('The NumDash Port renderer is not ready. Refresh the page and try again.');
    const button = $('snapshotPreviewButton');
    button.disabled = true;
    $('snapshotStatus').textContent = 'Rendering with the NumDash Port…';
    try {
      const bytes = withSnapshotCamera(r.bytes, snapshotCamera.x, snapshotCamera.y);
      const blob = await window.numdashRunPortSnapshot(bytes, r.name || 'Level thumbnail', snapshotCamera.x, snapshotCamera.y);
      snapshotPreviewBlob = blob;
      const host = $('snapshotPreview');
      if (host.dataset.objectUrl) URL.revokeObjectURL(host.dataset.objectUrl);
      const url = URL.createObjectURL(blob);
      host.dataset.objectUrl = url;
      host.innerHTML = '<div style="width:min(100%,640px);aspect-ratio:16/9;overflow:hidden;border:1px solid #75c7e8;border-radius:6px;background:#061629"><img alt="Live NumDash Port thumbnail preview, cropped to 16:9" style="display:block;width:100%;height:100%;object-fit:cover;object-position:center" src="' + url + '"></div><p class="status" style="margin:6px 0 0">16:9 CROPPED THUMBNAIL PREVIEW · CENTER CROP</p>';
      $('snapshotStatus').textContent = 'Preview ready. This exact camera position will be saved with the submitted level.';
    } finally { button.disabled = false; }
  }
  async function openPublishForm() {
    const r = window.numdashSelectedRecord;
    if (!r || !session) { alert('Select a local level and sign in first.'); return; }
    publishingUpdateLevelId = null;
    if (r.cloudLevelId) {
      const owned = await client.from('levels').select('id,owner_id,status').eq('id',r.cloudLevelId).eq('owner_id',session.user.id).eq('status','published').maybeSingle();
      if (owned.data) publishingUpdateLevelId = owned.data.id;
    }
    const updateMode = !!publishingUpdateLevelId;
    $('publishForm').querySelector('h3').textContent = updateMode ? 'SUBMIT LEVEL UPDATE' : 'REVIEW PUBLISH DETAILS';
    $('confirmPublish').textContent = updateMode ? 'SUBMIT UPDATE FOR APPROVAL' : 'SUBMIT FOR MODERATION';
    ['publishName','publishCreator','publishDescription'].forEach(id => {
      const field = $(id); field.disabled = updateMode;
      if (field.previousElementSibling) field.previousElementSibling.classList.toggle('hidden', updateMode);
      field.classList.toggle('hidden', updateMode);
    });
    $('publishForm').querySelector('p').textContent = updateMode
      ? 'This submits a new file version for the published level. The current public version stays available until an administrator approves the update.'
      : 'These names are shown publicly on the community level page. Your signed-in account remains the private uploader/owner.';
    publishingWipId = publishingWipId || null;
    $('publishName').value = String(r.name || '').trim();
    $('publishCreator').value = String(r.creator || '').trim();
    $('publishDescription').value = String(r.description || '').trim();
    $('publishRequestedStars').value = Number(r.requested)>=1&&Number(r.requested)<=30?String(Math.round(Number(r.requested))):'';
    const decoded = window.numdashValidateLevelBytes ? window.numdashValidateLevelBytes(r.bytes) : null;
    setSnapshotCameraUi(decoded && decoded.thumbnailCameraSet ? decoded.thumbnailX : 0,
      decoded && decoded.thumbnailCameraSet ? decoded.thumbnailY : 0);
    snapshotPreviewBlob = null;
    const snapshotHost=$('snapshotPreview');
    if(snapshotHost.dataset.objectUrl)URL.revokeObjectURL(snapshotHost.dataset.objectUrl);
    snapshotHost.dataset.objectUrl='';
    snapshotHost.innerHTML = '';
    $('publishStatus').textContent = '';
    $('publishForm').classList.remove('hidden');
    renderSnapshotPreview().catch(error => $('snapshotStatus').textContent = 'Preview unavailable: ' + (error.message || String(error)));
    $('publishName').focus();
  }

  async function submitLevelUpdate(r) {
    if (!publishingUpdateLevelId || !r || r.cloudLevelId !== publishingUpdateLevelId) {
      alert('Select the downloaded copy of your own published level before submitting an update.'); return;
    }
    const latest = await client.from('levels').select('id,version').eq('id',publishingUpdateLevelId).eq('owner_id',session.user.id).eq('status','published').maybeSingle();
    if (latest.error || !latest.data) { alert('Could not verify the current published version. Refresh and try again.'); return; }
    if ((Number(r.cloudVersion)||1) !== (Number(latest.data.version)||1)) {
      alert('Your Browser Library copy is out of date. Use the purple UPDATE button on the community level first, then submit your new version.');
      return;
    }
    if (!confirm('Submit a new version of this level for administrator approval? The current published version will remain live until approval.')) return;
    const id = crypto.randomUUID();
    const path = session.user.id + '/' + id + '.ndl';
    const submissionBytes = withSnapshotCamera(r.bytes, snapshotCamera.x, snapshotCamera.y);
    const format = new TextDecoder().decode(submissionBytes.slice(0,4));
    $('confirmPublish').disabled = true;
    $('publishStatus').textContent = 'Uploading update…';
    try {
      const upload = await client.storage.from('levels').upload(path, submissionBytes, {contentType:'application/octet-stream',upsert:false});
      if (upload.error) throw upload.error;
      const insert = await client.from('level_updates').insert({level_id:publishingUpdateLevelId,owner_id:session.user.id,storage_path:path,file_format:format,file_size_bytes:submissionBytes.length});
      if (insert.error) { await client.storage.from('levels').remove([path]); throw insert.error; }
      $('publishForm').classList.add('hidden');
      $('publishStatus').textContent = 'Update submitted. The existing published version remains live until an administrator approves this update.';
      status('Level update submitted for administrator approval.');
      publishingUpdateLevelId = null;
      await refresh();
    } catch(e) {
      const message = e && e.code === '23505' ? 'An update for this level is already awaiting administrator approval.' : (e.message || String(e));
      $('publishStatus').textContent = message;
      alert('Could not submit level update: ' + message);
    } finally { $('confirmPublish').disabled = false; }
  }
  async function submitCalculatorLevelUpdate(levelId) {
    if (!session) { alert('Sign in with the account that originally uploaded this level.'); return; }
    const owned = await client.from('levels').select('id,name,owner_id,status').eq('id',levelId).eq('owner_id',session.user.id).eq('status','published').maybeSingle();
    if (owned.error || !owned.data) { alert('Only the original uploader account can submit an update for this published level.'); return; }
    if (typeof window.numdashReadCalculatorLevel !== 'function') {
      alert('The calculator transfer module is not ready. Refresh the page and reconnect your calculator.');
      return;
    }
    if (!window.confirm('Read the selected calculator slot and submit it as a new version of "' + owned.data.name + '"? The current public version will remain live until an administrator approves the update.')) return;
    try {
      status('Reading the selected level from your calculator…');
      const calculatorLevel = await window.numdashReadCalculatorLevel();
      const bytes = calculatorLevel.bytes;
      const format = new TextDecoder().decode(bytes.slice(0,4));
      const id = crypto.randomUUID();
      const path = session.user.id + '/' + id + '.ndl';
      status('Uploading calculator slot ' + calculatorLevel.slot + ' as a pending update…');
      const upload = await client.storage.from('levels').upload(path, bytes, {contentType:'application/octet-stream',upsert:false});
      if (upload.error) throw upload.error;
      const insert = await client.from('level_updates').insert({
        level_id:levelId, owner_id:session.user.id, storage_path:path,
        file_format:format, file_size_bytes:bytes.length
      });
      if (insert.error) {
        await client.storage.from('levels').remove([path]);
        throw insert.error;
      }
      status('Calculator slot ' + calculatorLevel.slot + ' submitted as an update for administrator approval. The published version is unchanged.');
      await refresh();
    } catch (e) {
      const message = e && e.code === '23505'
        ? 'An update for this level is already awaiting administrator approval.'
        : (e.message || String(e));
      status('Could not submit calculator update: ' + message);
      alert('Could not submit calculator update: ' + message);
    }
  }


  window.numdashBatchPublish = async items => {
    if (!session) throw new Error('Sign in before publishing levels.');
    const adminCheck = await client.rpc('is_levelhub_admin');
    if (adminCheck.error || adminCheck.data !== true) throw new Error('Moderator access is required for batch publishing.');
    if (!Array.isArray(items) || !items.length || items.length > 16) throw new Error('Choose between 1 and 16 levels.');
    const uploaded=[];
    try {
      for (let i=0;i<items.length;i++) {
        const item=items[i], bytes=item.bytes;
        if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('Missing level data for '+(item.sourceName||('item '+(i+1)))+'.');
        const name=String(item.name||'').trim(), creator=String(item.creator||'').trim(), description=String(item.description||'').trim();
        const stars=Math.max(0,Math.min(30,Math.round(Number(item.requestedStars)||0)));
        if(!name||name.length>80) throw new Error('Each level needs a name of 1–80 characters.');
        if(!creator||creator.length>32) throw new Error('Each level needs an uploader display name of 1–32 characters.');
        const id=crypto.randomUUID(),path=session.user.id+'/'+id+'.ndl',format=new TextDecoder().decode(bytes.slice(0,4));
        const up=await client.storage.from('levels').upload(path,bytes,{contentType:'application/octet-stream',upsert:false});
        if(up.error) throw new Error((item.sourceName||name)+': '+up.error.message);
        uploaded.push(path);
        const ins=await client.from('levels').insert({owner_id:session.user.id,name,creator_name:creator,description,storage_path:path,file_format:format,file_size_bytes:bytes.length,requested_stars:stars}).select('id').single();
        if(ins.error) throw new Error((item.sourceName||name)+': '+ins.error.message);
        if(Number(item.officialStars)>0){const rating=await client.rpc('admin_set_level_rating',{p_level_id:ins.data.id,p_official_stars:Math.max(1,Math.min(255,Math.round(Number(item.officialStars)||0)))});if(rating.error)throw new Error((item.sourceName||name)+': official rating failed: '+rating.error.message);}
        if(item.listType==='calclist'||item.listType==='impossible'){
          const thumb=item.thumbnailFile;
          if(!thumb||!/^image\/(jpeg|png|webp|gif)$/.test(thumb.type)||thumb.size>5*1024*1024)throw new Error((item.sourceName||name)+': choose a valid thumbnail image (max 5 MB).');
          const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}[thumb.type];
          const thumbPath=item.listType+'/'+ins.data.id+'-'+crypto.randomUUID()+'.'+ext;
          const thumbUp=await client.storage.from('calclist-thumbnails').upload(thumbPath,thumb,{contentType:thumb.type,upsert:false});
          if(thumbUp.error)throw new Error((item.sourceName||name)+': thumbnail upload failed: '+thumbUp.error.message);
          const current=await client.from('calclist_entries').select('level_id,position').eq('list_type',item.listType).order('position',{ascending:false});
          if(current.error)throw current.error;
          const rows=current.data||[],position=Number(item.position)>0?Math.max(0,Math.min(rows.length,Number(item.position)-1)):rows.length;
          for(const row of rows.filter(x=>Number(x.position)>=position)){
            const shifted=await client.from('calclist_entries').update({position:Number(row.position)+1}).eq('list_type',item.listType).eq('level_id',row.level_id);
            if(shifted.error)throw shifted.error;
          }
          const entry=await client.from('calclist_entries').insert({list_type:item.listType,level_id:ins.data.id,position,thumbnail_path:thumbPath});
          if(entry.error){await client.storage.from('calclist-thumbnails').remove([thumbPath]);throw entry.error;}
        }
      }
    } catch(error) {
      if(uploaded.length) await client.storage.from('levels').remove(uploaded);
      throw error;
    }
    await refresh();
    await loadAllCalclists();
    await renderCalclistAdmin();
    return items.length;
  };

  window.numdashBatchGetCalclists = async () => {
    if (!session) throw new Error('Sign in before managing Calclists.');
    const gate = await client.rpc('is_levelhub_admin');
    if (gate.error || gate.data !== true) throw new Error('Moderator access is required.');
    const result = await client.from('calclist_entries')
      .select('list_type,level_id,position,thumbnail_path,gd_level_id,levels!inner(name,creator_name,official_stars,requested_stars,description)')
      .order('position',{ascending:true});
    if (result.error) throw result.error;
    return result.data || [];
  };
  async function getAdminSnapshotLevel(levelId) {
    if (!session) throw new Error('Sign in before previewing level thumbnails.');
    const gate = await client.rpc('is_levelhub_admin');
    if (gate.error || gate.data !== true) throw new Error('Moderator access is required.');
    if (!levelId) throw new Error('Choose a pending level.');
    const found = await client.from('levels').select('name,storage_path,thumbnail_path').eq('id',levelId).single();
    if (found.error) throw found.error;
    if (!found.data?.storage_path) throw new Error('The submitted level file is unavailable.');
    const signed = await client.storage.from('levels').createSignedUrl(found.data.storage_path,60);
    if (signed.error || !signed.data?.signedUrl) throw signed.error || new Error('Could not prepare the level download.');
    const response = await fetch(signed.data.signedUrl);
    if (!response.ok) throw new Error('The submitted level download failed ('+response.status+').');
    let bytes = new Uint8Array(await response.arrayBuffer());
    if (!window.numdashValidateLevelBytes) throw new Error('The NumDash level validator is unavailable.');
    const validation = window.numdashValidateLevelBytes(bytes);
    let normalizedSlabs = !!validation.normalizedSlabs;
    if (normalizedSlabs) {
      const repaired = await client.storage.from('levels').upload(found.data.storage_path,bytes,{contentType:'application/octet-stream',upsert:true});
      if (repaired.error) throw new Error('Could not save the corrected black-slab NDL file: '+repaired.error.message);
    }
    let hasPosition = bytes.length >= 24 && String.fromCharCode(...bytes.subarray(0,4)) === 'NDL5' && bytes[19] === 1;
    let cameraX = hasPosition ? (bytes[20] | (bytes[21] << 8)) : 0;
    let cameraY = hasPosition ? (bytes[22] | (bytes[23] << 8)) : 0;
    if (cameraX > 2100 || cameraY > 39) throw new Error('The saved thumbnail camera position is outside the allowed range.');
    if (!hasPosition) {
      const normalized = withSnapshotCamera(bytes,0,0);
      const migrated = await client.storage.from('levels').upload(found.data.storage_path,normalized,{contentType:'application/octet-stream',upsert:true});
      if (migrated.error) throw new Error('Could not add the default (0, 0) thumbnail position: '+migrated.error.message);
      bytes = normalized;
      cameraX = 0;
      cameraY = 0;
      hasPosition = true;
    }
    return { ...found.data, bytes, cameraX, cameraY, hasPosition, normalizedSlabs };
  }
  window.numdashAdminGetLevelSnapshotInfo = async levelId => {
    const level = await getAdminSnapshotLevel(levelId);
    return {x:level.cameraX,y:level.cameraY,hasPosition:level.hasPosition};
  };
  window.numdashAdminRenderLevelSnapshot = async (levelId, cameraX, cameraY) => {
    const level = await getAdminSnapshotLevel(levelId);
    const x = cameraX == null ? level.cameraX : Number(cameraX);
    const y = cameraY == null ? level.cameraY : Number(cameraY);
    // Always render the current NDL bytes through the compiled NumDash Port.
    // A previously repaired file can still have an obsolete custom PNG or JPG
    // cached beside it, so cached images must never mask the live renderer here.
    const bytes = withSnapshotCamera(level.bytes,x,y);
    if (typeof window.numdashRunPortSnapshot !== 'function') throw new Error('The NumDash Port snapshot renderer is unavailable.');
    return window.numdashRunPortSnapshot(bytes,level.name||'NumDash Level',x,y);
  };
  window.numdashAdminSaveLevelSnapshotPosition = async (levelId,cameraX,cameraY) => {
    const level = await getAdminSnapshotLevel(levelId);
    const x=Number(cameraX),y=Number(cameraY);
    const bytes = withSnapshotCamera(level.bytes,x,y);
    if (typeof window.numdashRunPortSnapshot !== 'function') throw new Error('The NumDash Port snapshot renderer is unavailable.');
    const image = await window.numdashRunPortSnapshot(bytes,level.name||'NumDash Level',x,y);
    const jpegImage = await compressSnapshotToJpeg(image);
    const thumbnailPath=level.storage_path+'.thumbnail.jpg';
    const imageUpload = await client.storage.from('levels').upload(thumbnailPath,jpegImage,{contentType:'image/jpeg',upsert:true});
    if (imageUpload.error) throw imageUpload.error;
    const upload = await client.storage.from('levels').upload(level.storage_path,bytes,{contentType:'application/octet-stream',upsert:true});
    if (upload.error) throw upload.error;
    const savedPath=await client.from('levels').update({thumbnail_path:thumbnailPath}).eq('storage_path',level.storage_path);
    if(savedPath.error)throw savedPath.error;
    // Choosing a generated Port snapshot replaces any older custom override.
    const removedCustom=await client.storage.from('levels').remove([level.storage_path+'.thumbnail.png']);
    if(removedCustom.error)console.warn('Could not remove the older custom thumbnail override:',removedCustom.error.message);
    return {x,y};
  };
  window.numdashAdminSetLevelCustomThumbnail = async (levelId,file) => {
    const level = await getAdminSnapshotLevel(levelId);
    if (!(file instanceof File) || !/^image\/(jpeg|png|webp|gif)$/.test(file.type) || file.size > 5*1024*1024)
      throw new Error('Choose a PNG, JPEG, WebP, or GIF image no larger than 5 MB.');
    const uploaded = await client.storage.from('levels').upload(level.storage_path+'.thumbnail.png',file,{contentType:file.type,upsert:true});
    if (uploaded.error) throw uploaded.error;
    return true;
  };

  async function getCalclistSnapshotLevel(listType,levelId) {
    if (!session) throw new Error('Sign in before managing Calclist thumbnails.');
    const gate = await client.rpc('is_levelhub_admin');
    if (gate.error || gate.data !== true) throw new Error('Moderator access is required.');
    if (!['calclist','impossible'].includes(listType) || !levelId) throw new Error('Choose a valid Calclist entry.');
    const found = await client.from('calclist_entries')
      .select('levels!inner(name,storage_path)').eq('list_type',listType).eq('level_id',levelId).single();
    if (found.error) throw found.error;
    const storagePath = found.data?.levels?.storage_path;
    if (!storagePath) throw new Error('The published level file is unavailable.');
    const signed = await client.storage.from('levels').createSignedUrl(storagePath,60);
    if (signed.error || !signed.data?.signedUrl) throw signed.error || new Error('Could not prepare the level download.');
    const response = await fetch(signed.data.signedUrl);
    if (!response.ok) throw new Error('The published level download failed ('+response.status+').');
    let bytes = new Uint8Array(await response.arrayBuffer());
    if (!window.numdashValidateLevelBytes) throw new Error('The NumDash level validator is unavailable.');
    window.numdashValidateLevelBytes(bytes);
    let hasPosition = bytes.length >= 24 && String.fromCharCode(...bytes.subarray(0,4)) === 'NDL5' && bytes[19] === 1;
    let cameraX = hasPosition ? (bytes[20] | (bytes[21] << 8)) : 0;
    let cameraY = hasPosition ? (bytes[22] | (bytes[23] << 8)) : 0;
    if (cameraX > 2100 || cameraY > 39) throw new Error('The saved snapshot camera position is outside the allowed range.');
    if (!hasPosition) {
      const normalized = withSnapshotCamera(bytes,0,0);
      const migrated = await client.storage.from('levels').upload(storagePath,normalized,{contentType:'application/octet-stream',upsert:true});
      if (migrated.error) throw new Error('Could not add the default (0, 0) thumbnail position: '+migrated.error.message);
      bytes = normalized;
      cameraX = 0;
      cameraY = 0;
      hasPosition = true;
    }
    return {name:found.data.levels.name||'NumDash Level',storagePath,bytes,cameraX,cameraY,hasPosition};
  }
  window.numdashBatchGetCalclistSnapshotInfo = async ({listType,levelId}) => {
    const level = await getCalclistSnapshotLevel(listType,levelId);
    return {x:level.cameraX,y:level.cameraY,hasPosition:level.hasPosition};
  };
  window.numdashBatchSaveCalclistSnapshotPosition = async ({listType,levelId,cameraX,cameraY}) => {
    const level = await getCalclistSnapshotLevel(listType,levelId);
    const bytes = withSnapshotCamera(level.bytes,Number(cameraX),Number(cameraY));
    const upload = await client.storage.from('levels').upload(level.storagePath,bytes,{contentType:'application/octet-stream',upsert:true});
    if (upload.error) throw upload.error;
    const current = await client.from('calclist_entries').select('thumbnail_path')
      .eq('list_type',listType).eq('level_id',levelId).single();
    if (current.error) throw current.error;
    if (current.data?.thumbnail_path?.startsWith('snapshots/')) {
      const cleared = await client.from('calclist_entries').update({thumbnail_path:null})
        .eq('list_type',listType).eq('level_id',levelId);
      if (cleared.error) throw cleared.error;
      await client.storage.from('calclist-thumbnails').remove([current.data.thumbnail_path]);
    }
    return {x:Number(cameraX),y:Number(cameraY)};
  };
  window.numdashBatchRenderCalclistSnapshot = async ({listType,levelId,cameraX,cameraY}) => {
    const level = await getCalclistSnapshotLevel(listType,levelId);
    const x = cameraX == null ? level.cameraX : Number(cameraX);
    const y = cameraY == null ? level.cameraY : Number(cameraY);
    const bytes = withSnapshotCamera(level.bytes,x,y);
    if (typeof window.numdashRunPortSnapshot !== 'function')
      throw new Error('Open or reload the Level Hub so the NumDash Port snapshot renderer can load.');
    return window.numdashRunPortSnapshot(bytes,level.name,x,y);
  };

  window.numdashBatchGetCalclistThumbnailUrl = path => {
    if (!path) return '';
    return client.storage.from('calclist-thumbnails').getPublicUrl(path).data.publicUrl || '';
  };
  window.numdashBatchSaveSnapshotThumbnail = async ({listType,levelId,file,cameraX,cameraY}) => {
    if (!session) throw new Error('Sign in before saving Calclist thumbnails.');
    const gate = await client.rpc('is_levelhub_admin');
    if (gate.error || gate.data !== true) throw new Error('Moderator access is required.');
    if (!['calclist','impossible'].includes(listType) || !levelId || !(file instanceof File) || file.type !== 'image/png' || file.size > 5*1024*1024)
      throw new Error('A valid PNG snapshot is required.');
    const level = await getCalclistSnapshotLevel(listType,levelId);
    const bytes = withSnapshotCamera(level.bytes,Number(cameraX),Number(cameraY));
    const current = await client.from('calclist_entries').select('thumbnail_path')
      .eq('list_type',listType).eq('level_id',levelId).single();
    if (current.error) throw current.error;
    const path = 'snapshots/'+listType+'/'+levelId+'-'+crypto.randomUUID()+'.png';
    const uploaded = await client.storage.from('calclist-thumbnails').upload(path,file,{contentType:'image/png',upsert:false});
    if (uploaded.error) throw uploaded.error;
    const savedLevel = await client.storage.from('levels').upload(level.storagePath,bytes,{contentType:'application/octet-stream',upsert:true});
    if (savedLevel.error) { await client.storage.from('calclist-thumbnails').remove([path]); throw savedLevel.error; }
    const saved = await client.from('calclist_entries').update({thumbnail_path:path})
      .eq('list_type',listType).eq('level_id',levelId);
    if (saved.error) { await client.storage.from('calclist-thumbnails').remove([path]); throw saved.error; }
    if (current.data?.thumbnail_path) await client.storage.from('calclist-thumbnails').remove([current.data.thumbnail_path]);
    await loadAllCalclists();
    await renderCalclistAdmin();
    return {path,x:Number(cameraX),y:Number(cameraY)};
  };

  window.numdashBatchUpdateCalclistThumbnail = async ({listType,levelId,file}) => {
    if (!session) throw new Error('Sign in before changing Calclist thumbnails.');
    const gate = await client.rpc('is_levelhub_admin');
    if (gate.error || gate.data !== true) throw new Error('Moderator access is required.');
    if (!['calclist','impossible'].includes(listType) || !levelId || !(file instanceof File)) throw new Error('Choose a list entry and an image.');
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type) || file.size > 5*1024*1024) throw new Error('Use a JPG, PNG, WEBP, or GIF image no larger than 5 MB.');
    const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}[file.type];
    const current=await client.from('calclist_entries').select('thumbnail_path')
      .eq('list_type',listType).eq('level_id',levelId).single();
    if(current.error) throw current.error;
    const nextPath=listType+'/'+levelId+'-'+crypto.randomUUID()+'.'+ext;
    const uploaded=await client.storage.from('calclist-thumbnails').upload(nextPath,file,{contentType:file.type,upsert:false});
    if(uploaded.error) throw uploaded.error;
    const saved=await client.from('calclist_entries').update({thumbnail_path:nextPath})
      .eq('list_type',listType).eq('level_id',levelId);
    if(saved.error){await client.storage.from('calclist-thumbnails').remove([nextPath]);throw saved.error;}
    if(current.data?.thumbnail_path) await client.storage.from('calclist-thumbnails').remove([current.data.thumbnail_path]);
    await loadAllCalclists();
    await renderCalclistAdmin();
    return true;
  };

  window.numdashBatchManageCalclist = async ({listType,orderedIds=[],removeIds=[]}) => {
    if (!session) throw new Error('Sign in before managing Calclists.');
    const gate = await client.rpc('is_levelhub_admin');
    if (gate.error || gate.data !== true) throw new Error('Moderator access is required.');
    if (!['calclist','impossible'].includes(listType)) throw new Error('Choose a valid Calclist.');
    const unique = [...new Set(orderedIds)];
    if (unique.length !== orderedIds.length || unique.length > 500) throw new Error('Invalid Calclist order.');
    const remove = [...new Set(removeIds)];
    if (remove.some(id=>!unique.includes(id))) throw new Error('Removed entries must belong to the selected list.');
    if (remove.length) {
      const found = await client.from('calclist_entries').select('level_id,thumbnail_path')
        .eq('list_type',listType).in('level_id',remove);
      if (found.error) throw found.error;
      const deleted = await client.from('calclist_entries').delete().eq('list_type',listType).in('level_id',remove);
      if (deleted.error) throw deleted.error;
      const paths=(found.data||[]).map(x=>x.thumbnail_path).filter(Boolean);
      if(paths.length) await client.storage.from('calclist-thumbnails').remove(paths);
    }
    const keep = unique.filter(id=>!remove.includes(id));
    for(let i=0;i<keep.length;i++){
      const moved=await client.from('calclist_entries').update({position:10000+i})
        .eq('list_type',listType).eq('level_id',keep[i]);
      if(moved.error) throw moved.error;
    }
    for(let i=0;i<keep.length;i++){
      const saved=await client.from('calclist_entries').update({position:i})
        .eq('list_type',listType).eq('level_id',keep[i]);
      if(saved.error) throw saved.error;
    }
    await loadAllCalclists();
    await renderCalclistAdmin();
    return keep.length;
  };

  async function submit() {
    const r = window.numdashSelectedRecord;
    if (!r || !session) { alert('Select a local level first.'); return; }
    if (publishingUpdateLevelId) { await submitLevelUpdate(r); return; }
    const name = $('publishName').value.trim();
    const creator = $('publishCreator').value.trim();
    if (!name) { alert('Enter a level name before submitting.'); $('publishName').focus(); return; }
    if (!creator) { alert('Enter the displayed creator name before submitting.'); $('publishCreator').focus(); return; }
    if (name.length > 80 || creator.length > 32) { alert('The level name can be at most 80 characters and the creator name at most 32 characters.'); return; }
    const reservedNames = ['realfeaturedguy', 'theredcherri'];
    if (reservedNames.includes(creator.toLowerCase())) {
      const adminCheck = await client.rpc('is_levelhub_admin');
      if (adminCheck.error) {
        const message = 'Could not verify administrator permissions. Please refresh the page and try again.';
        status('Upload blocked: ' + message);
        $('publishStatus').textContent = message;
        alert(message);
        return;
      }
      if (adminCheck.data !== true) {
        const message = 'The creator name "' + creator + '" is reserved for Level Hub administrators. Please use your own creator name.';
        status('Upload blocked: ' + message);
        $('publishStatus').textContent = message;
        alert(message);
        return;
      }
    }
    if (!confirm('Submit "' + name + '" by "' + creator + '" for community moderation?')) return;
    const id = crypto.randomUUID();
    const path = session.user.id + '/' + id + '.ndl';
    const submissionBytes = withSnapshotCamera(r.bytes, snapshotCamera.x, snapshotCamera.y);
    const format = new TextDecoder().decode(submissionBytes.slice(0, 4));
    const thumbnailPath = path + '.thumbnail.jpg';
    $('confirmPublish').disabled = true;
    $('publishStatus').textContent = 'Preparing the saved Port thumbnail…';
    try {
      if (!snapshotPreviewBlob) snapshotPreviewBlob = await window.numdashRunPortSnapshot(
        submissionBytes,name,snapshotCamera.x,snapshotCamera.y);
      $('publishStatus').textContent = 'Uploading level and its saved thumbnail…';
      const upload = await client.storage.from('levels').upload(path, submissionBytes, {contentType:'application/octet-stream', upsert:false});
      if (upload.error) throw upload.error;
      const jpegPreview = await compressSnapshotToJpeg(snapshotPreviewBlob);
      const thumbnailUpload = await client.storage.from('levels').upload(thumbnailPath,jpegPreview,{contentType:'image/jpeg',upsert:false});
      if (thumbnailUpload.error) { await client.storage.from('levels').remove([path]); throw thumbnailUpload.error; }
      const insert = await client.from('levels').insert({
        owner_id: session.user.id, name, creator_name: creator,
        description: $('publishDescription').value.trim(), storage_path: path, file_format: format,
        file_size_bytes: submissionBytes.length, thumbnail_path: thumbnailPath, source_wip_id: publishingWipId, requested_stars: $('publishRequestedStars').value===''?null:Number($('publishRequestedStars').value)
      });
      if (insert.error) {
        await client.storage.from('levels').remove([path,thumbnailPath]);
        throw insert.error;
      }
      status('Submission received. It will appear in the community after approval.');
      $('publishStatus').textContent = 'Submission received. Your account is saved as the private uploader; the displayed creator name is "' + creator + '".';
      $('publishForm').classList.add('hidden');
      if(publishingWipId){publishingWipId=null;await refreshMyLevelWips();}
      await refreshModeration();
    } catch (e) {
      await client.storage.from('levels').remove([path,thumbnailPath]).catch(()=>{});
      let message = e && e.message ? e.message : String(e);
      if (e && e.code === '23505') {
        message = 'An identical level file has already been submitted. The duplicate upload was discarded.';
      } else if (e && e.code === '23514' && /reserved/i.test(message)) {
        message = 'That creator name is reserved for Level Hub administrators. The upload was blocked.';
      }
      status('Upload blocked: ' + message);
      $('publishStatus').textContent = message;
      alert('Submission failed: ' + message);
    } finally {
      $('confirmPublish').disabled = false;
    }
  }
  let moderationPendingLevels = [];
  let moderationPendingRecords = [];
  let moderationPendingUpdates = [];
  let moderationAllLevels = [];
  function moderationQuery(id) { return ($(id).value || '').trim().toLocaleLowerCase(); }
  const ADMIN_LEVELS_PER_PAGE=6;
  const adminLevelPages=Object.create(null);
  function renderAdminLevelPage(hostId,rows,renderRow,emptyHtml,pageKey){
    const host=$(hostId),nav=$(hostId+'Pagination');
    if(!host)return;
    const page=adminLevelPages[pageKey]||1;
    const pageCount=Math.max(1,Math.ceil(rows.length/ADMIN_LEVELS_PER_PAGE));
    const safePage=Math.min(page,pageCount);
    adminLevelPages[pageKey]=safePage;
    host.innerHTML=rows.length?rows.slice((safePage-1)*ADMIN_LEVELS_PER_PAGE,safePage*ADMIN_LEVELS_PER_PAGE).map(renderRow).join(''):emptyHtml;
    if(!nav)return;
    if(pageCount<=1){nav.innerHTML='';nav.classList.add('hidden');return;}
    nav.classList.remove('hidden');
    nav.innerHTML='<button type="button" class="community-page-arrow" data-admin-page="'+Math.max(1,safePage-1)+'" '+(safePage===1?'disabled':'')+' aria-label="Previous page">‹</button><span class="community-page-number">'+safePage+' / '+pageCount+'</span><button type="button" class="community-page-arrow" data-admin-page="'+Math.min(pageCount,safePage+1)+'" '+(safePage===pageCount?'disabled':'')+' aria-label="Next page">›</button>';
    nav.querySelectorAll('[data-admin-page]').forEach(b=>b.onclick=()=>{adminLevelPages[pageKey]=Number(b.dataset.adminPage);renderPage();});
    function renderPage(){
      const callback=adminLevelPageRenderers[pageKey];
      if(callback)callback();
    }
  }
  const adminLevelPageRenderers=Object.create(null);
  function setAdminLevelPageRenderer(key,callback){adminLevelPageRenderers[key]=callback;}
  function renderPendingLevels() {
    const q=moderationQuery('pendingLevelsSearch');
    const rows=moderationPendingLevels.filter(r=>!q||[r.name,r.creator_name,r.id].some(v=>String(v||'').toLocaleLowerCase().includes(q)));
    setAdminLevelPageRenderer('pendingLevels',renderPendingLevels);
    renderAdminLevelPage('pendingLevels',rows,r=>'<article class="clouditem"><h3>'+esc(r.name)+'</h3><p>BY '+esc(r.creator_name || 'UNKNOWN')+' · REQUESTED '+(r.requested_stars || 'N/A')+' · OFFICIAL: '+(r.official_stars ? '<span class="gold">★ '+r.official_stars+'</span>' : 'NOT RATED')+'</p><div class="actions"><button class="purple" data-pending-download="'+r.id+'">DOWNLOAD FOR TESTING</button><button class="gray" data-pending-thumbnail="'+r.id+'">SEE THUMBNAIL / POSITION</button><button class="green" data-publish="'+r.id+'">PUBLISH</button><button class="red" data-reject="'+r.id+'">REJECT</button><button class="goldbtn" data-rate="'+r.id+'">SET RATING</button><button class="red" data-cloud-delete="'+r.id+'">DELETE</button></div><div class="hidden" data-pending-snapshot-tools><p class="status" data-pending-position-status>Loading saved camera position…</p><div class="actions"><button class="blue" type="button" data-pending-render>PREVIEW CURRENT THUMBNAIL</button><button class="goldbtn" type="button" data-pending-save>USE GENERATED THUMBNAIL</button><label class="gray" style="display:inline-flex;align-items:center;gap:6px;padding:9px 12px;border-radius:6px;cursor:pointer">UPLOAD CUSTOM THUMBNAIL<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-pending-custom-file style="display:none"></label></div><label>X GRID: <output data-pending-x-value>0</output></label><input class="field" type="range" min="0" max="2100" value="0" data-pending-x><label>Y GRID: <output data-pending-y-value>0</output></label><input class="field" type="range" min="0" max="39" value="0" data-pending-y><div class="actions"><button class="blue" type="button" data-pending-render>PREVIEW POSITION</button><button class="goldbtn" type="button" data-pending-save> SAVE GENERATED POSITION </button></div><p class="calclist-meta">The preview above shows the currently saved thumbnail. Upload a custom image or save a generated Port snapshot to replace it.</p><div data-pending-preview></div></div></article>','<div class="empty">'+(moderationPendingLevels.length?'NO MATCHING PENDING LEVELS.':'MODERATION QUEUE IS EMPTY.')+'</div>','pendingLevels');
    $('pendingLevels').querySelectorAll('[data-pending-thumbnail]').forEach(b=>b.onclick=async()=>{
      const card=b.closest('.clouditem'),id=b.dataset.pendingThumbnail;
      const tools=card?.querySelector('[data-pending-snapshot-tools]');
      if(!tools)return;
      tools.classList.remove('hidden');b.disabled=true;
      try{
        const info=await window.numdashAdminGetLevelSnapshotInfo(id);
        const x=tools.querySelector('[data-pending-x]'),y=tools.querySelector('[data-pending-y]');
        x.value=String(info.x);y.value=String(info.y);
        tools.querySelector('[data-pending-x-value]').textContent=String(info.x);
        tools.querySelector('[data-pending-y-value]').textContent=String(info.y);
        tools.querySelector('[data-pending-position-status]').textContent='Saved camera position: ('+info.x+', '+info.y+').';
        const render=async()=>{
          const preview=tools.querySelector('[data-pending-preview]');
          preview.setAttribute('aria-live','polite');
          preview.innerHTML='<p class="status" role="status" style="padding:12px;margin-top:10px">⏳ Rendering thumbnail with NumDash Port…</p>';
          try {
            const blob=await window.numdashAdminRenderLevelSnapshot(id,Number(x.value),Number(y.value));
            if(preview.dataset.objectUrl)URL.revokeObjectURL(preview.dataset.objectUrl);
            const url=URL.createObjectURL(blob);preview.dataset.objectUrl=url;
            preview.innerHTML='<div style="width:min(100%,640px);aspect-ratio:16/9;overflow:hidden;border:1px solid #75c7e8;border-radius:6px;background:#061629;margin-top:10px"><img alt="NumDash thumbnail preview, cropped to 16:9" style="display:block;width:100%;height:100%;object-fit:cover;object-position:center" src="'+url+'"></div><p class="status" role="status">16:9 CROPPED THUMBNAIL PREVIEW · CENTER CROP</p>';
          } catch(error) {
            preview.innerHTML='<p class="status" role="alert">Thumbnail rendering failed: '+String(error.message||error).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]))+'</p>';
            throw error;
          }
        };
        x.oninput=()=>tools.querySelector('[data-pending-x-value]').textContent=x.value;
        y.oninput=()=>tools.querySelector('[data-pending-y-value]').textContent=y.value;
        tools.querySelectorAll('[data-pending-render]').forEach(button=>button.onclick=async event=>{const target=event.currentTarget,original=target.textContent;target.disabled=true;target.textContent='RENDERING…';try{await render();}catch(error){alert('Could not render thumbnail: '+(error.message||String(error)));}finally{target.disabled=false;target.textContent=original;}});
        const customFile=tools.querySelector('[data-pending-custom-file]');
        customFile.onchange=async()=>{const file=customFile.files?.[0];if(!file)return;customFile.disabled=true;const label=customFile.closest('label');if(label)label.style.opacity='.55';try{await window.numdashAdminSetLevelCustomThumbnail(id,file);await render();tools.querySelector('[data-pending-position-status]').textContent='Custom thumbnail saved. You can replace it with a generated snapshot at any time.';}catch(error){alert('Could not change thumbnail: '+(error.message||String(error)));}finally{customFile.disabled=false;if(label)label.style.opacity='';customFile.value='';}};
        tools.querySelectorAll('[data-pending-save]').forEach(button=>button.onclick=async event=>{const target=event.currentTarget,original=target.textContent;target.disabled=true;target.textContent='RENDERING & SAVING…';tools.querySelector('[data-pending-preview]').innerHTML='<p class="status" role="status" style="padding:12px;margin-top:10px">⏳ Rendering and saving thumbnail…</p>';try{await window.numdashAdminSaveLevelSnapshotPosition(id,Number(x.value),Number(y.value));tools.querySelector('[data-pending-position-status]').textContent='Saved camera position ('+x.value+', '+y.value+') to the level file.';await render();}catch(error){alert('Could not save camera position: '+(error.message||String(error)));}finally{target.disabled=false;target.textContent=original;}});
        await render();
      }catch(error){alert('Could not load thumbnail position: '+(error.message||String(error)));}
      finally{b.disabled=false;}
    });
    $('pendingLevels').querySelectorAll('[data-pending-download]').forEach(b=>b.onclick=()=>downloadPendingForTesting(b.dataset.pendingDownload,'upload',b));
    $('pendingLevels').querySelectorAll('[data-rate]').forEach(b=>b.onclick=()=>rate(b.dataset.rate));
    $('pendingLevels').querySelectorAll('[data-publish]').forEach(b=>b.onclick=()=>review(b.dataset.publish,'published'));
    $('pendingLevels').querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>review(b.dataset.reject,'rejected'));
    $('pendingLevels').querySelectorAll('[data-cloud-delete]').forEach(b=>b.onclick=()=>deleteServerLevel(b.dataset.cloudDelete));
  }
  function renderPendingUpdates() {
    const q = moderationQuery('pendingUpdatesSearch');
    const rows = moderationPendingUpdates.filter(x => !q || [x.level_name,x.creator_name,x.owner_id,x.id].some(v=>String(v||'').toLocaleLowerCase().includes(q)));
    setAdminLevelPageRenderer('pendingUpdates',renderPendingUpdates);
    renderAdminLevelPage('pendingUpdates',rows,x=>'<article class="clouditem"><h3>'+esc(x.level_name || 'Published level')+'</h3><p>BY '+esc(x.creator_name || 'UNKNOWN')+' · UPDATE SUBMITTED '+esc(new Date(x.created_at).toLocaleString())+' · '+Number(x.file_size_bytes)+' BYTES</p><div class="actions"><button class="purple" data-pending-update-download="'+x.id+'">DOWNLOAD FOR TESTING</button><button class="green" data-update-approve="'+x.id+'">APPROVE UPDATE</button><button class="red" data-update-reject="'+x.id+'">REJECT UPDATE</button></div></article>','<div class="empty">NO PENDING LEVEL UPDATES.</div>','pendingUpdates');
    $('pendingUpdates').querySelectorAll('[data-pending-update-download]').forEach(b=>b.onclick=()=>downloadPendingForTesting(b.dataset.pendingUpdateDownload,'update',b));
    $('pendingUpdates').querySelectorAll('[data-update-approve]').forEach(b=>b.onclick=()=>reviewLevelUpdate(b.dataset.updateApprove,'approved'));
    $('pendingUpdates').querySelectorAll('[data-update-reject]').forEach(b=>b.onclick=()=>reviewLevelUpdate(b.dataset.updateReject,'rejected'));
  }
  function renderPendingRecords() {
    const q=moderationQuery('pendingRecordsSearch');
    const rows=moderationPendingRecords.filter(x=>{
      const level=currentRows.find(r=>r.id===x.level_id);
      return !q||[level?.name,level?.creator_name,x.username,x.percent,x.source,x.id].some(v=>String(v??'').toLocaleLowerCase().includes(q));
    });
    setAdminLevelPageRenderer('pendingRecords',renderPendingRecords);
    renderAdminLevelPage('pendingRecords',rows,x=>{
      const level=currentRows.find(r=>r.id===x.level_id);
      const source=String(x.source||'').toLowerCase()==='port'?'PORT':String(x.source||'').toLowerCase()==='calculator'?'CALC':'UNKNOWN';
      return '<article class="clouditem"><h3>'+esc(level?level.name:'Published level')+'</h3><p>'+esc(x.username)+' · '+Number(x.percent)+'% · '+esc(new Date(x.created_at).toLocaleString())+'</p><p class="record-meta">SOURCE: <strong>'+source+'</strong></p><div class="actions"><button class="green" data-record-approve="'+x.id+'">APPROVE</button><button class="red" data-record-reject="'+x.id+'">REJECT</button></div></article>';
    },'<div class="empty">'+(moderationPendingRecords.length?'NO MATCHING PENDING RECORDS.':'NO PENDING WORLD RECORDS OR COMPLETIONS.')+'</div>','pendingRecords');
    $('pendingRecords').querySelectorAll('[data-record-approve]').forEach(b=>b.onclick=()=>reviewLevelRecord(b.dataset.recordApprove,'approved'));
    $('pendingRecords').querySelectorAll('[data-record-reject]').forEach(b=>b.onclick=()=>reviewLevelRecord(b.dataset.recordReject,'rejected'));
  }
  function renderAllServerLevels() {
    const q=moderationQuery('adminDeleteLevelsSearch');
    const rows=moderationAllLevels.filter(r=>!q||[r.name,r.creator_name,r.status,r.id].some(v=>String(v||'').toLocaleLowerCase().includes(q)));
    setAdminLevelPageRenderer('adminDeleteLevels',renderAllServerLevels);
    renderAdminLevelPage('adminDeleteLevels',rows,r=>'<article class="clouditem"><h3>'+esc(r.name)+'</h3><p>BY '+esc(r.creator_name || 'UNKNOWN')+' · '+esc(String(r.status || '').toUpperCase())+'</p><button class="red" data-cloud-delete="'+r.id+'">DELETE LEVEL</button></article>','<div class="empty">'+(moderationAllLevels.length?'NO MATCHING SERVER LEVELS.':'NO SERVER LEVELS.')+'</div>','adminDeleteLevels');
    $('adminDeleteLevels').querySelectorAll('[data-cloud-delete]').forEach(b=>b.onclick=()=>deleteServerLevel(b.dataset.cloudDelete));
  }
  const ADMIN_WIPS_PER_PAGE=6;
  let adminWipRows=[],adminWipPage=1;
  function renderAdminWips(){
    const host=$('adminWipRows'),nav=$('adminWipRowsPagination');if(!host)return;
    const q=String($('adminWipSearch')?.value||'').trim().toLocaleLowerCase();
    const rows=adminWipRows.filter(row=>!q||[row.name,row.creator_name,row.owner_id,row.id].some(v=>String(v||'').toLocaleLowerCase().includes(q)));
    const pages=Math.max(1,Math.ceil(rows.length/ADMIN_WIPS_PER_PAGE));adminWipPage=Math.min(adminWipPage,pages);
    const start=(adminWipPage-1)*ADMIN_WIPS_PER_PAGE;
    host.innerHTML=rows.length?rows.slice(start,start+ADMIN_WIPS_PER_PAGE).map(row=>'<article class="clouditem"><h3>'+esc(row.name||'Untitled WIP')+'</h3><p>PRIVATE · '+esc(row.creator_name||'')+' · OWNER '+esc(row.owner_id)+' · '+Number(row.file_size_bytes||0).toLocaleString()+' BYTES</p><button class="red" type="button" data-admin-delete-wip="'+row.id+'">DELETE PRIVATE WIP</button></article>').join(''):'<div class="empty">'+(adminWipRows.length?'NO MATCHING PRIVATE WIPS.':'NO PRIVATE WIPS ARE STORED.')+'</div>';
    if(nav){nav.classList.toggle('hidden',pages<=1);nav.innerHTML=pages>1?'<button type="button" class="community-page-arrow" data-admin-wip-page="'+Math.max(1,adminWipPage-1)+'" '+(adminWipPage===1?'disabled':'')+'>‹</button><span class="community-page-number">'+adminWipPage+' / '+pages+'</span><button type="button" class="community-page-arrow" data-admin-wip-page="'+Math.min(pages,adminWipPage+1)+'" '+(adminWipPage===pages?'disabled':'')+'>›</button>':'';nav.querySelectorAll('[data-admin-wip-page]').forEach(b=>b.onclick=()=>{adminWipPage=Number(b.dataset.adminWipPage);renderAdminWips();});}
    host.querySelectorAll('[data-admin-delete-wip]').forEach(b=>b.onclick=()=>adminDeleteWip(b.dataset.adminDeleteWip));
    if($('adminNormalizeSlabs'))$('adminNormalizeSlabs').onclick=adminNormalizeUploadedLevels;
  }
  async function refreshAdminWips(){
    const host=$('adminWipRows');if(!host)return;
    const adminCheck=await client.rpc('is_levelhub_admin');
    if(adminCheck.error||adminCheck.data!==true){$('adminWipManagement')?.classList.add('hidden');return;}
    $('adminWipManagement')?.classList.remove('hidden');
    const result=await client.from('levels').select('id,name,creator_name,owner_id,file_size_bytes,created_at').eq('status','wip').order('created_at',{ascending:false}).limit(2000);
    if(result.error){host.innerHTML='<div class="empty">Could not load private WIPs: '+esc(result.error.message)+'</div>';return;}
    adminWipRows=result.data||[];adminWipPage=1;renderAdminWips();
  }
  async function adminNormalizeUploadedLevels(){
    const gate=await client.rpc('is_levelhub_admin');
    if(gate.error||gate.data!==true){alert('Administrator access is required.');return;}
    if(typeof window.numdashValidateLevelBytes!=='function'||typeof window.numdashRunPortSnapshot!=='function'){
      alert('The level validator or NumDash Port thumbnail renderer is unavailable. Refresh the Level Hub and try again.');return;
    }
    if(!confirm('Normalize legacy colourable slabs in every uploaded level, pending update, and private WIP, and regenerate every stored level thumbnail? Existing level metadata and ownership will be preserved.'))return;
    const button=$('adminNormalizeSlabs'),statusEl=$('adminNormalizeSlabsStatus');
    if(button)button.disabled=true;
    let checked=0,changed=0,updatesChecked=0,updatesChanged=0,thumbs=0,failed=0;
    const report=()=>{if(statusEl)statusEl.textContent='Checked '+checked+' levels · normalized '+changed+' · checked '+updatesChecked+' pending updates · normalized '+updatesChanged+' updates · thumbnails '+thumbs+' · failed '+failed;};
    try{
      for(let offset=0;;offset+=500){
        const page=await client.from('levels').select('id,name,status,storage_path,thumbnail_path,created_at')
          .order('created_at',{ascending:true}).range(offset,offset+499);
        if(page.error)throw page.error;
        const rows=page.data||[];
        if(!rows.length)break;
        for(const row of rows){
          checked++;
          try{
            if(!row.storage_path)throw new Error('No stored level file path.');
            const downloaded=await client.storage.from('levels').download(row.storage_path);
            if(downloaded.error)throw downloaded.error;
            const bytes=new Uint8Array(await downloaded.data.arrayBuffer());
            const meta=window.numdashValidateLevelBytes(bytes);
            if(meta.normalizedSlabs){
              const savedFile=await client.storage.from('levels').upload(row.storage_path,bytes,{contentType:'application/octet-stream',upsert:true});
              if(savedFile.error)throw savedFile.error;
              changed++;
            }
            // A separately uploaded custom image is authoritative: leave it untouched and
            // do not replace its associated thumbnail path with an auto-generated render.
            const customThumb=await client.storage.from('levels').download(row.storage_path+'.thumbnail.png');
            if(!customThumb.error){
              continue;
            }
            const x=meta.thumbnailCameraSet?Number(meta.thumbnailX):0;
            const y=meta.thumbnailCameraSet?Number(meta.thumbnailY):0;
            const snapshot=await window.numdashRunPortSnapshot(withSnapshotCamera(bytes,x,y),row.name||'Level thumbnail',x,y);
            const jpeg=await compressSnapshotToJpeg(snapshot);
            const nextThumb=row.storage_path+'.thumbnail.blackslab-v1.jpg';
            const thumbUpload=await client.storage.from('levels').upload(nextThumb,jpeg,{contentType:'image/jpeg',upsert:true});
            if(thumbUpload.error)throw thumbUpload.error;
            const savedRow=await client.from('levels').update({thumbnail_path:nextThumb}).eq('id',row.id);
            if(savedRow.error)throw savedRow.error;
            if(row.thumbnail_path&&row.thumbnail_path!==nextThumb)
              await client.storage.from('levels').remove([row.thumbnail_path]);
            thumbs++;
          }catch(error){
            failed++;
            if(statusEl)statusEl.textContent='Checked '+checked+' levels · normalized '+changed+' · checked '+updatesChecked+' pending updates · normalized '+updatesChanged+' updates · thumbnails '+thumbs+' · failed '+failed+' (latest: '+(row.name||row.id)+': '+(error.message||String(error))+')';
          }
          report();
        }
        if(rows.length<500)break;
      }
      for(let offset=0;;offset+=500){
        const page=await client.from('level_updates').select('id,level_id,storage_path,created_at')
          .eq('status','pending').order('created_at',{ascending:true}).range(offset,offset+499);
        if(page.error)throw page.error;
        const rows=page.data||[];
        if(!rows.length)break;
        for(const row of rows){
          updatesChecked++;
          try{
            if(!row.storage_path)throw new Error('No stored update file path.');
            const downloaded=await client.storage.from('levels').download(row.storage_path);
            if(downloaded.error)throw downloaded.error;
            const bytes=new Uint8Array(await downloaded.data.arrayBuffer());
            const meta=window.numdashValidateLevelBytes(bytes);
            if(meta.normalizedSlabs){
              const savedFile=await client.storage.from('levels').upload(row.storage_path,bytes,{contentType:'application/octet-stream',upsert:true});
              if(savedFile.error)throw savedFile.error;
              updatesChanged++;
            }
          }catch(error){
            failed++;
            if(statusEl)statusEl.textContent='Checked '+checked+' levels · normalized '+changed+' · checked '+updatesChecked+' pending updates · normalized '+updatesChanged+' updates · thumbnails '+thumbs+' · failed '+failed+' (latest update '+row.id+': '+(error.message||String(error))+')';
          }
          report();
        }
        if(rows.length<500)break;
      }
      if(statusEl)statusEl.textContent='Finished: checked '+checked+' levels and '+updatesChecked+' pending updates; normalized '+changed+' level files and '+updatesChanged+' update files; regenerated '+thumbs+' level thumbnails; errors: '+failed+'.';
      alert('Legacy slab maintenance finished. Checked '+checked+' levels and '+updatesChecked+' pending updates; normalized '+changed+' level files and '+updatesChanged+' update files; regenerated '+thumbs+' level thumbnails; errors: '+failed+'.');
    }catch(error){
      if(statusEl)statusEl.textContent='Maintenance stopped after '+checked+' levels and '+updatesChecked+' updates: '+(error.message||String(error));
      alert('Legacy slab maintenance stopped: '+(error.message||String(error)));
    }finally{if(button)button.disabled=false;}
  }
  async function adminDeleteWip(id){
    const check=await client.rpc('is_levelhub_admin');if(check.error||check.data!==true){alert('Administrator access is required.');return;}
    const found=await client.from('levels').select('id,name,storage_path,thumbnail_path').eq('id',id).eq('status','wip').maybeSingle();
    if(found.error||!found.data){alert('That private WIP is no longer available.');await refreshAdminWips();return;}
    if(!confirm('Permanently delete private WIP "'+found.data.name+'" to free server storage?'))return;
    const files=[found.data.storage_path,found.data.thumbnail_path].filter(Boolean);
    if(files.length){const removed=await client.storage.from('levels').remove(files);if(removed.error){alert('Could not remove the WIP files: '+removed.error.message);return;}}
    const deleted=await client.from('levels').delete().eq('id',id).eq('status','wip');
    if(deleted.error){alert('The WIP files were removed, but its database record could not be deleted: '+deleted.error.message);return;}
    await refreshAdminWips();
  }
  async function refreshModeration() {
    const adminCheck = await client.rpc('is_levelhub_admin');
    if (adminCheck.error || adminCheck.data !== true) { window.numdashBatchAdmin=false; $('openBatchUpload')?.classList.add('hidden'); $('batchUploadScreen')?.classList.add('hidden'); $('moderationPanel').classList.add('hidden'); $('ratingDesk').classList.add('hidden'); $('calclistAdmin').classList.add('hidden'); return; }
    window.numdashBatchAdmin=true; $('openBatchUpload')?.classList.remove('hidden');
    await refreshCalclistAdmin();
    $('ratingDesk').classList.remove('hidden');
    const result = await client.from('levels')
      .select('id,name,creator_name,description,requested_stars,official_stars,storage_path,file_format,file_size_bytes')
      .eq('status', 'pending').order('created_at', {ascending:true}).limit(100);
    if (result.error) return; // Non-admins cannot see the moderation queue.
    moderationPendingLevels = result.data || [];
    $('moderationPanel').classList.toggle('hidden', moderationPendingLevels.length === 0);
    renderPendingLevels();
    const updateResult = await client.from('level_updates').select('id,level_id,owner_id,storage_path,file_format,file_size_bytes,created_at').eq('status','pending').order('created_at',{ascending:true}).limit(200);
    if (updateResult.error) {
      moderationPendingUpdates = [];
      $('pendingUpdates').innerHTML = '<div class="empty">Could not load pending level updates: '+esc(updateResult.error.message)+'</div>';
    } else {
      const ids = [...new Set((updateResult.data||[]).map(x=>x.level_id))];
      const parents = ids.length ? await client.from('levels').select('id,name,creator_name,description,requested_stars,official_stars').in('id',ids) : {data:[],error:null};
      const parentMap = new Map((parents.data||[]).map(x=>[x.id,x]));
      moderationPendingUpdates = (updateResult.data||[]).map(x=>({...x,level_name:parentMap.get(x.level_id)?.name,creator_name:parentMap.get(x.level_id)?.creator_name,parent:parentMap.get(x.level_id)||null}));
      renderPendingUpdates();
    }
    const pendingRecords=await client.from('level_records').select('id,level_id,username,percent,source,created_at')
      .eq('status','pending').order('created_at',{ascending:true}).limit(200);
    if(pendingRecords.error) {
      moderationPendingRecords=[];
      $('pendingRecords').innerHTML='<div class="empty">Could not load pending records: '+esc(pendingRecords.error.message)+'</div>';
    } else {
      moderationPendingRecords=pendingRecords.data||[];
      renderPendingRecords();
    }
    const allLevels = await client.from('levels')
      .select('id,name,creator_name,status')
      .neq('status','wip').order('created_at', {ascending:false}).limit(200);
    if(allLevels.error) {
      moderationAllLevels=[];
      $('adminDeleteLevels').innerHTML='<div class="empty">Could not load server levels: '+esc(allLevels.error.message)+'</div>';
    } else {
      moderationAllLevels=allLevels.data||[];
      renderAllServerLevels();
    }
    await refreshAdminWips();
    $('moderationPanel').classList.toggle('hidden',
      moderationPendingLevels.length===0 &&
      moderationPendingUpdates.length===0 &&
      !(pendingRecords.data||[]).length &&
      !allLevels.error && !(allLevels.data||[]).length);
    const published = await client.from('levels')
      .select('id,name,requested_stars,official_stars,difficulty_override')
      .eq('status', 'published').order('created_at', {ascending:false}).limit(100);
    if (published.error) {
      adminDeskPublished = [];
      adminDeskSelectedId = null;
      $('ratingLevels').innerHTML = '<div class="empty">Could not load published levels: ' + esc(published.error.message) + '</div>';
    } else {
      adminDeskPublished = published.data || [];
      if (!adminDeskPublished.some(r => r.id === adminDeskSelectedId)) adminDeskSelectedId = null;
    }

    const approved = await client.from('level_records').select('id,level_id,username,percent,display_order,created_at')
      .eq('status','approved').order('created_at',{ascending:false}).limit(300);
    adminDeskApproved = approved.data || [];
    if (approved.error) $('adminRecordLevels').innerHTML = '<div class="empty">Could not load approved records: ' + esc(approved.error.message) + '</div>';
    renderSelectedAdminLevel();
  }
  async function downloadPendingForTesting(id, kind, button) {
    const originalLabel = button?.textContent || 'DOWNLOAD FOR TESTING';
    if (button) { button.disabled = true; button.textContent = 'ADDING TO LIBRARY…'; }
    try {
      const adminCheck = await client.rpc('is_levelhub_admin');
      if (adminCheck.error) throw new Error('Could not verify administrator access: '+adminCheck.error.message);
      if (adminCheck.data !== true) throw new Error('Administrator access is required to download pending levels.');
      const row = kind === 'update'
        ? moderationPendingUpdates.find(x=>x.id===id)
        : moderationPendingLevels.find(x=>x.id===id);
      if (!row) throw new Error('That pending item is no longer in the moderation queue. Refresh and try again.');
      const path = row.storage_path;
      if (!path) throw new Error('The pending level file path is unavailable. Refresh the moderation queue.');
      const {data,error}=await client.storage.from('levels').createSignedUrl(path,60);
      if(error)throw error;
      if(!data?.signedUrl)throw new Error('The storage service did not return a download link.');
      const response=await fetch(data.signedUrl);
      if(!response.ok)throw new Error('The pending level download failed ('+response.status+').');
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(!window.numdashAddModerationLevel)throw new Error('The browser level library is not ready. Refresh the page and try again.');
      const parent=kind==='update'?(row.parent||{}):row;
      const name=parent.name||row.level_name||'Pending Level';
      await window.numdashAddModerationLevel(bytes,{
        name,
        creator:parent.creator_name||'',
        description:parent.description||'',
        requestedStars:Number(parent.requested_stars)||0,
        officialStars:0,
        difficultyOverride:''
      });
      if(!window.numdashSelectedRecord)throw new Error('The level was added, but the library did not select it. Select it in My Browser Library before transferring.');
      status('Added “'+name+'” to My Browser Library and selected it automatically. Open NUMWORKS USB TRANSFER and choose DOWNLOAD TO CALCULATOR to install it in your selected slot. This action does not publish or approve the pending item.');
    } catch(e) {
      const message=e?.message||String(e);
      status('Could not add pending item to My Browser Library: '+message);
      alert('Could not download pending level for testing: '+message);
    } finally {
      if (button) { button.disabled = false; button.textContent = originalLabel; }
    }
  }
  async function reviewLevelUpdate(id, nextStatus) {
    const reason = nextStatus === 'rejected' ? prompt('Optional reason for rejecting this update:') : '';
    if (reason === null) return;
    if(nextStatus==='approved'){
      const pending=moderationPendingUpdates.find(row=>row.id===id);
      if(pending?.storage_path&&window.numdashNormalizeLevelSlabs){
        const file=await client.storage.from('levels').download(pending.storage_path);
        if(file.error){alert('Could not check pending update slabs before approval: '+file.error.message);return;}
        const bytes=new Uint8Array(await file.data.arrayBuffer());
        let normalized;
        try{normalized=window.numdashNormalizeLevelSlabs(bytes);}catch(error){alert('Could not validate the pending update before approval: '+(error.message||String(error)));return;}
        const saved=await client.storage.from('levels').upload(pending.storage_path,normalized.bytes,{contentType:'application/octet-stream',upsert:true});
        if(saved.error){alert('Could not replace colourable slabs in the pending update: '+saved.error.message);return;}
      }
    }
    const result = await client.rpc('admin_review_level_update',{p_update_id:id,p_status:nextStatus,p_rejection_reason:reason||''});
    if (result.error) { alert('Could not review level update: '+result.error.message); return; }
    const oldPath = typeof result.data === 'string' ? result.data : '';
    if (oldPath) {
      const removed = await client.storage.from('levels').remove([oldPath]);
      if (removed.error) console.warn('The reviewed update file cleanup could not be completed:',removed.error.message);
    }
    await refresh();
    alert(nextStatus === 'approved' ? 'Level update approved. The newest version is now published.' : 'Level update rejected. The existing published version remains unchanged.');
  }
  async function review(id, nextStatus) {
    const reason = nextStatus === 'rejected' ? prompt('Optional rejection reason:') : '';
    if (reason === null) return;
    let sourceWip=null;
    if(nextStatus==='published'){
      // Repair legacy white/colourable slabs in the stored pending file before publication.
      const pending=moderationPendingLevels.find(row=>row.id===id);
      if(pending?.storage_path&&window.numdashNormalizeLevelSlabs){
        const file=await client.storage.from('levels').download(pending.storage_path);
        if(file.error){alert('Could not check pending level slabs before publishing: '+file.error.message);return;}
        const bytes=new Uint8Array(await file.data.arrayBuffer());
        let normalized;
        try{normalized=window.numdashNormalizeLevelSlabs(bytes);}catch(error){alert('Could not validate the pending NumDash level before publishing: '+(error.message||String(error)));return;}
        const saved=await client.storage.from('levels').upload(pending.storage_path,normalized.bytes,{contentType:'application/octet-stream',upsert:true});
        if(saved.error){alert('Could not replace white slabs with black slabs before publishing: '+saved.error.message);return;}
      }
      const linked=await client.from('levels').select('source_wip_id').eq('id',id).maybeSingle();
      if(linked.error){alert('Could not check the linked private WIP: '+linked.error.message);return;}
      sourceWip=linked.data?.source_wip_id||null;
    }
    const {error} = await client.rpc('admin_review_level', {
      p_level_id:id, p_status:nextStatus, p_rejection_reason:reason || ''
    });
    if (error) { alert(error.message); return; }
    if(sourceWip){
      const published=await client.from('levels').select('id,name,creator_name,description,requested_stars,official_stars,version,storage_path').eq('id',id).eq('status','published').maybeSingle();
      if(!published.error&&published.data){
        const file=await client.storage.from('levels').download(published.data.storage_path);
        if(!file.error&&file.data&&window.numdashReplacePublishedWip){
          const bytes=new Uint8Array(await file.data.arrayBuffer());
          window.numdashReplacePublishedWip(sourceWip,bytes,published.data);
        }
      }
      const wip=await client.from('levels').select('storage_path,thumbnail_path').eq('id',sourceWip).eq('status','wip').maybeSingle();
      const removed=await client.from('levels').delete().eq('id',sourceWip).eq('status','wip');
      if(removed.error)alert('The level was published, but its original WIP record could not be removed: '+removed.error.message);
      else if(wip.data){const files=[wip.data.storage_path,wip.data.thumbnail_path].filter(Boolean);if(files.length){const cleanup=await client.storage.from('levels').remove(files);if(cleanup.error)alert('The level was published and the WIP record removed, but a WIP file could not be cleaned up: '+cleanup.error.message);}}
    }
    await refreshModeration();
    await refreshMyLevelWips();
  }
  async function setDifficulty(id) {
    const row = currentRows.find(r => r.id === id);
    const current = row && row.difficulty_override ? row.difficulty_override : '(default)';
    const choices = ['(default)', ...Object.keys(window.numdashDifficultyHtml ? {
      Auto:1,Easy:1,Normal:1,Hard:1,Harder:1,Insane:1,'Easy Demon':1,'Medium Demon':1,'Hard Demon':1,'Harder Demon':1,'Insane Demon':1,'Extreme Demon':1,'Supreme Demon':1,'Ultimate Demon':1,'Impossible Demon':1,'Silent Demon':1,'Grandpa Demon':1
    } : {})];
    const value = prompt('Difficulty override for this level:\n' + choices.join(', ') + '\nEnter (default) to restore the star-based default.', current);
    if (value === null) return;
    const normalized = value.trim();
    const allowed = choices.slice(1);
    if (normalized !== '(default)' && !allowed.includes(normalized)) { alert('Choose one of the listed difficulty names, or (default).'); return; }
    const {error} = await client.rpc('admin_set_level_difficulty', {p_level_id:id, p_difficulty:normalized === '(default)' ? null : normalized});
    if (error) { alert('Could not save difficulty: ' + error.message); return; }
    await refresh();
  }

  async function rate(id) {
    const value = prompt('Official star rating (1–255). Enter 0 to clear:', '');
    if (value === null) return;
    const input = value.trim();
    if (!input || !Array.from(input).every(ch => ch >= '0' && ch <= '9')) { alert('Enter a whole number from 0 to 255.'); return; }
    const n = Number(input);
    if (!Number.isSafeInteger(n) || n < 0 || n > 255) { alert('Enter a whole number from 0 to 255.'); return; }
    try {
      const {error} = await client.rpc('admin_set_level_rating', {
        p_level_id: id,
        p_official_stars: n === 0 ? null : n
      });
      if (error) throw error;
      await refreshModeration();
      alert(n === 0 ? 'Official rating cleared.' : 'Official rating set to ' + n + ' star(s).');
    } catch (error) {
      alert('Could not set the official rating: ' + (error && error.message ? error.message : String(error)));
    }
  }


  const calclistRows = {calclist: [], impossible: []};
  const calclistMetadata = {calclist: '', impossible: ''};
  const calclistDescending = {calclist: true, impossible: true};
  function calclistIdDisplay(type) {
    const id=calclistMetadata[type]||'';
    const host=$(type==='impossible'?'impossibleListIdDisplay':'calclistListIdDisplay');
    if(host) host.innerHTML='GD LIST ID: '+(id?'<button type="button" class="copy-id" data-copy-id="'+esc(id)+'">'+esc(id)+'</button>':'NOT SET');
  }
  async function copyCalclistId(id) {
    if(!id)return;
    try { await navigator.clipboard.writeText(id); alert('Copied Geometry Dash ID: '+id); }
    catch (_) { window.prompt('Copy this Geometry Dash ID:',id); }
  }
  async function saveCalclistListId(type) {
    const input=$('gdListId-'+type),id=(input.value||'').trim();
    if(id&&!/^[0-9]+$/.test(id)){alert('Enter a numeric Geometry Dash list ID.');return;}
    const result=await client.from('calclist_metadata').update({gd_list_id:id||null,updated_at:new Date().toISOString()}).eq('list_type',type);
    if(result.error){alert('Could not save list ID: '+result.error.message);return;}
    calclistMetadata[type]=id;calclistIdDisplay(type);
    alert('Geometry Dash list ID saved.');
  }
  async function saveCalclistLevelId(type,levelId) {
    const input=$('gdLevelId-'+type+'-'+levelId),id=(input.value||'').trim();
    if(id&&!/^[0-9]+$/.test(id)){alert('Enter a numeric Geometry Dash level ID.');return;}
    const result=await client.from('calclist_entries').update({gd_level_id:id||null}).eq('list_type',type).eq('level_id',levelId);
    if(result.error){alert('Could not save level ID: '+result.error.message);return;}
    const row=calclistRows[type].find(x=>x.level_id===levelId);
    if(row)row.gd_level_id=id;
    renderCalclist(type);
    await renderCalclistAdmin();
    alert('Geometry Dash level ID saved.');
  }
  function calclistTitle(type) { return type === 'impossible' ? 'IMPOSSIBLE CALCLIST' : 'CALCLIST'; }
  function calclistContainer(type) { return type === 'impossible' ? 'impossibleEntries' : 'calclistEntries'; }
  function renderCalclist(type) {
    const target = $(calclistContainer(type));
    const rows = [...calclistRows[type]].sort((a,b) => calclistDescending[type]
      ? a.position-b.position : b.position-a.position);
    target.innerHTML = rows.length ? rows.map(r => {
      const thumb = r.thumbnail_path ? client.storage.from('calclist-thumbnails').getPublicUrl(r.thumbnail_path).data.publicUrl : '';
      const starsValue = Number(r.official_stars) || Number(r.requested_stars) || 0;
      const diff = window.numdashDifficultyHtml
        ? window.numdashDifficultyHtml(starsValue, r.official_stars ? 'gold' : 'silver', r.difficulty_override, Number(r.position)===0 ? 'Grandpa Demon' : '')
        : '';
      const levelId=r.gd_level_id?'<div class="calclist-id">ID: <button type="button" class="copy-id" data-copy-id="'+esc(r.gd_level_id)+'">'+esc(r.gd_level_id)+'</button></div>':'';
      const stars=starsValue>0?'<div class="calclist-stars '+(r.official_stars?'gold':'silver')+'" aria-label="'+starsValue+' stars">'+('★'.repeat(Math.min(starsValue,30)))+'</div>':'';
      const records=(r.completions||[]).filter(x=>Number(x.percent)===100).sort((a,b)=>(Number(a.display_order)||999999)-(Number(b.display_order)||999999)||String(a.created_at).localeCompare(String(b.created_at)));
      const verifier=records[0];
      const bestRecord=(r.records||[]).reduce((best,x)=>{
        const percent=Number(x.percent)||0;
        if(!best||percent>Number(best.percent)||(percent===Number(best.percent)&&String(x.created_at).localeCompare(String(best.created_at))>0))return x;
        return best;
      },null);
      const recordLine=type==='impossible'
        ? '<span class="calclist-verifier">WR - '+(bestRecord?Number(bestRecord.percent)+'% by '+esc(bestRecord.username):'N/A')+'</span>'
        : (verifier?'<span class="calclist-verifier">Verifier - '+esc(verifier.username)+'</span>':'<span class="calclist-verifier">Verifier - N/A</span>');
      const completionMenu=type!=='impossible'&&records.length?'<details class="calclist-completions"><summary>COMPLETIONS ('+records.length+')</summary><ol>'+records.map((x,i)=>'<li><strong>'+esc(completionRole(i+1))+' -</strong> '+esc(x.username)+'</li>').join('')+'</ol></details>':'';
      const defaultThumb=String(r.thumbnail_path||'').includes('-default-');
      return '<article class="calclist-entry'+(defaultThumb?' has-default-render':'')+'"><div class="calclist-main"><div class="calclist-heading">'+diff+'<span class="calclist-rank">#'+(Number(r.position)+1)+'</span></div><h3>'+esc(r.name)+'</h3><div class="calclist-by">By '+esc(r.creator_name||'UNKNOWN')+'</div><p class="calclist-description">'+esc(r.description||'')+'</p><div class="calclist-record-row">'+recordLine+completionMenu+'</div><div class="calclist-bottom">'+stars+'</div></div><div class="calclist-preview"><img src="'+esc(thumb)+'" style="object-position:'+esc(r.thumbnail_position||'50% 50%')+'" alt="'+esc(r.name)+' level preview">'+levelId+'</div></article>';
    }).join('') : '<div class="empty">NO LEVELS HAVE BEEN CHOSEN FOR THIS LIST YET.</div>';
    const sort = $(''+(type === 'impossible' ? 'impossibleSort' : 'calclistSort'));
    if (sort) sort.textContent = calclistDescending[type] ? '↓ HIGHEST TO LOWEST' : '↑ LOWEST TO HIGHEST';
  }
  async function ensureDefaultCalclistThumbnails(rows,type) {
    if(!rows.length||!session||typeof window.numdashRunPortSnapshot!=='function')return;
    const gate=await client.rpc('is_levelhub_admin');
    if(gate.error||gate.data!==true)return;
    for(const row of rows.filter(item=>!item.thumbnail_path)){
      try{
        const signed=await client.storage.from('levels').createSignedUrl(row.storage_path,60);
        if(signed.error||!signed.data?.signedUrl)continue;
        const response=await fetch(signed.data.signedUrl);
        if(!response.ok)continue;
        const bytes=new Uint8Array(await response.arrayBuffer());
        const meta=window.numdashValidateLevelBytes?window.numdashValidateLevelBytes(bytes):null;
        const x=meta&&meta.thumbnailCameraSet?meta.thumbnailX:0;
        const y=meta&&meta.thumbnailCameraSet?meta.thumbnailY:0;
        const blob=await window.numdashRunPortSnapshot(bytes,row.name||'Level thumbnail',x,y);
        const path=type+'/'+row.level_id+'-default-'+crypto.randomUUID()+'.png';
        const uploaded=await client.storage.from('calclist-thumbnails').upload(path,blob,{contentType:'image/png',upsert:false});
        if(uploaded.error)continue;
        const saved=await client.from('calclist_entries').update({thumbnail_path:path}).eq('list_type',type).eq('level_id',row.level_id).is('thumbnail_path',null);
        if(saved.error){await client.storage.from('calclist-thumbnails').remove([path]);continue;}
        row.thumbnail_path=path;
      }catch(error){console.warn('Default Calclist snapshot could not be generated for '+row.level_id,error);}
    }
  }
  async function loadCalclist(type) {
    const {data,error} = await client.from('calclist_entries')
      .select('list_type,level_id,position,thumbnail_path,thumbnail_position,gd_level_id,levels!inner(id,name,creator_name,description,requested_stars,official_stars,difficulty_override,status,storage_path,file_format)')
      .eq('list_type',type).eq('levels.status','published').order('position',{ascending:true});
    if (error) { $(calclistContainer(type)).innerHTML='<div class="empty">Could not load list: '+esc(error.message)+'</div>'; return; }
    const baseRows=(data||[]).map(x=>({...x,name:x.levels.name,creator_name:x.levels.creator_name,description:x.levels.description||'',storage_path:x.levels.storage_path,file_format:x.levels.file_format,official_stars:x.levels.official_stars,requested_stars:x.levels.requested_stars,difficulty_override:x.levels.difficulty_override,completions:[],records:[]}));
    const ids=baseRows.map(x=>x.level_id);
    if(ids.length){
      let query=client.from('level_records').select('level_id,username,percent,display_order,created_at').in('level_id',ids).eq('status','approved').order('created_at',{ascending:true});
      if(type!=='impossible')query=query.eq('percent',100);
      const records=await query;
      if(records.error) console.warn('Calclist record details could not be loaded:',records.error.message);
      else for(const record of records.data||[]){
        const row=baseRows.find(x=>x.level_id===record.level_id);
        if(row){row.records.push(record);if(Number(record.percent)===100)row.completions.push(record);}
      }
    }
    await ensureDefaultCalclistThumbnails(baseRows,type);
    calclistRows[type]=baseRows;
    renderCalclist(type);calclistIdDisplay(type);
  }
  async function downloadCalclistTopTen(type) {
    const rows=[...calclistRows[type]].sort((a,b)=>a.position-b.position).slice(0,10);
    if(typeof window.numdashInstallTopTen!=='function'){alert('The calculator transfer module is not ready. Refresh the Level Hub and try again.');return;}
    const empty=10-rows.length;
    const detail=empty?' The remaining '+empty+' slot'+(empty===1?' will':'s will')+' be left blank.':'';
    if(!confirm('WARNING: Downloading this list will replace all ten levels on NumDash Page 3. '+rows.length+' level'+(rows.length===1?'':'s')+' will be installed; any remaining slots will be blank.'+detail+' Your first 16 My Levels slots will remain untouched. Continue?'))return;
    const buttons=[...document.querySelectorAll('[data-download-calclist-top10]')];
    buttons.forEach(b=>b.disabled=true);
    try{
      const levels=await Promise.all(rows.map(async(row,index)=>{
        if(!row.storage_path)throw new Error('List place '+(index+1)+' has no published level file.');
        const signed=await client.storage.from('levels').createSignedUrl(row.storage_path,60);
        if(signed.error||!signed.data?.signedUrl)throw new Error('Could not prepare list place '+(index+1)+': '+(signed.error?.message||'signed download unavailable'));
        const response=await fetch(signed.data.signedUrl);
        if(!response.ok)throw new Error('Could not download list place '+(index+1)+' ('+response.status+').');
        return {bytes:new Uint8Array(await response.arrayBuffer()),officialStars:Number(row.official_stars)||0};
      }));
      await window.numdashInstallTopTen(levels);
    }catch(error){
      alert('Top 10 download failed: '+(error?.message||String(error)));
    }finally{if(window.numdashUpdateTransferControls)window.numdashUpdateTransferControls();else buttons.forEach(b=>b.disabled=false);}
  }
  async function loadAllCalclists() {
    if (!client) return;
    const meta=await client.from('calclist_metadata').select('list_type,gd_list_id');
    if(!meta.error) for(const row of (meta.data||[])) calclistMetadata[row.list_type]=row.gd_list_id||'';
    await Promise.all([loadCalclist('calclist'),loadCalclist('impossible')]);
    calclistIdDisplay('calclist');calclistIdDisplay('impossible');
  }
  let calclistPublishedChoices = [];
  let calclistSelectedLevelId = null;
  function renderCalclistLevelChoices() {
    const host=$('calclistLevelChoices');
    const query=($('calclistSearch').value||'').trim().toLowerCase();
    const rows=calclistPublishedChoices.filter(r=>!query||(r.name+' '+(r.creator_name||'')).toLowerCase().includes(query)).reverse();
    setAdminLevelPageRenderer('calclistLevelChoices',renderCalclistLevelChoices);
    renderAdminLevelPage('calclistLevelChoices',rows,r=>'<button type="button" class="clouditem calclist-level-pick'+(r.id===calclistSelectedLevelId?' is-selected':'')+'" data-calclist-select="'+r.id+'" aria-pressed="'+(r.id===calclistSelectedLevelId?'true':'false')+'"><h3>'+esc(r.name)+'</h3><p>BY '+esc(r.creator_name||'UNKNOWN')+'</p>'+(r.id===calclistSelectedLevelId?'<strong>SELECTED</strong>':'<span class="calclist-meta">CLICK TO SELECT</span>')+'</button>','<div class="empty">NO MATCHING PUBLISHED LEVELS.</div>','calclistLevelChoices');
    host.querySelectorAll('[data-calclist-select]').forEach(b=>b.onclick=()=>{
      calclistSelectedLevelId=b.dataset.calclistSelect;
      const selected=calclistPublishedChoices.find(r=>r.id===calclistSelectedLevelId);
      $('calclistSelectionStatus').textContent=selected?'Selected: '+selected.name+' — '+(selected.creator_name||'UNKNOWN'):'No level selected.';
      $('calclistAdd').disabled=!selected;
      renderCalclistLevelChoices();
    });
    const selected=calclistPublishedChoices.find(r=>r.id===calclistSelectedLevelId);
    $('calclistAdd').disabled=!selected;
    if(!selected)$('calclistSelectionStatus').textContent='No level selected. Choose a published level above.';
  }
  async function refreshCalclistAdmin() {
    const panel=$('calclistAdmin');
    panel.classList.remove('hidden');
    const published=await client.from('levels').select('id,name,creator_name,official_stars,requested_stars,level_number').eq('status','published').order('level_number',{ascending:true}).limit(500);
    if(published.error){
      calclistPublishedChoices=[];
      calclistSelectedLevelId=null;
      $('calclistLevelChoices').innerHTML='<div class="empty">Could not load published levels: '+esc(published.error.message)+'</div>';
      $('calclistAdd').disabled=true;
    }else{
      calclistPublishedChoices=published.data||[];
      if(!calclistPublishedChoices.some(r=>r.id===calclistSelectedLevelId))calclistSelectedLevelId=null;
      renderCalclistLevelChoices();
    }
    await renderCalclistAdmin();
  }
  async function renderCalclistAdmin() {
    const host=$('calclistAdminEntries');
    const [results,meta]=await Promise.all([
      Promise.all(['calclist','impossible'].map(type=>client.from('calclist_entries')
        .select('list_type,level_id,position,thumbnail_path,thumbnail_position,gd_level_id,levels!inner(name,creator_name)')
        .eq('list_type',type).order('position',{ascending:true}))),
      client.from('calclist_metadata').select('list_type,gd_list_id')
    ]);
    if(results.some(r=>r.error)||meta.error){host.innerHTML='<div class="empty">Could not load list administration.</div>';return;}
    for(const row of (meta.data||[]))calclistMetadata[row.list_type]=row.gd_list_id||'';
    host.innerHTML=results.map((result,index)=>{
      const type=index?'impossible':'calclist',rows=result.data||[];
      return '<article class="clouditem"><h3>'+calclistTitle(type)+'</h3><div class="cloudbar"><input class="field" id="gdListId-'+type+'" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="Geometry Dash list ID" value="'+esc(calclistMetadata[type])+'"><button class="blue" data-save-list-id="'+type+'">SAVE LIST ID</button></div>'+ (rows.length?rows.map((r,i)=>'<div class="calclist-admin-row"><div style="min-width:0;flex:1"><b>'+(i+1)+'. '+esc(r.levels.name)+'</b><div class="calclist-meta">'+esc(r.levels.creator_name||'UNKNOWN')+'</div>'+(r.thumbnail_path?'<img class="calclist-admin-thumb" style="display:block;width:180px;height:92px;object-fit:cover;object-position:'+esc(r.thumbnail_position||'50% 50%')+';border:1px solid #75c7e8;border-radius:5px;background:#061629;margin:6px 0" src="'+esc(client.storage.from('calclist-thumbnails').getPublicUrl(r.thumbnail_path).data.publicUrl)+'" alt="Current Calclist thumbnail">':'<div class="calclist-admin-thumb calclist-admin-thumb-empty">NO THUMBNAIL</div>')+'<input class="field" id="gdLevelId-'+type+'-'+r.level_id+'" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="Geometry Dash level ID" value="'+esc(r.gd_level_id||'')+'"><button class="blue" data-save-level-id="'+type+':'+r.level_id+'">SAVE LEVEL ID</button><div class="cloudbar" style="margin-top:7px"><input class="field" style="max-width:240px" type="file" accept="image/jpeg,image/png,image/webp,image/gif" id="clthumb-'+type+'-'+r.level_id+'"><button class="blue" data-clthumb-save="'+type+':'+r.level_id+'">REPLACE THUMBNAIL</button></div><div class="cloudbar" style="margin-top:7px;align-items:center"><label class="calclist-meta">THUMB X <input class="field" style="width:64px" type="number" min="0" max="100" step="1" id="clthumb-x-'+type+'-'+r.level_id+'" value="'+esc((r.thumbnail_position||'50% 50%').split(' ')[0].replace('%',''))+'"></label><label class="calclist-meta">THUMB Y <input class="field" style="width:64px" type="number" min="0" max="100" step="1" id="clthumb-y-'+type+'-'+r.level_id+'" value="'+esc((r.thumbnail_position||'50% 50%').split(' ')[1]?.replace('%','')||'50')+'"></label><button class="blue" data-clthumb-position="'+type+':'+r.level_id+'">SAVE THUMBNAIL POSITION</button></div><div class="cloudbar" style="margin-top:7px"><select class="field" id="cltype-'+type+'-'+r.level_id+'"><option value="calclist" '+(type==='calclist'?'selected':'')+'>CALCLIST</option><option value="impossible" '+(type==='impossible'?'selected':'')+'>IMPOSSIBLE CALCLIST</option></select><input class="field" style="max-width:76px" id="clposition-'+type+'-'+r.level_id+'" type="number" min="1" step="1" value="'+(i+1)+'"><button class="blue" data-clplacement="'+type+':'+r.level_id+'">SAVE PLACEMENT</button></div></div><div class="admin-sort"><button class="gray" data-clmove="'+type+':'+r.level_id+':-1" aria-label="Move up">↑</button><button class="gray" data-clmove="'+type+':'+r.level_id+':1" aria-label="Move down">↓</button><button class="red" data-clremove="'+type+':'+r.level_id+'">×</button></div></div>').join(''):'<p class="calclist-meta">No entries yet.</p>')+'</article>';
    }).join('');
    host.querySelectorAll('[data-clthumb-save]').forEach(b=>b.onclick=()=>{const [type,id]=b.dataset.clthumbSave.split(':');replaceCalclistThumbnail(type,id,$('clthumb-'+type+'-'+id),b);});
    host.querySelectorAll('[data-clthumb-position]').forEach(b=>b.onclick=()=>{const [type,id]=b.dataset.clthumbPosition.split(':');saveCalclistThumbnailPosition(type,id,$('clthumb-x-'+type+'-'+id).value,$('clthumb-y-'+type+'-'+id).value,b);});
    host.querySelectorAll('[data-clplacement]').forEach(b=>b.onclick=()=>saveCalclistPlacement(b.dataset.clplacement,$('cltype-'+b.dataset.clplacement.split(':')[0]+'-'+b.dataset.clplacement.split(':')[1]).value,$('clposition-'+b.dataset.clplacement.split(':')[0]+'-'+b.dataset.clplacement.split(':')[1]).value));
    host.querySelectorAll('[data-clmove]').forEach(b=>b.onclick=()=>moveCalclist(b.dataset.clmove));
    host.querySelectorAll('[data-clremove]').forEach(b=>b.onclick=()=>removeCalclist(b.dataset.clremove));
    host.querySelectorAll('[data-save-list-id]').forEach(b=>b.onclick=()=>saveCalclistListId(b.dataset.saveListId));
    host.querySelectorAll('[data-save-level-id]').forEach(b=>b.onclick=()=>{const [type,id]=b.dataset.saveLevelId.split(':');saveCalclistLevelId(type,id);});
  }
  async function addCalclist() {
    const levelId=calclistSelectedLevelId,type=$('calclistType').value,file=$('calclistThumb').files[0];
    if(!levelId){alert('Choose a published level.');return;}
    const selected=calclistPublishedChoices.find(row=>row.id===levelId);
    const selectedStars=Number(selected?.official_stars)||Number(selected?.requested_stars)||0;
    let path=null;
    if(file){
      if(!/^image\/(jpeg|png|webp|gif)$/.test(file.type)||file.size>5*1024*1024){alert('Use a JPG, PNG, WEBP, or GIF image no larger than 5 MB.');return;}
      const ext=({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'})[file.type];
      path=type+'/'+levelId+'-'+crypto.randomUUID()+'.'+ext;
      const upload=await client.storage.from('calclist-thumbnails').upload(path,file,{contentType:file.type,upsert:false});
      if(upload.error){alert('Thumbnail upload failed: '+upload.error.message);return;}
    }
    const existing=await client.from('calclist_entries')
      .select('level_id,position,levels!inner(official_stars,requested_stars)')
      .eq('list_type',type).order('position',{ascending:true});
    if(existing.error){if(path)await client.storage.from('calclist-thumbnails').remove([path]);alert(existing.error.message);return;}
    const rows=existing.data||[];
    let position=rows.length;
    if(selectedStars>0&&rows.length){
      const rated=rows.map(row=>({row,stars:Number(row.levels?.official_stars)||Number(row.levels?.requested_stars)||0}))
        .filter(item=>item.stars>0).sort((a,b)=>Number(a.row.position)-Number(b.row.position));
      if(rated.length){
        const highest=Math.max(...rated.map(item=>item.stars));
        const lowest=Math.min(...rated.map(item=>item.stars));
        if(selectedStars>highest)position=Number(rated[0].row.position);
        else if(selectedStars<lowest)position=rows.length;
        else {
          const next=rated.find(item=>item.stars<=selectedStars);
          position=next?Number(next.row.position):rows.length;
        }
      }
    }
    position=Math.max(0,Math.min(rows.length,position));
    for(const row of rows.filter(item=>Number(item.position)>=position).sort((a,b)=>Number(b.position)-Number(a.position))){
      const shifted=await client.from('calclist_entries').update({position:Number(row.position)+1})
        .eq('list_type',type).eq('level_id',row.level_id);
      if(shifted.error){
        if(path)await client.storage.from('calclist-thumbnails').remove([path]);
        alert('Could not make room in the list: '+shifted.error.message);return;
      }
    }
    const entry={list_type:type,level_id:levelId,position};
    if(path)entry.thumbnail_path=path;
    const saved=await client.from('calclist_entries').insert(entry);
    if(saved.error){if(path)await client.storage.from('calclist-thumbnails').remove([path]);alert('Could not add level: '+saved.error.message);return;}
    $('calclistThumb').value='';calclistSelectedLevelId=null;
    $('calclistSelectionStatus').textContent='Level added near the closest star rating. Choose another published level to continue.';
    renderCalclistLevelChoices();
    await loadAllCalclists();await renderCalclistAdmin();
  }
  async function moveCalclist(value) {
    const [type,id,deltaText]=value.split(':'),delta=Number(deltaText);
    const {data,error}=await client.from('calclist_entries').select('level_id,position').eq('list_type',type).order('position',{ascending:true});
    if(error){alert(error.message);return;}
    const rows=data||[],i=rows.findIndex(r=>r.level_id===id),j=i+delta;
    if(i<0||j<0||j>=rows.length)return;
    const next=[...rows];[next[i],next[j]]=[next[j],next[i]];
    for(let k=0;k<next.length;k++){const result=await client.from('calclist_entries').update({position:k}).eq('list_type',type).eq('level_id',next[k].level_id);if(result.error){alert('Could not save list order: '+result.error.message);return;}}
    await loadAllCalclists();await renderCalclistAdmin();
  }
  async function saveCalclistPlacement(value,newType,positionText) {
    const [oldType,id]=value.split(':');const position=Number(positionText);
    if(!['calclist','impossible'].includes(newType)||!Number.isInteger(position)||position<1){alert('Choose a valid list and positive position.');return;}
    const gate=await client.rpc('is_levelhub_admin');if(gate.error||gate.data!==true){alert('Administrator access is required.');return;}
    const current=await client.from('calclist_entries').select('level_id,position,thumbnail_path,thumbnail_position,gd_level_id').eq('list_type',oldType).order('position',{ascending:true});
    if(current.error){alert(current.error.message);return;}const rows=current.data||[];if(!rows.some(x=>x.level_id===id)){alert('List entry not found.');return;}
    let target=rows;if(oldType!==newType){const fetched=await client.from('calclist_entries').select('level_id,position').eq('list_type',newType).order('position',{ascending:true});if(fetched.error){alert(fetched.error.message);return;}target=fetched.data||[];}
    const remaining=rows.filter(x=>x.level_id!==id);const dest=[...target.filter(x=>x.level_id!==id)];dest.splice(Math.min(position-1,dest.length),0,{level_id:id});
    if(oldType!==newType){const del=await client.from('calclist_entries').delete().eq('list_type',oldType).eq('level_id',id);if(del.error){alert(del.error.message);return;}const moving=rows.find(x=>x.level_id===id);const add=await client.from('calclist_entries').insert({list_type:newType,level_id:id,position:-90000,thumbnail_path:moving.thumbnail_path,thumbnail_position:moving.thumbnail_position||'50% 50%',gd_level_id:moving.gd_level_id});if(add.error){await client.from('calclist_entries').insert({list_type:oldType,level_id:id,position:moving.position,thumbnail_path:moving.thumbnail_path,thumbnail_position:moving.thumbnail_position||'50% 50%',gd_level_id:moving.gd_level_id});alert(add.error.message);return;}}
    for(const [type,list] of [[newType,dest],[oldType===newType?null:oldType,remaining]]){if(!type)continue;for(let i=0;i<list.length;i++){const q=await client.from('calclist_entries').update({position:-90000-i}).eq('list_type',type).eq('level_id',list[i].level_id);if(q.error){alert(q.error.message);return;}}for(let i=0;i<list.length;i++){const q=await client.from('calclist_entries').update({position:i}).eq('list_type',type).eq('level_id',list[i].level_id);if(q.error){alert(q.error.message);return;}}}
    await loadAllCalclists();await renderCalclistAdmin();
  }
  async function saveCalclistThumbnailPosition(type,id,xText,yText,button) {
    const x=Number(xText),y=Number(yText);
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>100||y<0||y>100){alert('Thumbnail X and Y must each be whole percentages from 0 to 100.');return;}
    const gate=await client.rpc('is_levelhub_admin');
    if(gate.error||gate.data!==true){alert('Administrator access is required to adjust thumbnail positions.');return;}
    const position=x+'% '+y+'%';
    const saved=await client.from('calclist_entries').update({thumbnail_position:position}).eq('list_type',type).eq('level_id',id);
    if(saved.error){alert('Could not save thumbnail position: '+saved.error.message);return;}
    const row=calclistRows[type]?.find(item=>item.level_id===id);
    if(row)row.thumbnail_position=position;
    if(button)button.textContent='SAVED';
    renderCalclist(type);
    await renderCalclistAdmin();
  }
  async function replaceCalclistThumbnail(type,id,input,button) {
    const file=input?.files?.[0];
    if(!file){alert('Choose a thumbnail image first.');return;}
    if(!/^image\/(jpeg|png|webp|gif)$/.test(file.type)||file.size>5*1024*1024){alert('Use a JPG, PNG, WEBP, or GIF image no larger than 5 MB.');return;}
    const gate=await client.rpc('is_levelhub_admin');
    if(gate.error||gate.data!==true){alert('Administrator access is required to replace Calclist thumbnails.');return;}
    const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'})[file.type];
    const path=type+'/'+id+'-'+crypto.randomUUID()+'.'+ext;
    const previous=await client.from('calclist_entries').select('thumbnail_path').eq('list_type',type).eq('level_id',id).maybeSingle();
    if(previous.error){alert('Could not read the current thumbnail: '+previous.error.message);return;}
    const upload=await client.storage.from('calclist-thumbnails').upload(path,file,{contentType:file.type,upsert:false});
    if(upload.error){alert('Thumbnail upload failed: '+upload.error.message);return;}
    const saved=await client.from('calclist_entries').update({thumbnail_path:path}).eq('list_type',type).eq('level_id',id);
    if(saved.error){await client.storage.from('calclist-thumbnails').remove([path]);alert('Could not save the new thumbnail: '+saved.error.message);return;}
    if(previous.data?.thumbnail_path)await client.storage.from('calclist-thumbnails').remove([previous.data.thumbnail_path]);
    if(button)button.textContent='SAVED';
    await loadAllCalclists();await renderCalclistAdmin();
  }
  async function removeCalclist(value) {
    const [type,id]=value.split(':');
    if(!confirm('Remove this level from '+calclistTitle(type)+'? The level itself will not be deleted.'))return;
    const found=await client.from('calclist_entries').select('thumbnail_path').eq('list_type',type).eq('level_id',id).single();
    const result=await client.from('calclist_entries').delete().eq('list_type',type).eq('level_id',id);
    if(result.error){alert(result.error.message);return;}
    if(found.data?.thumbnail_path)await client.storage.from('calclist-thumbnails').remove([found.data.thumbnail_path]);
    await loadAllCalclists();await renderCalclistAdmin();
  }

  $('communityLevelSearch').addEventListener('input',filterCommunityLevels);
  $('adminWipSearch')?.addEventListener('input',()=>{adminWipPage=1;renderAdminWips();});
  $('pendingLevelsSearch').addEventListener('input',renderPendingLevels);
  $('pendingRecordsSearch').addEventListener('input',renderPendingRecords);
  $('pendingUpdatesSearch').addEventListener('input',renderPendingUpdates);
  $('adminDeleteLevelsSearch').addEventListener('input',renderAllServerLevels);
    $('storageRefresh').onclick = refreshStorageUsage;
  document.addEventListener('click',event=>{const b=event.target.closest('[data-copy-id]');if(b)copyCalclistId(b.dataset.copyId);});
  document.querySelectorAll('[data-download-calclist-top10]').forEach(b=>b.addEventListener('click',()=>downloadCalclistTopTen(b.dataset.downloadCalclistTop10)));
  $('calclistSort').onclick=()=>{calclistDescending.calclist=!calclistDescending.calclist;renderCalclist('calclist');};
  $('impossibleSort').onclick=()=>{calclistDescending.impossible=!calclistDescending.impossible;renderCalclist('impossible');};
  $('calclistAdd').onclick=addCalclist;
  $('calclistSearch').addEventListener('input',renderCalclistLevelChoices);
  $('signIn').onclick = () => auth('signin');
  $('signUp').onclick = () => auth('signup');
  $('signOut').onclick = async () => {
    const {error} = await client.auth.signOut({scope:'local'});
    if (error) alert(error.message);
  };
  $('snapshotCameraX').addEventListener('input', () => {
    setSnapshotCameraUi(Number($('snapshotCameraX').value), snapshotCamera.y);
  });
  $('snapshotCameraY').addEventListener('input', () => {
    setSnapshotCameraUi(snapshotCamera.x, Number($('snapshotCameraY').value));
  });
  $('snapshotPreviewButton').addEventListener('click', () => renderSnapshotPreview().catch(error => {
    $('snapshotStatus').textContent = 'Could not render preview: ' + (error.message || String(error));
  }));
  $('submitCloud').onclick = () => { publishingWipId=null; openPublishForm(); };
  $('saveLevelWip')?.addEventListener('click',saveSelectedLevelWip);
  $('myLevelWipRows')?.addEventListener('click',event=>{
    const submitButton=event.target.closest('[data-submit-wip]');
    const deleteButton=event.target.closest('[data-delete-wip]');
    const saveStars=event.target.closest('[data-save-wip-stars]');
    const updateFile=event.target.closest('[data-update-wip]');
    const updateCalculator=event.target.closest('[data-update-wip-calculator]');
    if(submitButton)submitSavedWip(submitButton.dataset.submitWip).catch(e=>alert('Could not open WIP: '+(e.message||String(e))));
    if(deleteButton)deleteSavedWip(deleteButton.dataset.deleteWip);
    if(saveStars){const host=$('myLevelWipRows');const field=host.querySelector('[data-wip-stars="'+CSS.escape(saveStars.dataset.saveWipStars)+'"]');updateSavedWipStars(saveStars.dataset.saveWipStars,field?.value??'');}
    if(updateFile){const host=$('myLevelWipRows');const field=host.querySelector('[data-wip-file="'+CSS.escape(updateFile.dataset.updateWip)+'"]');if(!field?.files?.[0]){alert('Choose a new .ndl file for this WIP first.');return;}updateSavedWipFile(updateFile.dataset.updateWip,field.files[0]);}
    if(updateCalculator)updateSavedWipFromCalculator(updateCalculator.dataset.updateWipCalculator,updateCalculator);
  });
  (()=>{
    const body=$('myLevelWipsBody'),button=$('myLevelWipsToggle');
    if(!body||!button)return;
    try{if(localStorage.getItem('numdash-levelhub-my-wips')==='open')body.classList.remove('hidden');}catch{}
    const isOpen=()=>!body.classList.contains('hidden');
    const sync=()=>{button.setAttribute('aria-expanded',String(isOpen()));button.textContent=isOpen()?'▾':'▸';};
    sync();
    button.addEventListener('click',()=>{
      body.classList.toggle('hidden');
      try{localStorage.setItem('numdash-levelhub-my-wips',isOpen()?'open':'closed');}catch{}
      sync();
    });
  })();
  $('confirmPublish').onclick = submit;
  $('cancelPublish').onclick = () => { $('publishForm').classList.add('hidden'); publishingWipId=null; };
  $('refreshCloud').onclick = refresh;

  async function init() {
    try {
      await ensureDependencies();
    } catch (e) {
      status(e.message || String(e));
      controls();
      return;
    }
    ensureClient();
    const {data, error} = await client.auth.getSession();
    if (error) throw error;
    session = data.session;
    if (!session) {
      $('moderationPanel').classList.add('hidden');
      $('ratingDesk').classList.add('hidden');
    }
    controls();
    status(session ? 'Signed in as ' + (session.user.email || 'account') + '.' : 'Connected. Sign in or create an account.');
    await refresh();
  }
  window.numdashCloudSelectChanged = controls;
  init().catch(e => status('Online setup error: ' + e.message));
})();