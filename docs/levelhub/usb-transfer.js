/* NumDash Level Hub: move one custom-level record over NumWorks' existing WebUSB/DFU interface.
 * The calculator remains in NumDash; Epsilon exposes its app files while the game is running.
 */
(() => {
  const $ = id => document.getElementById(id);
  const S = window.npSaves, U = window.npUsb;
  let calc = null, snapshot = null, busy = false, virtualMode = false;
  const isConnected = () => virtualMode || (!!calc && !!snapshot);
  function virtualFiles() {
    const api = window.numdashRunPortSave;
    if (!api || !api.isSignedIn || !api.isSignedIn()) throw new Error('Sign in to use your account’s Virtual Calculator save.');
    const encoded = api.getGameStorage(), files = new Map();
    if (!encoded) return files;
    let raw; try { raw = atob(encoded); } catch (_) { throw new Error('Virtual Calculator save could not be decoded.'); }
    const bytes = Uint8Array.from(raw, ch => ch.charCodeAt(0));
    let at = 0;
    while (at < bytes.length) {
      // The normal Epsilon record arena ends with a two-byte zero marker.
      // Some older/partially exported Virtual Calculator saves stop directly
      // after the last complete record (or retain only one zero padding byte).
      // Accept that legacy EOF only at a record boundary; never skip a partial
      // record or non-zero trailing data.
      if (at + 2 > bytes.length) {
        for (let i = at; i < bytes.length; i++)
          if (bytes[i] !== 0) throw new Error('Virtual Calculator save has a truncated end marker.');
        return files;
      }
      const total = rd16(bytes, at);
      if (!total) {
        for (let i = at; i < bytes.length; i++)
          if (bytes[i] !== 0) throw new Error('Virtual Calculator save contains data after its end marker.');
        return files;
      }
      if (total < 4 || total > bytes.length - at - 2) throw new Error('Virtual Calculator save has an invalid file record.');
      let end = at + 2;
      while (end < at + 2 + total && bytes[end] !== 0) end++;
      if (end >= at + 2 + total) throw new Error('Virtual Calculator save contains a file without a name.');
      const name = new TextDecoder().decode(bytes.slice(at + 2, end));
      if (!name || files.has(name)) throw new Error('Virtual Calculator save contains an empty or duplicate filename.');
      let data = bytes.slice(end + 1, at + 2 + total);
      if (name.toLowerCase().endsWith('.ndl')) {
        const magic = new TextDecoder().decode(data.slice(0, 4));
        const header = magic === 'NDL5' ? 24 : magic === 'NDL4' ? 19 : magic === 'NDL3' ? 17 : (magic === 'NDL1' || magic === 'NDL2') ? 16 : 0;
        const exact = header ? header + rd16(data, 8) : 0;
        if (!exact || exact > data.length) throw new Error('Virtual Calculator level file ' + name + ' is invalid.');
        data = data.slice(0, exact);
      }
      files.set(name, data);
      at += 2 + total;
    }
    // EOF exactly between records is a valid legacy save. Writes below always
    // restore the canonical two-byte end marker.
    return files;
  }
  function encodeVirtualFiles(files) {
    const chunks = []; let size = 2;
    for (const [name, data] of files) {
      const n = new TextEncoder().encode(name);
      if (!n.length || n.length > 32 || !(data instanceof Uint8Array)) throw new Error('Virtual Calculator file is invalid.');
      const rawLength = n.length + 1 + data.length, granule = name.toLowerCase().endsWith('.ndl') ? 512 : 1;
      const total = Math.ceil((2 + rawLength) / granule) * granule;
      const record = new Uint8Array(2 + total);
      wr16(record, 0, total); record.set(n, 2); record[2 + n.length] = 0; record.set(data, 3 + n.length);
      chunks.push(record); size += record.length;
    }
    if (size > 65536) throw new Error('Virtual Calculator storage is full.');
    const out = new Uint8Array(size); let at = 0;
    for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
    return btoa(Array.from(out, b => String.fromCharCode(b)).join(''));
  }
  function currentFiles() { return virtualMode ? virtualFiles() : S.saves(snapshot.files); }
  async function commitVirtualFiles(files, verifyName, expectedBytes) {
    const api = window.numdashRunPortSave;
    if (!api || !api.setGameStorage) throw new Error('Virtual Calculator save is unavailable.');
    api.setGameStorage(encodeVirtualFiles(files));
    // Run Port queues account-save writes. Flush before reporting a successful
    // transfer, then read the encoded save back through the same parser.
    if (typeof api.flush === 'function') {
      const flushed = await api.flush();
      if (flushed !== true) throw new Error('The Virtual Calculator save could not be confirmed in your account. Keep Run Port open and try again.');
    }
    if (verifyName && expectedBytes instanceof Uint8Array) {
      const stored = virtualFiles().get(verifyName);
      if (!(stored instanceof Uint8Array) || stored.length !== expectedBytes.length ||
          stored.some((byte, index) => byte !== expectedBytes[index])) {
        throw new Error('The Virtual Calculator save did not retain the complete level file. The transfer was not confirmed.');
      }
      decodeNDL(stored);
    }
  }
  function virtualConnect() {
    if (busy || calc || virtualMode) return;
    try {
      const api = window.numdashRunPortSave;
      if (!api || !api.isSignedIn || !api.isSignedIn()) throw new Error('Sign in to connect your account’s Virtual Calculator.');
      if (api.isGameActive && api.isGameActive()) throw new Error('Close Run Port before connecting its save as the Virtual Calculator.');
      virtualFiles(); virtualMode = true; snapshot = { files: true };
      status('Connected: Virtual Calculator · using this account’s Run Port save.');
    } catch (error) { status(error.message || 'Could not connect to Virtual Calculator.'); }
    controls();
  }
  const slotName = n => 'numdash' + n + '.ndl';
  function status(message) { $('usbStatus').textContent = message; }
  function controls() {
    const connected = isConnected() && !busy;
    document.querySelectorAll('[data-record-submit]').forEach(button=>{
      button.textContent=virtualMode?'SUBMIT PORT RESULT':'SUBMIT CALCULATOR RESULT';
    });
    $('usbConnect').disabled = busy || !!calc;
    if ($('usbUsePort')) $('usbUsePort').disabled = busy || !!calc || virtualMode;
    $('usbSlot').disabled = busy;
    $('usbUpload').disabled = !connected;
    // Keep the action available so an attempted transfer explains exactly which prerequisite is missing.
    $('usbDownload').disabled = busy;
    if ($('usbExportGD')) $('usbExportGD').disabled = !connected;
    document.querySelectorAll('[data-download-calclist-top10]').forEach(b=>b.disabled=!connected||busy);
    $('usbDisconnect').disabled = busy || !isConnected();
    document.querySelectorAll('[data-usb-connect]').forEach(b=>b.disabled=busy||!!calc);
    document.querySelectorAll('[data-use-port]').forEach(b=>b.disabled=busy||!!calc||virtualMode);
    document.querySelectorAll('[data-usb-disconnect]').forEach(b=>b.disabled=busy||!isConnected());
    document.querySelectorAll('[data-usb-status]').forEach(el=>{
      el.textContent=busy?'Calculator connection is busy…':connected
        ? (virtualMode ? 'Connected: Virtual Calculator · using this account’s Run Port save.' : 'Connected: '+(calc.model||'NumWorks')+(calc.software?' · Epsilon '+calc.software:'')+'. You can download this list to NumDash.')
        : 'Not connected. Connect your NumWorks calculator or choose Use Port.';
    });
    if ($('batchConnect')) $('batchConnect').disabled = busy || !!calc;
    if ($('batchDisconnect')) $('batchDisconnect').disabled = busy || !isConnected();
    if ($('batchReadButton')) $('batchReadButton').disabled = !connected;
    if ($('batchExportGD')) $('batchExportGD').disabled = !connected;
    if ($('batchWriteButton')) $('batchWriteButton').disabled = !connected || virtualMode;
  }
  async function refresh() {
    if (virtualMode) { snapshot = { files: true }; return; }
    snapshot = await calc.files();
    if (!snapshot.files) throw new Error("The calculator's Epsilon file list could not be read safely.");
    status('Connected: ' + (calc.model || 'NumWorks') + (calc.software ? ' · Epsilon ' + calc.software : '') + '. Choose a slot.');
  }
  async function connect() {
    if (busy || calc) return;
    // Use Port is a selectable virtual connection, not a permanent lockout.
    // Let the user switch back to a physical NumWorks calculator directly.
    const restoreVirtual = virtualMode;
    if (restoreVirtual) { virtualMode = false; snapshot = null; }
    if (!window.isSecureContext || !navigator.usb) {
      if (restoreVirtual) { virtualMode = true; snapshot = { files: true }; controls(); }
      status('USB needs a secure browser page with WebUSB support. Open this page in Chrome or Edge on a computer.');
      return;
    }
    busy = true; controls(); status('Choose your NumWorks calculator in the browser prompt…');
    try { calc = await U.ask(navigator.usb); await refresh(); }
    catch (e) {
      if (calc) { try { await calc.close(); } catch (_) {} }
      calc = null; snapshot = null; status(e.message || 'Could not connect to the calculator.');
    } finally {
      busy = false;
      // If the physical connection was cancelled or failed, keep the previous
      // Virtual Calculator connection available rather than leaving no device.
      if (restoreVirtual && !calc && !virtualMode) {
        virtualMode = true;
        snapshot = { files: true };
      }
      controls();
    }
  }
  async function disconnect() {
    if (!isConnected() || busy) return;
    if (virtualMode) { virtualMode = false; snapshot = null; status('Virtual Calculator disconnected.'); controls(); return; }
    busy = true; controls();
    const old = calc; calc = null; snapshot = null;
    try { await old.close(); status('Calculator disconnected.'); }
    catch (e) { status('Disconnected. ' + e.message); }
    finally { busy = false; controls(); }
  }
  async function uploadFromCalculator() {
    if (!isConnected() || busy) return;
    busy = true; controls();
    try {
      // Read the file list again at upload time. The calculator may have saved the
      // selected slot after the USB connection was first opened.
      if (!virtualMode) { snapshot = await calc.files(); if (!snapshot.files) throw new Error("The calculator's file list could not be read safely."); }
      const name = slotName(Number($('usbSlot').value) || 1);
      // NumPlay stores game saves as lines in numplay_saves.py, not necessarily as
      // separate Epsilon files. S.saves() expands both standalone files and script copies.
      const saved = currentFiles();
      const data = [...saved].find(([fileName]) => fileName.toLowerCase() === name.toLowerCase());
      if (!data) {
        const found = [...saved.keys()].filter(fileName => /^numdash.*\\.ndl$/i.test(fileName));
        throw new Error(found.length
          ? 'Could not find ' + name + '. NumDash level saves detected: ' + found.join(', ')
          : 'Could not find ' + name + '. No NumDash .ndl saves were found in the calculator files or NumPlay save script.');
      }
      if (!data[1] || !data[1].length) throw new Error(name + ' exists, but contains no data.');
      const bytes = data[1].slice();
      const meta = decodeNDL(bytes);
      await addRecord(bytes, {}, 'NumDash Slot ' + $('usbSlot').value);
      status('Uploaded ' + meta.count + ' objects from calculator slot ' + $('usbSlot').value + ' into My Browser Library.');
    } catch (e) { status('Upload failed: ' + e.message); }
    finally { busy = false; controls(); }
  }
  async function readCalculatorLevel() {
    if (!isConnected() || busy) throw new Error('Connect your NumWorks calculator or choose Use Port first.');
    busy = true; controls();
    try {
      if (!virtualMode) { snapshot = await calc.files(); if (!snapshot.files) throw new Error("The calculator's file list could not be read safely."); }
      const slot = Number($('usbSlot').value) || 1;
      const name = slotName(slot);
      const saved = currentFiles();
      const entry = [...saved].find(([fileName]) => fileName.toLowerCase() === name.toLowerCase());
      if (!entry || !entry[1] || !entry[1].length)
        throw new Error('Calculator slot ' + slot + ' does not contain a NumDash custom level.');
      const bytes = entry[1].slice();
      const meta = decodeNDL(bytes);
      return {bytes, meta, slot};
    } finally { busy = false; controls(); }
  }
  window.numdashReadCalculatorLevel = readCalculatorLevel;
  window.numdashBatchConnect = connect;
  window.numdashBatchDisconnect = disconnect;

  async function batchReadSlots(slots) {
    if(window.numdashBatchAdmin!==true)throw new Error('Administrator access is required for multi-select USB transfers.');
    if(!isConnected()||busy)throw new Error('Connect your calculator or choose Use Port first.');
    if(!Array.isArray(slots)||!slots.length||slots.length>16)throw new Error('Select between 1 and 16 slots.');
    if(new Set(slots).size!==slots.length||slots.some(n=>!Number.isInteger(n)||n<1||n>16))throw new Error('Choose unique My Levels slots from 1–16.');
    busy=true;controls();
    try {
      if(!virtualMode){snapshot=await calc.files();if(!snapshot.files)throw new Error('Could not read the calculator file list.');}
      const saved=currentFiles(),items=[];
      for(const slot of slots){
        const entry=[...saved].find(([name])=>name.toLowerCase()===slotName(slot).toLowerCase());
        if(!entry||!entry[1]?.length)throw new Error('Calculator slot '+slot+' is empty. No levels were imported.');
        const bytes=entry[1].slice(),meta=decodeNDL(bytes);
        items.push({slot,bytes,meta});
      }
      for(const item of items)await addRecord(item.bytes,{},'NumDash Slot '+item.slot);
      status('Uploaded '+items.length+' calculator slots into My Browser Library.');
      return items.length;
    } finally {busy=false;controls();}
  }
  async function batchWriteLevels(items) {
    if (virtualMode) throw new Error('Batch transfers are available only with a physical USB calculator connection.');
    if(window.numdashBatchAdmin!==true)throw new Error('Administrator access is required for multi-select USB transfers.');
    if(!isConnected()||busy)throw new Error('Connect your calculator or choose Use Port first.');
    if(!Array.isArray(items)||!items.length||items.length>16)throw new Error('Select between 1 and 16 levels.');
    const slots=items.map(x=>Number(x.slot));
    if(new Set(slots).size!==slots.length||slots.some(n=>!Number.isInteger(n)||n<1||n>16))throw new Error('Each level needs a unique My Levels destination slot from 1–16.');
    for(const item of items){if(!(item.bytes instanceof Uint8Array))throw new Error('Missing level bytes for destination slot '+item.slot+'.');decodeNDL(item.bytes);}
    if(!confirm('Install '+items.length+' levels into calculator slots '+slots.join(', ')+ '? Existing levels in those slots will be replaced and their progress reset.'))return false;
    busy=true;controls();
    try{
      if(!virtualMode){snapshot=await calc.files();if(!snapshot.files)throw new Error('Could not read the calculator file list.');}
      const saved=currentFiles(),currentExtra=[...saved].find(([n])=>n.toLowerCase()==='numdash.ndc'),currentProgress=[...saved].find(([n])=>n.toLowerCase()==='numdash.nds');
      if(currentProgress){const nds=currentProgress[1];if(!nds||nds.length<192||new TextDecoder().decode(nds.slice(0,4))!=='NDS1'||(nds[8]!==1&&nds[8]!==2)||rd32(nds,4)!==ndCrc32(nds.slice(8,192)))throw new Error('Calculator progress data is invalid. Nothing was changed.');}
      let extra=officialSave(currentExtra?currentExtra[1]:null,currentProgress?currentProgress[1]:null,25,0);const writes=[];
      let resetProgress=currentProgress?currentProgress[1].slice():null;
      for(const item of items){
        const slot=item.slot-1,stars=Math.max(0,Math.min(255,Number(item.officialStars)||0)),bit=(1<<slot)>>>0;
        if(slot<3)extra=officialSave(extra,null,slot,stars);
        writes.push({name:slotName(item.slot),data:item.bytes});
        if(slot>=3){extra[16+(slot-3)*11]=0;const mask=rd32(extra,16+(26-3)*11+9);wr32(extra,16+(26-3)*11+9,stars?(mask|bit)>>>0:(mask&~bit)>>>0);extra[16+(26-3)*11+13+slot]=stars;}
        if(resetProgress&&slot<3){const stride=resetProgress[8]===1?12:11,off=12+(Number(resetProgress[9])+slot)*stride;if(off>=192)throw new Error('Progress slot '+item.slot+' is not writable.');resetProgress[off]=0;}
      }
      wr32(extra,4,ndCrc32(extra.slice(8)));writes.push({name:'numdash.ndc',data:extra});
      if(resetProgress){wr32(resetProgress,4,ndCrc32(resetProgress.slice(8,192)));writes.push({name:'numdash.nds',data:resetProgress});}
      const result=S.put(snapshot.list,[{id:'numdash-batch-level-transfer',write:writes}]);
      if(result.failed.length)throw new Error(result.failed[0].why==='room'?'Not enough free calculator storage for this batch.':'The calculator rejected the batch transfer ('+result.failed[0].why+').');
      await calc.change(snapshot.list,result.after);await refresh();status('Installed '+items.length+' levels in one calculator transfer.');return true;
    }finally{busy=false;controls();}
  }
  window.numdashBatchReadSlots=batchReadSlots;
  window.numdashBatchWriteLevels=batchWriteLevels;


  async function readCalculatorProgress() {
    if (!isConnected() || busy) throw new Error('Connect your NumWorks calculator or choose Use Port first.');
    busy = true; controls();
    try {
      if (!virtualMode) { snapshot = await calc.files(); if (!snapshot.files) throw new Error("The calculator's file list could not be read safely."); }
      const saved = currentFiles();
      const slot = Number($('usbSlot').value) || 1;
      const levelName = slotName(slot);
      const levelEntry = [...saved].find(([fileName]) => fileName.toLowerCase() === levelName.toLowerCase());
      if (!levelEntry || !levelEntry[1] || !levelEntry[1].length)
        throw new Error('Calculator slot ' + slot + ' does not contain a NumDash custom level.');
      const levelBytes = levelEntry[1].slice();
      const meta = decodeNDL(levelBytes);
      const progressEntry = [...saved].find(([fileName]) => fileName.toLowerCase() === 'numdash.nds');
      if (!progressEntry) throw new Error('The calculator does not contain numdash.nds progress data.');
      const nds = progressEntry[1];
      if (!nds || nds.length < 192 || new TextDecoder().decode(nds.slice(0,4)) !== 'NDS1' ||
          (nds[8] !== 1 && nds[8] !== 2) || rd32(nds,4) !== ndCrc32(nds.slice(8,192)))
        throw new Error('The calculator Normal Mode progress file is missing, unsupported, or has an invalid checksum.');
      const index = slot - 1;
      let percent = 0;
      if (index < 3) {
        const stride = nds[8] === 1 ? 12 : 11;
        const offset = 12 + (Number(nds[9]) + index) * stride;
        if (offset >= 192) throw new Error('The selected slot has no readable Normal Mode progress entry.');
        percent = nds[offset];
      } else {
        const extraEntry = [...saved].find(([fileName]) => fileName.toLowerCase() === 'numdash.ndc');
        if (!extraEntry) throw new Error('The calculator is missing numdash.ndc, which stores progress for slots 4–26.');
        const ndc = extraEntry[1], magic = new TextDecoder().decode(ndc.slice(0,4));
        const versions = {NDC1:{version:1,size:40,slots:5,offset:12},NDC2:{version:2,size:67,slots:8,offset:12},
          NDC3:{version:3,size:71,slots:8,offset:16},NDC4:{version:4,size:82,slots:8,offset:16},
          NDC5:{version:5,size:183,slots:16,offset:16},NDC6:{version:6,size:309,slots:26,offset:16},NDC7:{version:7,size:2935,slots:26,offset:16}};
        const v = versions[magic];
        if (!v || ndc.length < v.size || ndc[8] !== v.version || rd32(ndc,4) !== ndCrc32(ndc.slice(8,v.size)))
          throw new Error('The calculator extra progress file is not a recognized, valid version.');
        if (index >= v.slots) throw new Error('This calculator save version does not contain progress for slot ' + slot + '.');
        percent = ndc[v.offset + (index - 3) * 11];
      }
      if (!Number.isInteger(percent) || percent < 0 || percent > 100)
        throw new Error('The selected slot has invalid Normal Mode progress data.');
      return {slot, percent, bytes:levelBytes, meta, source:virtualMode?'port':'calculator'};
    } finally { busy = false; controls(); }
  }
  window.numdashReadCalculatorProgress = readCalculatorProgress;
  function ndCrc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0); }
    return (c ^ 0xffffffff) >>> 0;
  }
  const rd16 = (a, p) => a[p] | (a[p + 1] << 8);
  const rd32 = (a, p) => (a[p] | (a[p + 1] << 8) | (a[p + 2] << 16) | (a[p + 3] << 24)) >>> 0;
  const wr16 = (a, p, v) => { a[p] = v & 255; a[p + 1] = (v >>> 8) & 255; };
  const wr32 = (a, p, v) => { a[p] = v & 255; a[p + 1] = (v >>> 8) & 255; a[p + 2] = (v >>> 16) & 255; a[p + 3] = (v >>> 24) & 255; };
  function officialSave(existing, progress, slot, stars) {
    // NDC7 adds per-slot best-progress history after the NDC6 fields.
    // Keep the complete record when it is already NDC7; migrate older records
    // without discarding their existing slot statistics or rating metadata.
    const tail = 16 + (26 - 3) * 11;
    const legacySize = tail + 40;
    const size = legacySize + 26 * 101;
    const out = new Uint8Array(size);
    const versions = {
      NDC1:{version:1,size:40,offset:12,slots:5,practice:false},
      NDC2:{version:2,size:67,offset:12,slots:8,practice:false},
      NDC3:{version:3,size:71,offset:16,slots:8,practice:true},
      NDC4:{version:4,size:82,offset:16,slots:8,practice:true},
      NDC5:{version:5,size:183,offset:16,slots:16,practice:true},
      NDC6:{version:6,size:legacySize,offset:16,slots:26,practice:true},
      NDC7:{version:7,size,offset:16,slots:26,practice:true}
    };
    let magic = '';
    if (existing) {
      magic = new TextDecoder().decode(existing.slice(0,4));
      const v = versions[magic];
      if (!v || existing.length < v.size || existing[8] !== v.version ||
          rd32(existing,4) !== ndCrc32(existing.slice(8,v.size))) {
        const gotMagic = magic || '(missing)';
        const gotVersion = existing.length > 8 ? existing[8] : '(missing)';
        const expected = v ? v.size : 'a supported version';
        throw new Error('The calculator’s numdash.ndc file failed validation (format '+gotMagic+', version '+gotVersion+', '+existing.length+' bytes; expected '+expected+'). No save data was changed.');
      }
      if (magic === 'NDC7') {
        out.set(existing.slice(0,size));
      } else {
        out.set(new TextEncoder().encode('NDC7'),0);
        out[8] = 7;
        if (v.practice) wr32(out,12,rd32(existing,12));
        let src=v.offset,dst=16;
        for(let i=3;i<v.slots;i++,src+=11,dst+=11) out.set(existing.slice(src,src+11),dst);
        if(magic==='NDC4'){
          const old=existing.slice(71,82);
          wr32(out,tail+4,old[0]);out[tail+8]=old[1];wr32(out,tail+9,old[2]);
          out.set(old.slice(3,11),tail+13);
        } else if(magic==='NDC5'){
          const old=existing.slice(16+(16-3)*11,16+(16-3)*11+24);
          wr32(out,tail,rd16(old,0));wr32(out,tail+4,rd16(old,2));out[tail+8]=old[4];
          wr32(out,tail+9,rd16(old,5));out.set(old.slice(7,23),tail+13);out[tail+39]=old[23];
        } else if(magic==='NDC6') {
          out.set(existing.slice(16,legacySize),16);
        }
      }
    } else {
      out.set(new TextEncoder().encode('NDC7'),0);
      out[8] = 7;
    }
    if ((!existing || !['NDC5','NDC6','NDC7'].includes(magic)) &&
        progress && progress.length >= 192 && new TextDecoder().decode(progress.slice(0,4)) === 'NDS1' &&
        rd32(progress,4) === ndCrc32(progress.slice(8,192))) wr32(out,tail,progress[189]);
    const mask=rd32(out,tail+9),bit=(1<<slot)>>>0;
    if(stars>0){wr32(out,tail+9,(mask|bit)>>>0);out[tail+13+slot]=Math.max(0,Math.min(255,Number(stars)||0));}
    else{wr32(out,tail+9,(mask&~bit)>>>0);out[tail+13+slot]=0;}
    wr32(out,4,ndCrc32(out.slice(8)));
    return out;
  }
  async function installTopTen(levels) {
    if(!isConnected()||busy)throw new Error('Connect your NumWorks calculator or choose Use Port first.');
    if(!Array.isArray(levels)||levels.length>10)throw new Error('The Top 10 can contain at most ten published levels.');
    busy=true;controls();status('Preparing '+levels.length+' list level'+(levels.length===1?'':'s')+' and clearing unused Top 10 slots…');
    try{
      if(!virtualMode){snapshot=await calc.files();if(!snapshot.files)throw new Error("The calculator's Epsilon file list could not be read safely.");}
      const saved=currentFiles();
      const currentExtra=[...saved].find(([n])=>n.toLowerCase()==='numdash.ndc');
      const currentProgress=[...saved].find(([n])=>n.toLowerCase()==='numdash.nds');
      if(currentProgress){
        const nds=currentProgress[1];
        if(!nds||nds.length<192||new TextDecoder().decode(nds.slice(0,4))!=='NDS1'||
           (nds[8]!==1&&nds[8]!==2)||rd32(nds,4)!==ndCrc32(nds.slice(8,192)))
          throw new Error('The calculator Normal Mode progress file is invalid. The Top 10 was not installed.');
      }
      for(let i=0;i<levels.length;i++){
        const bytes=levels[i]?.bytes;
        if(!(bytes instanceof Uint8Array))throw new Error('List place '+(i+1)+' has no level bytes. Nothing was written.');
        try{decodeNDL(bytes);}catch(error){throw new Error('List place '+(i+1)+' is invalid: '+error.message+' Nothing was written.');}
      }
      const extra=officialSave(currentExtra?currentExtra[1]:null,currentProgress?currentProgress[1]:null,25,0);
      const tail=16+(26-3)*11;
      const writes=[];
      for(let i=0;i<10;i++){
        const slot=16+i,stat=16+(slot-3)*11,bit=(1<<slot)>>>0;
        extra.fill(0,stat,stat+11);
        wr32(extra,tail+9,(rd32(extra,tail+9)&~bit)>>>0);
        extra[tail+13+slot]=0;
        if(i<levels.length){
          const item=levels[i],bytes=item.bytes;
          const stars=Math.max(0,Math.min(255,Number(item.officialStars)||0));
          if(stars){wr32(extra,tail+9,(rd32(extra,tail+9)|bit)>>>0);extra[tail+13+slot]=stars;}
          writes.push({name:slotName(slot+1),data:bytes});
        }
      }
      wr32(extra,4,ndCrc32(extra.slice(8)));
      writes.push({name:'numdash.ndc',data:extra});
      const oldTopTen=[...saved.keys()].filter(name=>/^numdash(?:1[7-9]|2[0-6])\.ndl$/i.test(name));
      if (virtualMode) {
        oldTopTen.forEach(name => saved.delete(name));
        writes.forEach(item => saved.set(item.name, item.data));
        await commitVirtualFiles(saved);
      } else {
        const result=S.put(snapshot.list,[{
          id:'numdash-calclist-top10',
          remove:oldTopTen,
          forget:name=>/^numdash(?:1[7-9]|2[0-6])\.ndl$/i.test(name),
          write:writes
        }]);
        if(result.failed.length)throw new Error(result.failed[0].why==='room'
          ?'The calculator does not have enough free storage for this list. No files were changed.'
          :'The calculator rejected this Top 10 transfer ('+result.failed[0].why+').');
        await calc.change(snapshot.list,result.after);
      }
      await refresh();
      const blank=10-levels.length;
      status('Downloaded '+levels.length+' level'+(levels.length===1?'':'s')+' to NumDash Page 3'+(blank?'; '+blank+' unused slot'+(blank===1?' is':'s are')+' blank.':' with all ten slots filled.')+' Your first 16 My Levels slots were left unchanged.');
    }finally{busy=false;controls();}
  }
  window.numdashInstallTopTen=installTopTen;
  window.numdashUpdateTransferControls=controls;

  async function downloadToCalculator(recordOverride) {
    // A DOM click event must never be mistaken for an explicit level record.
    if (typeof Event !== 'undefined' && recordOverride instanceof Event) recordOverride = null;
    if (!isConnected() || busy) { status('Connect the calculator (or choose USE PORT) before downloading a level.'); return false; }
    const record = recordOverride || (window.numdashGetSelectedLibraryRecord && window.numdashGetSelectedLibraryRecord()) || window.numdashSelectedRecord;
    if (!record) { status('Select a level in My Browser Library first.'); return false; }
    // Library records normally hold Uint8Array bytes. Accept equivalent byte
    // containers too, because records restored from browser storage or supplied
    // by cloud moderation may cross a realm/serialization boundary.
    let recordBytes = record.bytes;
    if (!(recordBytes instanceof Uint8Array)) {
      if (ArrayBuffer.isView(recordBytes)) {
        recordBytes = new Uint8Array(recordBytes.buffer, recordBytes.byteOffset, recordBytes.byteLength);
      } else if (recordBytes instanceof ArrayBuffer) {
        recordBytes = new Uint8Array(recordBytes);
      } else if (Array.isArray(recordBytes)) {
        recordBytes = Uint8Array.from(recordBytes);
      }
    }
    if (!(recordBytes instanceof Uint8Array) || !recordBytes.length) {
      const kind = record.bytes == null ? 'missing' : Object.prototype.toString.call(record.bytes);
      status('The selected Library entry has no usable level bytes (' + kind + '). Its displayed object count is metadata, not proof that the file data is available. Re-import or re-add the .ndl file.');
      return false;
    }
    try { decodeNDL(recordBytes); }
    catch (error) { status('The selected Library file failed NDL validation: ' + (error.message || error) + '. Its stored bytes do not match the displayed object count.'); return false; }
    const slot = Number($('usbSlot').value) || 1, name = slotName(slot);
    // Refresh first, then check the expanded save list: NumDash levels can be
    // stored inside numplay_saves.py rather than as standalone calculator files.
    try {
      if (!virtualMode) { snapshot = await calc.files(); if (!snapshot.files) throw new Error("The calculator's Epsilon file list could not be read safely."); }
      const occupied = [...currentFiles().keys()]
        .some(fileName => fileName.toLowerCase() === name.toLowerCase());
      if (occupied && !confirm('Slot ' + slot + ' already contains a level. Overwrite it with “' + record.name + '”? Choose Cancel to leave the existing level untouched.')) {
        status('Download cancelled. The level in calculator slot ' + slot + ' was left unchanged.');
        return false;
      }
    } catch (e) {
      status('Could not check calculator slot ' + slot + ': ' + e.message + ' Nothing was changed.');
      return false;
    }
    busy = true; controls();
    try {
      if (!virtualMode) { snapshot = await calc.files(); if (!snapshot.files) throw new Error("The calculator's Epsilon file list could not be read safely."); }
      const saved = currentFiles();
      const currentExtra = [...saved].find(([fileName]) => fileName.toLowerCase() === 'numdash.ndc');
      const currentProgress = [...saved].find(([fileName]) => fileName.toLowerCase() === 'numdash.nds');
      const trustedStars = record.cloudOfficial ? Math.max(0,Math.min(255,Number(record.cloudOfficialStars)||0)) : 0;
      // A level overwrite must also clear that slot's saved Normal Mode
      // percentage. Otherwise progress earned on the previous level would
      // incorrectly carry over to the newly installed level.
      let resetProgress = null;
      if (currentProgress) {
        const oldProgress = currentProgress[1];
        if (!oldProgress || oldProgress.length < 192 ||
            new TextDecoder().decode(oldProgress.slice(0,4)) !== 'NDS1' ||
            (oldProgress[8] !== 1 && oldProgress[8] !== 2) ||
            rd32(oldProgress,4) !== ndCrc32(oldProgress.slice(8,192)))
          throw new Error('The calculator Normal Mode progress file is invalid. The level was not overwritten.');
        resetProgress = oldProgress.slice();
        if (slot <= 3) {
          const stride = resetProgress[8] === 1 ? 12 : 11;
          const progressOffset = 12 + (Number(resetProgress[9]) + slot - 1) * stride;
          if (progressOffset >= 192)
            throw new Error('The selected slot has no writable Normal Mode progress entry. The level was not overwritten.');
          resetProgress[progressOffset] = 0;
          wr32(resetProgress,4,ndCrc32(resetProgress.slice(8,192)));
        }
      }
      const extra = officialSave(currentExtra ? currentExtra[1] : null, currentProgress ? currentProgress[1] : null, slot-1, trustedStars);
      if (slot >= 4) {
        // NDC5 stores slots 4–16 at 11-byte records beginning at byte 16.
        // officialSave upgrades older NDC versions before we clear the slot.
        extra[16 + (slot - 4) * 11] = 0;
        wr32(extra,4,ndCrc32(extra.slice(8)));
      }
      const writes = [
        { name, data: recordBytes },
        { name: 'numdash.ndc', data: extra }
      ];
      if (resetProgress) writes.push({ name: 'numdash.nds', data: resetProgress });
      if (virtualMode) {
        writes.forEach(item => saved.set(item.name, item.data));
        await commitVirtualFiles(saved, name, recordBytes);
        await refresh();
      } else {
        const result = S.put(snapshot.list, [{
          id: 'numdash-level-and-rating',
          // NumPlay can retain custom-level bytes inside numplay_saves.py.
          // If that older embedded copy remains active, the calculator's
          // platform_save_read() may load it instead of this newly written
          // standalone .ndl file. Invalidate the embedded copy atomically
          // with the replacement so the game can only read the new slot data.
          forget: fileName => fileName.toLowerCase() === name.toLowerCase(),
          write: writes
        }]);
        if (result.failed.length) throw new Error(result.failed[0].why === 'room'
          ? 'The calculator does not have enough free storage for the level and rating data.'
          : 'The calculator file list rejected this transfer (' + result.failed[0].why + ').');
        await calc.change(snapshot.list, result.after);
        // A resolved WebUSB change call is not sufficient evidence that NumDash
        // received the file. Re-read the calculator's file list and compare the
        // exact slot bytes before displaying a success message.
        snapshot = await calc.files();
        if (!snapshot.files) throw new Error("The calculator's file list could not be read back to verify the transfer.");
        const readBack = S.saves(snapshot.files).get(name);
        if (!(readBack instanceof Uint8Array) || readBack.length !== recordBytes.length ||
            readBack.some((byte, index) => byte !== recordBytes[index])) {
          throw new Error('The calculator did not retain the complete level in slot ' + slot + '. The transfer could not be verified.');
        }
        decodeNDL(readBack);
      }
      status('Downloaded “' + record.name + '” to calculator slot ' + slot +
        (trustedStars ? ' with its official ' + trustedStars + '-star Gold rating.' : ' with no official Gold rating.'));
      return true;
    } catch (e) { status('Download failed: ' + e.message); return false; }
    finally { busy = false; controls(); }
  }
  window.numdashDownloadPendingBytes = (name, bytes) => downloadToCalculator({name,bytes,officialStars:0,cloudOfficial:false});
  $('usbSlot').innerHTML = [
    ...Array.from({length:16}, (_,i) =>
      '<option value="' + (i+1) + '">MY LEVEL ' + (i+1) + '</option>'),
    ...Array.from({length:10}, (_,i) =>
      '<option value="' + (i+17) + '">CL' + (i+1) + '</option>'),
    ...Array.from({length:10}, (_,i) =>
      '<option value="' + (i+27) + '">ICL' + (i+1) + '</option>')
  ].join('');
  $('usbConnect').addEventListener('click', connect);
  if ($('usbUsePort')) $('usbUsePort').addEventListener('click', virtualConnect);
  document.querySelectorAll('[data-use-port]').forEach(b=>b.addEventListener('click',virtualConnect));
  $('usbDisconnect').addEventListener('click', disconnect);
  document.querySelectorAll('[data-usb-connect]').forEach(b=>b.addEventListener('click',connect));
  document.querySelectorAll('[data-usb-disconnect]').forEach(b=>b.addEventListener('click',disconnect));
  $('usbUpload').addEventListener('click', uploadFromCalculator);
  $('usbDownload').addEventListener('click', event => { event.preventDefault(); void downloadToCalculator(); });
  if (navigator.usb && navigator.usb.addEventListener) {
    navigator.usb.addEventListener('disconnect', e => {
      if (!calc || e.device !== calc.device) return;
      calc.lost(); calc.close().catch(() => {});
      calc = null; snapshot = null; busy = false;
      status('Calculator unplugged.'); controls();
    });
  }
  const previous = window.numdashCloudSelectChanged;
  window.numdashCloudSelectChanged = (...args) => { if (previous) previous(...args); controls(); };
  controls();
})();
