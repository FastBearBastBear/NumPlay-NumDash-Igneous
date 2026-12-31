/* Moderator-only batch workspace. All multi-select operations are isolated here. */
(()=>{
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const say=(id,message)=>{const el=$(id);if(el)el.textContent=message;};
  const slots=Array.from({length:16},(_,i)=>i+1);
  let helperItems=[],managerRows=[],gdItems=[];
  const isAdmin=()=>window.numdashBatchAdmin===true;
  const library=()=>window.numdashGetLibraryRecords?window.numdashGetLibraryRecords():[];
  function requireAdmin(){if(!isAdmin()){alert('Moderator access is required for Batch Upload.');return false;}return true;}
  function open(){
    if(!requireAdmin())return;
    const panel=$('batchUploadScreen');panel.classList.remove('hidden');panel.classList.add('is-open');
    document.body.style.overflow='hidden';
    renderSlots();renderLibrary();renderPublishRows();syncConnection();renderGDChoices();refreshManager();
    $('closeBatchUpload').focus();
  }
  function close(){
    $('batchUploadScreen').classList.remove('is-open');$('batchUploadScreen').classList.add('hidden');
    document.body.style.overflow='';
  }
  function syncConnection(){
    const connected=!!($('usbDisconnect')&&!$('usbDisconnect').disabled);
    $('batchConnect').disabled=connected;
    $('batchDisconnect').disabled=!connected;
    $('batchReadButton').disabled=!connected;
    $('batchExportGD').disabled=!connected;
    $('batchWriteButton').disabled=!connected;
    if(connected)say('batchUsbStatus','Calculator connected. Select up to 16 My Levels slots or library levels.');
  }
  function renderSlots(){
    $('batchReadSlots').innerHTML=slots.map(n=>'<label class="batch-row batch-check"><input type="checkbox" data-batch-read-slot="'+n+'"><span>MY LEVEL '+n+'</span></label>').join('');
  }
  function renderLibrary(){
    const items=library();
    $('batchLibraryLevels').innerHTML=items.length?items.map(r=>'<div class="batch-row"><label class="batch-check"><input type="checkbox" data-batch-lib="'+esc(r.id)+'"><strong>'+esc(r.name)+'</strong></label><p class="batch-file-name">'+esc(r.sourceName||r.name+'.ndl')+'</p><label>DESTINATION SLOT</label><select class="field" data-batch-dest="'+esc(r.id)+'">'+slots.map(n=>'<option value="'+n+'">MY LEVEL '+n+'</option>').join('')+'</select><p class="status">BY '+esc(r.creator||'UNKNOWN')+' · '+Number(r.count||0)+' OBJECTS</p></div>').join(''):'<div class="empty">IMPORT OR UPLOAD LEVELS INTO MY BROWSER LIBRARY FIRST.</div>';
  }
  function publishRow(r,key){
    return '<article class="batch-row"><label class="batch-check"><input type="checkbox" data-pub-select="'+esc(key)+'"><strong>'+esc(r.name||r.sourceName||'Untitled level')+'</strong></label><p class="batch-file-name">SOURCE FILE: '+esc(r.sourceName||r.name+'.ndl')+'</p><label>LEVEL NAME</label><input class="field" data-pub-name="'+esc(key)+'" maxlength="80" value="'+esc(r.name||'')+'"><label>UPLOADER / CREATOR DISPLAY NAME</label><input class="field" data-pub-creator="'+esc(key)+'" maxlength="32" value="'+esc(r.creator||'')+'"><label>REQUESTED RATING (0–30)</label><input class="field" data-pub-stars="'+esc(key)+'" type="number" min="0" max="30" value="'+Math.max(0,Math.min(30,Number(r.requested)||0))+'"><label>DESCRIPTION</label><textarea class="field" data-pub-description="'+esc(key)+'" rows="3">'+esc(r.description||'')+'</textarea></article>';
  }
  function renderPublishRows(){
    const items=library();
    $('batchPublishRows').innerHTML=items.length?items.map(r=>publishRow(r,r.id)).join(''):'<div class="empty">NO BROWSER LIBRARY LEVELS TO PUBLISH.</div>';
  }
  function chosenReadSlots(){return [...document.querySelectorAll('[data-batch-read-slot]:checked')].map(x=>Number(x.dataset.batchReadSlot));}
  async function connect(){
    if(!requireAdmin())return;
    try{say('batchUsbStatus','Choose your calculator in the USB connection prompt…');await window.numdashBatchConnect();syncConnection();}
    catch(e){say('batchUsbStatus','Connection failed: '+(e.message||String(e)));}
  }
  async function disconnect(){
    if(!requireAdmin())return;
    try{await window.numdashBatchDisconnect();syncConnection();say('batchUsbStatus','Calculator disconnected.');}
    catch(e){say('batchUsbStatus','Disconnect issue: '+(e.message||String(e)));}
  }
  async function readSlots(){
    if(!requireAdmin())return;
    const chosen=chosenReadSlots();if(!chosen.length||chosen.length>16){say('batchUsbStatus','Select between 1 and 16 My Levels slots.');return;}
    try{
      say('batchUsbStatus','Reading '+chosen.length+' calculator slots…');
      const n=await window.numdashBatchReadSlots(chosen);
      say('batchUsbStatus','Imported '+n+' calculator slots into My Browser Library.');
      renderLibrary();renderPublishRows();
    }catch(e){say('batchUsbStatus','Batch upload failed: '+(e.message||String(e)));}
  }
  async function writeSlots(){
    if(!requireAdmin())return;
    const chosen=[...document.querySelectorAll('[data-batch-lib]:checked')];
    if(!chosen.length||chosen.length>16){say('batchUsbStatus','Select between 1 and 16 library levels.');return;}
    const items=chosen.map(ch=>{
      const r=library().find(x=>x.id===ch.dataset.batchLib);
      const select=document.querySelector('[data-batch-dest="'+CSS.escape(ch.dataset.batchLib)+'"]');
      return {...r,slot:Number(select&&select.value)};
    });
    try{say('batchUsbStatus','Validating and installing '+items.length+' levels…');const ok=await window.numdashBatchWriteLevels(items);if(ok)say('batchUsbStatus','Installed '+items.length+' levels to the selected My Levels slots.');}
    catch(e){say('batchUsbStatus','Batch download failed: '+(e.message||String(e)));}
  }
  async function exportGD(){
    if(!requireAdmin())return;
    const chosen=chosenReadSlots();if(!chosen.length||chosen.length>16){say('batchUsbStatus','Select between 1 and 16 calculator slots.');return;}
    const original=$('usbSlot').value;let done=0;
    try{
      for(const slot of chosen){$('usbSlot').value=String(slot);say('batchUsbStatus','Exporting My Level '+slot+' as a .gdlvl file…');await window.numdashExportGDLVL();done++;}
      say('batchUsbStatus','Exported '+done+' selected slots. Your browser may ask permission for multiple downloads.');
    }catch(e){say('batchUsbStatus','GD export stopped after '+done+' file(s): '+(e.message||String(e)));}
    finally{$('usbSlot').value=original;}
  }
  function renderGDChoices(){
    const files=[...($('batchGDFiles').files||[])].slice(0,16);
    $('batchGDResults').innerHTML=files.length?files.map((f,i)=>'<div class="batch-row"><label class="batch-check"><input type="checkbox" data-gd-select="'+i+'" checked><strong>'+esc(f.name)+'</strong></label><label>DESTINATION MY LEVEL SLOT</label><select class="field" data-gd-slot="'+i+'">'+slots.map(n=>'<option value="'+n+'" '+(n===i+1?'selected':'')+'>MY LEVEL '+n+'</option>').join('')+'</select><p class="status" data-gd-status="'+i+'">Ready to convert.</p></div>').join(''):'<div class="empty">CHOOSE UP TO 16 .GDLVL FILES TO SET THEIR DESTINATION SLOTS.</div>';
  }
  async function convertGD(){
    if(!requireAdmin())return;
    const files=[...($('batchGDFiles').files||[])].slice(0,16);
    if(!files.length){say('batchGDResults','Choose 1–16 .gdlvl files.');return;}
    const selected=files.map((file,i)=>({file,i,checked:!!document.querySelector('[data-gd-select="'+i+'"]')?.checked,slot:Number(document.querySelector('[data-gd-slot="'+i+'"]')?.value)})).filter(x=>x.checked);
    if(!selected.length||selected.length>16){say('batchGDResults','Select at least one file.');return;}
    const dest=selected.map(x=>x.slot);if(new Set(dest).size!==dest.length){say('batchGDResults','Each selected GD file needs a different destination slot.');return;}
    const converted=[];
    for(const item of selected){
      try{
        say('batchGDResults','Converting '+item.file.name+'…');
        const r=await window.numdashConvertGDFile(item.file);
        await window.numdashAddModerationLevel(r.bytes,{name:r.name,creator:r.creator,description:r.description});
        converted.push({...r,slot:item.slot,sourceName:item.file.name});
        const line=document.querySelector('[data-gd-status="'+item.i+'"]');if(line)line.textContent='Converted · '+r.bytes.length+' bytes · ready for My Level '+item.slot+'.';
      }catch(e){const line=document.querySelector('[data-gd-status="'+item.i+'"]');if(line)line.textContent='FAILED: '+(e.message||String(e));}
    }
    if(converted.length){
      try{
        say('batchGDResults','Installing '+converted.length+' converted levels to the selected calculator slots…');
        const ok=await window.numdashBatchWriteLevels(converted);
        say('batchGDResults',ok?'Converted and installed '+converted.length+' GD files. Each source file is also in My Browser Library.':'Calculator installation cancelled; converted files remain in My Browser Library.');
      }catch(e){say('batchGDResults','Converted files were saved to My Browser Library, but calculator installation failed: '+(e.message||String(e)));}
      renderLibrary();renderPublishRows();
    }
  }
  function selectedPublish(items){
    return items.filter(r=>document.querySelector('[data-pub-select="'+CSS.escape(r.id)+'"]')?.checked).map(r=>{
      const get=k=>document.querySelector('[data-pub-'+k+'="'+CSS.escape(r.id)+'"]')?.value||'';
      return {...r,name:get('name').trim(),creator:get('creator').trim(),requestedStars:Number(get('stars'))||0,description:get('description').trim()};
    });
  }
  async function publish(){
    if(!requireAdmin())return;
    const rows=selectedPublish(library());
    if(!rows.length||rows.length>16){say('batchPublishStatus','Select between 1 and 16 levels to publish.');return;}
    try{say('batchPublishStatus','Publishing '+rows.length+' selected levels…');const n=await window.numdashBatchPublish(rows);say('batchPublishStatus','Published '+n+' selected levels.');}
    catch(e){say('batchPublishStatus','Batch publish failed: '+(e.message||String(e)));}
  }
  async function loadHelper(){
    if(!requireAdmin())return;
    const files=[...($('calclistHelperFiles').files||[])];
    if(!files.length||files.length>16){say('calclistHelperStatus','Choose 1–16 .ndl or .gdlvl files.');return;}
    helperItems=[];
    for(const file of files){
      try{
        let item;
        if(/\.gdlvl$/i.test(file.name))item=await window.numdashConvertGDFile(file);
        else{
          const bytes=new Uint8Array(await file.arrayBuffer()),meta=window.numdashValidateLevelBytes(bytes);
          item={bytes,name:file.name.replace(/\.ndl$/i,''),creator:'',description:'',requestedStars:meta.requested||0};
        }
        helperItems.push({...item,sourceName:file.name,key:'helper-'+helperItems.length,destination:helperItems.length+1,listType:'calclist',position:helperItems.length+1,officialStars:0});
      }catch(e){helperItems.push({sourceName:file.name,key:'helper-'+helperItems.length,error:e.message||String(e),destination:helperItems.length+1,listType:'calclist',position:helperItems.length+1});}
    }
    renderHelper();
  }
  function renderHelper(){
    $('calclistHelperRows').innerHTML=helperItems.length?helperItems.map((r,i)=>'<article class="batch-row"><label class="batch-check"><input type="checkbox" data-helper-select="'+i+'" '+(r.error?'disabled':'checked')+'><strong>PREPARE THIS ENTRY</strong></label><p class="batch-file-name">INSTANT-UPLOAD FILE: '+esc(r.sourceName)+'</p>'+(r.error?'<p>FAILED TO READ: '+esc(r.error)+'</p>':'')+'<label>CALCLIST DESTINATION</label><select class="field" data-helper-list="'+i+'"><option value="calclist">THE CALCLIST</option><option value="impossible">THE IMPOSSIBLE CALCLIST</option></select><label>LIST POSITION</label><input class="field" data-helper-position="'+i+'" type="number" min="1" value="'+r.position+'"><label>NUMDASH DESTINATION SLOT (1–16)</label><select class="field" data-helper-slot="'+i+'">'+slots.map(n=>'<option value="'+n+'" '+(n===r.destination?'selected':'')+'>MY LEVEL '+n+'</option>').join('')+'</select><label>LEVEL NAME</label><input class="field" data-helper-name="'+i+'" maxlength="80" value="'+esc(r.name||'')+'"><label>UPLOADER / CREATOR NAME</label><input class="field" data-helper-creator="'+i+'" maxlength="32" value="'+esc(r.creator||'')+'"><label>OFFICIAL STAR RATING (0–255)</label><input class="field" data-helper-stars="'+i+'" type="number" min="0" max="255" value="'+Number(r.officialStars||0)+'"><label>DESCRIPTION</label><textarea class="field" data-helper-description="'+i+'" rows="3">'+esc(r.description||'')+'</textarea><label>CALCLIST THUMBNAIL</label><input class="field" data-helper-thumb="'+i+'" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></article>').join(''):'<div class="empty">SELECT FILES TO PREPARE CALCLIST ENTRIES.</div>';
    helperItems.forEach((r,i)=>{const el=document.querySelector('[data-helper-list="'+i+'"]');if(el)el.value=r.listType||'calclist';});
  }
  async function publishHelper(){
    if(!requireAdmin())return;
    const chosen=helperItems.filter((r,i)=>r.bytes instanceof Uint8Array&&!r.error&&document.querySelector('[data-helper-select="'+i+'"]')?.checked);
    if(!chosen.length||chosen.length>16){say('calclistHelperStatus','Select between 1 and 16 valid helper entries.');return;}
    const items=chosen.map(r=>{
      const i=helperItems.indexOf(r),get=k=>document.querySelector('[data-helper-'+k+'="'+i+'"]');
      return {...r,name:get('name').value.trim(),creator:get('creator').value.trim(),requestedStars:0,officialStars:Number(get('stars').value)||0,description:get('description').value.trim(),slot:Number(get('slot').value),listType:get('list').value,thumbnailFile:get('thumb').files[0]||null,position:Number(get('position').value)};
    });
    const destinations=items.map(x=>x.slot);
    if(new Set(destinations).size!==destinations.length){say('calclistHelperStatus','Choose a different NumDash destination slot for each selected helper file.');return;}
    try{
      const connected=$('usbDisconnect')&&!$('usbDisconnect').disabled;
      if(connected){say('calclistHelperStatus','Installing the helper levels into the selected calculator slots…');const ok=await window.numdashBatchWriteLevels(items.map(x=>({...x,slot:x.slot})));if(!ok)return;}
      say('calclistHelperStatus','Publishing '+items.length+' helper entries and adding them to their selected Calclists…');
      const n=await window.numdashBatchPublish(items);
      say('calclistHelperStatus','Published '+n+' helper entries with their chosen names, uploader names, ratings, descriptions, thumbnails, and list positions.');
      await refreshManager();
    }catch(e){say('calclistHelperStatus','Helper batch failed: '+(e.message||String(e)));}
  }
  async function refreshManager(){
    if(!isAdmin()||!window.numdashBatchGetCalclists)return;
    try{
      managerRows=await window.numdashBatchGetCalclists();
      renderManager();
    }catch(e){$('batchCalclistManager').innerHTML='<div class="empty">Could not load Calclist entries: '+esc(e.message||String(e))+'</div>';}
  }
  let managerPage=1;
  function renderManager(){
    const type=$('batchManagerType').value,rows=managerRows.filter(x=>x.list_type===type).sort((a,b)=>Number(a.position)-Number(b.position));
    const pageCount=Math.max(1,Math.ceil(rows.length/6));managerPage=Math.min(managerPage,pageCount);
    const start=(managerPage-1)*6,visible=rows.slice(start,start+6);
    $('batchCalclistManager').innerHTML=rows.length?visible.map((r,i)=>'<article class="batch-row"><label class="batch-check"><input type="checkbox" data-manager-remove="'+esc(r.level_id)+'"><strong>'+(start+i+1)+'. '+esc(r.levels?.name||'Unknown level')+'</strong></label><p class="batch-file-name">BY '+esc(r.levels?.creator_name||'UNKNOWN')+' · '+Number(r.levels?.official_stars||r.levels?.requested_stars||0)+' STARS</p><label>NEW LIST POSITION</label><input class="field" type="number" min="1" max="'+rows.length+'" data-manager-position="'+esc(r.level_id)+'" value="'+(start+i+1)+'"><p class="status" data-manager-camera-status="'+esc(r.level_id)+'">Loading saved camera position…</p><label>X GRID: <output data-manager-x-value="'+esc(r.level_id)+'">0</output></label><input class="field" type="range" min="0" max="2100" value="0" data-manager-x="'+esc(r.level_id)+'"><label>Y GRID: <output data-manager-y-value="'+esc(r.level_id)+'">0</output></label><input class="field" type="range" min="0" max="39" value="0" data-manager-y="'+esc(r.level_id)+'"><div class="actions"><button class="gray" type="button" data-manager-see-thumbnail="'+esc(r.level_id)+'">VIEW SAVED THUMBNAIL</button><button class="blue" type="button" data-manager-render-snapshot="'+esc(r.level_id)+'">RENDER NEW SNAPSHOT</button><button class="goldbtn" type="button" data-manager-save-position="'+esc(r.level_id)+'">SAVE POSITION</button></div><div class="batch-snapshot-preview" data-manager-preview="'+esc(r.level_id)+'"></div><label>REPLACE LEVEL THUMBNAIL</label><input class="field" type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-manager-thumbnail="'+esc(r.level_id)+'"><p class="status">Choose a JPG, PNG, WEBP, or GIF image (maximum 5 MB), then save it.</p><button class="blue" type="button" data-manager-save-thumbnail="'+esc(r.level_id)+'">SAVE THUMBNAIL</button></article>').join(''):'<div class="empty">NO ENTRIES IN THIS LIST YET.</div>';
    const nav=$('batchCalclistManagerPagination');
    if(nav){nav.innerHTML=pageCount>1?'<button type="button" class="community-page-arrow" data-manager-page="'+Math.max(1,managerPage-1)+'" '+(managerPage===1?'disabled':'')+'>‹</button><span class="community-page-number">'+managerPage+' / '+pageCount+'</span><button type="button" class="community-page-arrow" data-manager-page="'+Math.min(pageCount,managerPage+1)+'" '+(managerPage===pageCount?'disabled':'')+'>›</button>':'';nav.classList.toggle('hidden',pageCount<=1);nav.querySelectorAll('[data-manager-page]').forEach(b=>b.onclick=()=>{managerPage=Number(b.dataset.managerPage);renderManager();});}
    $('batchCalclistManager').querySelectorAll('[data-manager-see-thumbnail]').forEach(button=>button.addEventListener('click',()=>{
      if(!requireAdmin())return;
      const id=button.dataset.managerSeeThumbnail;
      const row=managerRows.find(item=>item.list_type===type&&item.level_id===id);
      const preview=$('batchCalclistManager').querySelector('[data-manager-preview="'+CSS.escape(id)+'"]');
      if(!preview)return;
      if(!row?.thumbnail_path){preview.innerHTML='<p class="status">No saved thumbnail yet. Use RENDER NEW SNAPSHOT to create one.</p>';return;}
      const url=window.numdashBatchGetCalclistThumbnailUrl(row.thumbnail_path);
      if(!url){say('batchManagerStatus','Could not locate the saved thumbnail image.');return;}
      if(preview.dataset.objectUrl)URL.revokeObjectURL(preview.dataset.objectUrl);
      preview.dataset.objectUrl='';
      preview.innerHTML='<img alt="Saved Calclist thumbnail" style="display:block;max-width:100%;max-height:180px;object-fit:contain" src="'+url+'"><p class="status">Showing the saved image. No Port rendering was needed.</p>';
      say('batchManagerStatus','Loaded the saved thumbnail image without starting the Port renderer.');
    }));
    $('batchCalclistManager').querySelectorAll('[data-manager-render-snapshot]').forEach(button=>button.addEventListener('click',async()=>{
      if(!requireAdmin())return;
      const id=button.dataset.managerRenderSnapshot;
      const preview=$('batchCalclistManager').querySelector('[data-manager-preview="'+CSS.escape(id)+'"]');
      const x=$('batchCalclistManager').querySelector('[data-manager-x="'+CSS.escape(id)+'"]');
      const y=$('batchCalclistManager').querySelector('[data-manager-y="'+CSS.escape(id)+'"]');
      button.disabled=true;
      const originalLabel=button.textContent;
      button.textContent='RENDERING…';
      if(preview){preview.setAttribute('aria-live','polite');preview.innerHTML='<p class="status" role="status" style="padding:12px">⏳ Rendering thumbnail with NumDash Port…</p>';}
      try{
        say('batchManagerStatus','Rendering this position with the NumDash Port renderer…');
        const blob=await window.numdashBatchRenderCalclistSnapshot({listType:type,levelId:id,cameraX:Number(x.value),cameraY:Number(y.value)});
        if(preview){
          if(preview.dataset.objectUrl)URL.revokeObjectURL(preview.dataset.objectUrl);
          const url=URL.createObjectURL(blob);preview.dataset.objectUrl=url;
          preview.innerHTML='<img alt="Generated NumDash snapshot thumbnail preview" style="display:block;max-width:100%;max-height:180px;object-fit:contain" src="'+url+'"><button class="goldbtn" type="button" data-manager-apply-snapshot="'+esc(id)+'">SAVE SNAPSHOT PNG</button>';
          preview.querySelector('[data-manager-apply-snapshot]').addEventListener('click',async()=>{
            if(!confirm('Save this rendered PNG as the permanent Calclist thumbnail and save the selected camera position? This replaces the current thumbnail.'))return;
            const apply=preview.querySelector('[data-manager-apply-snapshot]');apply.disabled=true;
            try{
              const image=await fetch(url).then(response=>{if(!response.ok)throw new Error('Could not read the snapshot preview.');return response.blob();});
              await window.numdashBatchSaveSnapshotThumbnail({listType:type,levelId:id,file:new File([image],'numdash-snapshot.png',{type:'image/png'}),cameraX:Number(x.value),cameraY:Number(y.value)});
              say('batchManagerStatus','Snapshot PNG saved permanently. Future views will load this image without rendering again.');
              await refreshManager();
            }catch(error){say('batchManagerStatus','Could not save snapshot PNG: '+(error.message||String(error)));apply.disabled=false;}
          });
        }
        say('batchManagerStatus','Snapshot preview rendered. Save Snapshot PNG to store it permanently.');
      }catch(e){if(preview)preview.innerHTML='<p class="status" role="alert">Thumbnail rendering failed: '+String(e.message||e).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]))+'</p>';say('batchManagerStatus','Could not render snapshot: '+(e.message||String(e)));}
      finally{button.disabled=false;button.textContent=originalLabel;}
    }));
    $('batchCalclistManager').querySelectorAll('[data-manager-save-position]').forEach(button=>button.addEventListener('click',async()=>{
      if(!requireAdmin())return;
      const id=button.dataset.managerSavePosition;
      const x=$('batchCalclistManager').querySelector('[data-manager-x="'+CSS.escape(id)+'"]');
      const y=$('batchCalclistManager').querySelector('[data-manager-y="'+CSS.escape(id)+'"]');
      button.disabled=true;
      try{
        say('batchManagerStatus','Saving camera position to the level file…');
        await window.numdashBatchSaveCalclistSnapshotPosition({listType:type,levelId:id,cameraX:Number(x.value),cameraY:Number(y.value)});
        const status=$('batchCalclistManager').querySelector('[data-manager-camera-status="'+CSS.escape(id)+'"]');
        if(status)status.textContent='Saved administrator camera position ('+x.value+', '+y.value+').';
        say('batchManagerStatus','Camera position saved. Any generated snapshot for the previous position was cleared; custom thumbnails were preserved.');
        await refreshManager();
      }catch(error){say('batchManagerStatus','Could not save camera position: '+(error.message||String(error)));}
      finally{button.disabled=false;}
    }));
    $('batchCalclistManager').querySelectorAll('[data-manager-x]').forEach(x=>{
      const id=x.dataset.managerX,y=$('batchCalclistManager').querySelector('[data-manager-y="'+CSS.escape(id)+'"]');
      const xo=$('batchCalclistManager').querySelector('[data-manager-x-value="'+CSS.escape(id)+'"]');
      const yo=$('batchCalclistManager').querySelector('[data-manager-y-value="'+CSS.escape(id)+'"]');
      x.oninput=()=>{xo.textContent=x.value;};y.oninput=()=>{yo.textContent=y.value;};
      window.numdashBatchGetCalclistSnapshotInfo({listType:type,levelId:id}).then(info=>{
        x.value=String(info.x);y.value=String(info.y);xo.textContent=String(info.x);yo.textContent=String(info.y);
        const status=$('batchCalclistManager').querySelector('[data-manager-camera-status="'+CSS.escape(id)+'"]');
        if(status)status.textContent='Saved camera position: ('+info.x+', '+info.y+').';
      }).catch(error=>{
        const status=$('batchCalclistManager').querySelector('[data-manager-camera-status="'+CSS.escape(id)+'"]');
        if(status)status.textContent='Could not read camera position: '+(error.message||String(error));
      });
    });
    $('batchCalclistManager').querySelectorAll('[data-manager-save-thumbnail]').forEach(button=>button.addEventListener('click',async()=>{
      if(!requireAdmin())return;
      const id=button.dataset.managerSaveThumbnail;
      const file=document.querySelector('[data-manager-thumbnail="'+CSS.escape(id)+'"]')?.files?.[0];
      if(!file){say('batchManagerStatus','Choose an image for that level first.');return;}
      button.disabled=true;
      try{say('batchManagerStatus','Uploading replacement thumbnail…');await window.numdashBatchUpdateCalclistThumbnail({listType:type,levelId:id,file});say('batchManagerStatus','Thumbnail updated successfully.');await refreshManager();}
      catch(e){say('batchManagerStatus','Could not update thumbnail: '+(e.message||String(e)));}finally{button.disabled=false;}
    }));
  }
  async function saveManager(){
    if(!requireAdmin())return;
    const type=$('batchManagerType').value,rows=managerRows.filter(x=>x.list_type===type).sort((a,b)=>Number(a.position)-Number(b.position));
    const order=rows.map(r=>({id:r.level_id,position:Number(document.querySelector('[data-manager-position="'+CSS.escape(r.level_id)+'"]')?.value)||1}));
    order.sort((a,b)=>a.position-b.position);
    const ids=order.map(x=>x.id),remove=[...document.querySelectorAll('[data-manager-remove]:checked')].map(x=>x.dataset.managerRemove);
    try{const n=await window.numdashBatchManageCalclist({listType:type,orderedIds:ids,removeIds:remove});say('batchManagerStatus','Saved list order. '+remove.length+' selected entries removed; '+n+' remain.');await refreshManager();}
    catch(e){say('batchManagerStatus','Could not save list changes: '+(e.message||String(e)));}
  }
  $('openBatchUpload').addEventListener('click',open);
  $('closeBatchUpload').addEventListener('click',close);
  $('batchConnect').addEventListener('click',connect);
  $('batchDisconnect').addEventListener('click',disconnect);
  $('batchReadButton').addEventListener('click',readSlots);
  $('batchExportGD').addEventListener('click',exportGD);
  $('batchWriteButton').addEventListener('click',writeSlots);
  $('batchGDFiles').addEventListener('change',renderGDChoices);
  $('batchGDImport').addEventListener('click',convertGD);
  $('batchPublishButton').addEventListener('click',publish);
  $('calclistHelperLoad').addEventListener('click',loadHelper);
  $('calclistHelperPublish').addEventListener('click',publishHelper);
  $('batchManagerType').addEventListener('change',renderManager);
  $('batchManagerRefresh').addEventListener('click',refreshManager);
  $('batchManagerSave').addEventListener('click',saveManager);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('batchUploadScreen').classList.contains('is-open'))close();});
  const moderation=$('moderationPanel');
  if(moderation)new MutationObserver(()=>{if(!isAdmin()&&$('batchUploadScreen').classList.contains('is-open'))close();}).observe(moderation,{attributes:true,attributeFilter:['class']});
  document.addEventListener('click',e=>{if(e.target.closest('#usbDisconnect'))setTimeout(syncConnection,300);});
})();