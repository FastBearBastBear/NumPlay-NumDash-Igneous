/* Moderator-only multi-select workspace for NumDash Level Hub. */
(()=> {
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const status=(id,msg)=>{const el=$(id);if(el)el.textContent=msg;};
  const slots=Array.from({length:16},(_,i)=>i+1);
  let helperItems=[];
  function admin(){return window.numdashBatchAdmin===true;}
  function open(){
    if(!admin()){alert('Administrator access is required for Batch Upload.');return;}
    $('batchUploadScreen').classList.remove('hidden');
    $('batchUploadScreen').scrollIntoView({behavior:'smooth',block:'start'});
    renderSlots();renderLibrary();renderPublishRows();syncConnection();
  }
  function close(){$('batchUploadScreen').classList.add('hidden');}
  function renderSlots(){
    $('batchReadSlots').innerHTML=slots.map(n=>'<label class="batch-row batch-check"><input type="checkbox" data-batch-read-slot="'+n+'"><span>SLOT '+n+'</span></label>').join('');
    $('batchReadButton').disabled=!window.numdashBatchReadSlots;
  }
  function renderLibrary(){
    const items=window.numdashGetLibraryRecords?window.numdashGetLibraryRecords():[];
    $('batchLibraryLevels').innerHTML=items.length?items.map(r=>'<div class="batch-row"><label class="batch-check"><input type="checkbox" data-batch-lib="'+esc(r.id)+'"><strong>'+esc(r.name)+'</strong></label><p class="batch-file-name">'+esc(r.sourceName||r.name+'.ndl')+'</p><label>DESTINATION SLOT</label><select class="field" data-batch-dest="'+esc(r.id)+'">'+slots.map(n=>'<option value="'+n+'">SLOT '+n+'</option>').join('')+'</select><p class="status">BY '+esc(r.creator||'UNKNOWN')+' · '+Number(r.count||0)+' OBJECTS</p></div>').join(''):'<div class="empty">IMPORT OR UPLOAD LEVELS INTO MY BROWSER LIBRARY FIRST.</div>';
    $('batchWriteButton').disabled=!window.numdashBatchWriteLevels;
  }
  function publishRow(r,key,prefix='pub'){
    return '<article class="batch-row"><label class="batch-check"><input type="checkbox" data-'+prefix+'-select="'+esc(key)+'"><strong>'+esc(r.name||r.sourceName||'Untitled level')+'</strong></label><p class="batch-file-name">SOURCE FILE: '+esc(r.sourceName||r.name+'.ndl')+'</p><label>LEVEL NAME</label><input class="field" data-'+prefix+'-name="'+esc(key)+'" maxlength="80" value="'+esc(r.name||'')+'"><label>UPLOADER / CREATOR DISPLAY NAME</label><input class="field" data-'+prefix+'-creator="'+esc(key)+'" maxlength="32" value="'+esc(r.creator||'')+'"><label>REQUESTED RATING (0–30)</label><input class="field" data-'+prefix+'-stars="'+esc(key)+'" type="number" min="0" max="30" value="'+Math.max(0,Math.min(30,Number(r.requested)||0))+'"><label>DESCRIPTION</label><textarea class="field" data-'+prefix+'-description="'+esc(key)+'" rows="3">'+esc(r.description||'')+'</textarea></article>';
  }
  function renderPublishRows(){
    const items=window.numdashGetLibraryRecords?window.numdashGetLibraryRecords():[];
    $('batchPublishRows').innerHTML=items.length?items.map((r)=>publishRow(r,r.id)).join(''):'<div class="empty">NO BROWSER LIBRARY LEVELS TO PUBLISH.</div>';
  }
  async function connect(){
    const b=$('usbConnect');if(!b)return;
    $('usbConnect').click();
    status('batchUsbStatus','Use the calculator connection prompt in the standard USB section. Batch actions become available after the connection is established.');
    const poll=()=>{const connected=$('usbDisconnect')&&!$('usbDisconnect').disabled;$('batchDisconnect').disabled=!connected;$('batchReadButton').disabled=!connected;$('batchExportGD').disabled=!connected;$('batchWriteButton').disabled=!connected;if(connected)status('batchUsbStatus','Calculator connected. Select multiple slots or library levels below.');};
    poll();setTimeout(poll,500);setTimeout(poll,1500);
  }
  function syncConnection(){const connected=!!($('usbDisconnect')&&!$('usbDisconnect').disabled);$('batchDisconnect').disabled=!connected;$('batchReadButton').disabled=!connected;$('batchExportGD').disabled=!connected;$('batchWriteButton').disabled=!connected;}
  function selectedReadSlots(){return [...document.querySelectorAll('[data-batch-read-slot]:checked')].map(x=>Number(x.dataset.batchReadSlot));}
  async function readSlots(){
    if(!admin())return;
    const chosen=selectedReadSlots();if(!chosen.length||chosen.length>16){status('batchUsbStatus','Select between 1 and 16 slots.');return;}
    try{status('batchUsbStatus','Reading '+chosen.length+' calculator slots…');const n=await window.numdashBatchReadSlots(chosen);status('batchUsbStatus','Imported '+n+' calculator slots into My Browser Library.');renderLibrary();renderPublishRows();}
    catch(e){status('batchUsbStatus','Batch upload failed: '+(e.message||String(e)));}
  }
  async function writeSlots(){
    if(!admin())return;
    const chosen=[...document.querySelectorAll('[data-batch-lib]:checked')];
    if(!chosen.length||chosen.length>16){status('batchUsbStatus','Select between 1 and 16 library levels.');return;}
    const items=chosen.map(ch=>{const r=(window.numdashGetLibraryRecords()||[]).find(x=>x.id===ch.dataset.batchLib);return{...r,slot:Number(document.querySelector('[data-batch-dest="'+CSS.escape(ch.dataset.batchLib)+'"]').value)};});
    try{status('batchUsbStatus','Validating and installing '+items.length+' levels…');const ok=await window.numdashBatchWriteLevels(items);if(ok)status('batchUsbStatus','Installed '+items.length+' levels to their selected calculator slots.');}
    catch(e){status('batchUsbStatus','Batch download failed: '+(e.message||String(e)));}
  }
  async function exportGD(){
    if(!admin())return;
    const chosen=selectedReadSlots();
    if(!chosen.length||chosen.length>16){status('batchUsbStatus','Select between 1 and 16 calculator slots.');return;}
    if(typeof window.numdashExportGDLVL!=='function'){status('batchUsbStatus','The Geometry Dash exporter is not ready.');return;}
    const original=$('usbSlot').value;let completed=0;
    try{
      for(const slot of chosen){
        $('usbSlot').value=String(slot);
        status('batchUsbStatus','Exporting calculator slot '+slot+' to Geometry Dash…');
        await window.numdashExportGDLVL();
        completed++;
      }
      status('batchUsbStatus','Exported '+completed+' selected calculator slots as .gdlvl files.');
    }catch(e){status('batchUsbStatus','GD export stopped after '+completed+' file(s): '+(e.message||String(e)));}
    finally{$('usbSlot').value=original;}
  }
  async function convertGD(){
    if(!admin())return;
    const files=[...($('batchGDFiles').files||[])];if(!files.length||files.length>16){status('batchGDResults','Choose 1–16 .gdlvl files.');return;}
    const results=[];
    for(const file of files){try{const r=await window.numdashConvertGDFile(file);await window.numdashAddModerationLevel(r.bytes,{name:r.name,creator:r.creator,description:r.description});results.push('<div class="clouditem"><strong>'+esc(file.name)+'</strong><p>Converted successfully · '+r.bytes.length+' bytes · '+esc(r.name)+'</p></div>');}catch(e){results.push('<div class="clouditem"><strong>'+esc(file.name)+'</strong><p>FAILED: '+esc(e.message||String(e))+'</p></div>');}}
    $('batchGDResults').innerHTML=results.join('');renderLibrary();renderPublishRows();
  }
  function collectRows(prefix,items){
    return items.filter(x=>document.querySelector('[data-'+prefix+'-select="'+CSS.escape(x.key)+'"]')?.checked).map(x=>{
      const get=s=>document.querySelector('[data-'+prefix+'-'+s+'="'+CSS.escape(x.key)+'"]')?.value||'';
      return {...x,name:get('name').trim(),creator:get('creator').trim(),requestedStars:Number(get('stars'))||0,description:get('description').trim()};
    });
  }
  async function publish(){
    if(!admin())return;
    const library=window.numdashGetLibraryRecords?window.numdashGetLibraryRecords():[];
    const rows=collectRows('pub',library.map(r=>({...r,key:r.id})));
    if(!rows.length||rows.length>16){status('batchPublishStatus','Select between 1 and 16 levels to publish.');return;}
    try{status('batchPublishStatus','Publishing '+rows.length+' selected levels…');const n=await window.numdashBatchPublish(rows);status('batchPublishStatus','Submitted '+n+' levels. They will appear publicly after moderation approval.');}
    catch(e){status('batchPublishStatus','Batch publish failed: '+(e.message||String(e)));}
  }
  async function loadHelper(){
    if(!admin())return;
    const files=[...($('calclistHelperFiles').files||[])];if(!files.length||files.length>16){status('calclistHelperStatus','Choose 1–16 .ndl or .gdlvl files.');return;}
    helperItems=[];
    for(const file of files){try{
      let item;
      if(/\.gdlvl$/i.test(file.name))item=await window.numdashConvertGDFile(file);
      else {const bytes=new Uint8Array(await file.arrayBuffer());if(!window.numdashValidateLevelBytes)throw new Error('Level validator is unavailable.');const meta=window.numdashValidateLevelBytes(bytes);item={bytes,name:file.name.replace(/\.ndl$/i,''),creator:'',description:'',requestedStars:0};}
      item.sourceName=file.name;item.key='helper-'+helperItems.length;item.destination=helperItems.length+1;item.listType='calclist';helperItems.push(item);
    }catch(e){helperItems.push({sourceName:file.name,key:'helper-'+helperItems.length,error:e.message||String(e),destination:helperItems.length+1,listType:'calclist'});}}
    renderHelper();
  }
  function renderHelper(){
    $('calclistHelperRows').innerHTML=helperItems.length?helperItems.map((r,i)=>'<article class="batch-row"><p class="batch-file-name">INSTANT-UPLOAD FILE: '+esc(r.sourceName)+'</p>'+(r.error?'<p>FAILED TO READ: '+esc(r.error)+'</p>':'')+'<label>LIST</label><select class="field" data-helper-list="'+i+'"><option value="calclist">CALCLIST</option><option value="impossible">IMPOSSIBLE CALCLIST</option></select><label>DESTINATION CALCULATOR SLOT</label><select class="field" data-helper-slot="'+i+'">'+slots.map(n=>'<option value="'+n+'" '+(n===r.destination?'selected':'')+'>SLOT '+n+'</option>').join('')+'</select><label>LEVEL NAME</label><input class="field" data-helper-name="'+i+'" maxlength="80" value="'+esc(r.name||'')+'"><label>UPLOADER / CREATOR NAME</label><input class="field" data-helper-creator="'+i+'" maxlength="32" value="'+esc(r.creator||'')+'"><label>OFFICIAL STAR RATING (0–255)</label><input class="field" data-helper-stars="'+i+'" type="number" min="0" max="255" value="'+Number(r.requestedStars||0)+'"><label>DESCRIPTION</label><textarea class="field" data-helper-description="'+i+'" rows="3">'+esc(r.description||'')+'</textarea><label>CALCLIST THUMBNAIL</label><input class="field" data-helper-thumb="'+i+'" type="file" accept="image/png,image/jpeg,image/webp,image/gif"><label>LIST POSITION</label><input class="field" data-helper-position="'+i+'" type="number" min="1" value="'+(i+1)+'"></article>').join(''):'<div class="empty">SELECT FILES TO PREPARE CALCLIST ENTRIES.</div>';
    helperItems.forEach((r,i)=>{const el=document.querySelector('[data-helper-list="'+i+'"]');if(el)el.value=r.listType||'calclist';});
  }
  async function publishHelper(){
    if(!admin())return;
    const ready=helperItems.filter(x=>x.bytes instanceof Uint8Array&&!x.error);
    if(!ready.length||ready.length>16){status('calclistHelperStatus','There are no valid helper files to publish.');return;}
    const items=ready.map(r=>{const i=helperItems.indexOf(r);return{...r,name:document.querySelector('[data-helper-name="'+i+'"]').value.trim(),creator:document.querySelector('[data-helper-creator="'+i+'"]').value.trim(),requestedStars:0,officialStars:Number(document.querySelector('[data-helper-stars="'+i+'"]').value)||0,description:document.querySelector('[data-helper-description="'+i+'"]').value.trim(),destination:Number(document.querySelector('[data-helper-slot="'+i+'"]').value),listType:document.querySelector('[data-helper-list="'+i+'"]').value,thumbnailFile:document.querySelector('[data-helper-thumb="'+i+'"]').files[0],position:Number(document.querySelector('[data-helper-position="'+i+'"]').value)};});
    try{
      status('calclistHelperStatus','Installing selected helper levels to calculator…');
      const connected=$('usbDisconnect')&&!$('usbDisconnect').disabled;
      if(connected){const ok=await window.numdashBatchWriteLevels(items.map(x=>({...x,slot:x.destination})));if(!ok)return;}
      status('calclistHelperStatus','Publishing '+items.length+' helper levels…');
      const n=await window.numdashBatchPublish(items);status('calclistHelperStatus','Published '+n+' helper entries for moderation and queued each valid level on its selected Calclist. They appear on the public list after level approval.');
    }catch(e){status('calclistHelperStatus','Helper batch failed: '+(e.message||String(e)));}
  }
  $('openBatchUpload').addEventListener('click',open);$('closeBatchUpload').addEventListener('click',close);
  $('batchConnect').addEventListener('click',connect);$('batchDisconnect').addEventListener('click',()=>{$('usbDisconnect').click();setTimeout(syncConnection,400);});
  $('batchReadButton').addEventListener('click',readSlots);$('batchExportGD').addEventListener('click',exportGD);$('batchWriteButton').addEventListener('click',writeSlots);
  $('batchGDImport').addEventListener('click',convertGD);$('batchPublishButton').addEventListener('click',publish);
  $('calclistHelperLoad').addEventListener('click',loadHelper);$('calclistHelperPublish').addEventListener('click',publishHelper);
  const adminObserver=new MutationObserver(()=>{if(!admin())close();});
  const moderation=$('moderationPanel');if(moderation)adminObserver.observe(moderation,{attributes:true,attributeFilter:['class']});
  document.addEventListener('click',e=>{if(e.target.closest('#usbConnect'))setTimeout(syncConnection,700);});
})();