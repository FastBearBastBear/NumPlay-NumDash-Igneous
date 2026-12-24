/* NumDash Level Hub: move one custom-level record over NumWorks' existing WebUSB/DFU interface.
 * The calculator remains in NumDash; Epsilon exposes its app files while the game is running.
 */
(() => {
  const $ = id => document.getElementById(id);
  const S = window.npSaves, U = window.npUsb;
  let calc = null, snapshot = null, busy = false;
  const slotName = n => 'numdash' + n + '.ndl';
  function status(message) { $('usbStatus').textContent = message; }
  function controls() {
    const connected = !!calc && !!snapshot && !busy;
    $('usbConnect').disabled = busy || !!calc;
    $('usbSlot').disabled = busy;
    $('usbUpload').disabled = !connected;
    $('usbDownload').disabled = !connected || !window.numdashSelectedRecord;
    if ($('usbExportGD')) $('usbExportGD').disabled = !connected;
    $('usbDisconnect').disabled = busy || !calc;
  }
  async function refresh() {
    snapshot = await calc.files();
    if (!snapshot.files) throw new Error("The calculator's Epsilon file list could not be read safely.");
    status('Connected: ' + (calc.model || 'NumWorks') + (calc.software ? ' · Epsilon ' + calc.software : '') + '. Choose a slot.');
  }
  async function connect() {
    if (busy || calc) return;
    if (!window.isSecureContext || !navigator.usb) {
      status('USB needs a secure browser page with WebUSB support. Open this page in Chrome or Edge on a computer.');
      return;
    }
    busy = true; controls(); status('Choose your NumWorks calculator in the browser prompt…');
    try { calc = await U.ask(navigator.usb); await refresh(); }
    catch (e) {
      if (calc) { try { await calc.close(); } catch (_) {} }
      calc = null; snapshot = null; status(e.message || 'Could not connect to the calculator.');
    } finally { busy = false; controls(); }
  }
  async function disconnect() {
    if (!calc || busy) return;
    busy = true; controls();
    const old = calc; calc = null; snapshot = null;
    try { await old.close(); status('Calculator disconnected.'); }
    catch (e) { status('Disconnected. ' + e.message); }
    finally { busy = false; controls(); }
  }
  async function uploadFromCalculator() {
    if (!calc || !snapshot || busy) return;
    busy = true; controls();
    try {
      // Read the file list again at upload time. The calculator may have saved the
      // selected slot after the USB connection was first opened.
      snapshot = await calc.files();
      if (!snapshot.files) throw new Error("The calculator's file list could not be read safely.");
      const name = slotName(Number($('usbSlot').value) || 1);
      // NumPlay stores game saves as lines in numplay_saves.py, not necessarily as
      // separate Epsilon files. S.saves() expands both standalone files and script copies.
      const saved = S.saves(snapshot.files);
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
    if (!calc || !snapshot || busy) throw new Error('Connect your NumWorks calculator first.');
    busy = true; controls();
    try {
      snapshot = await calc.files();
      if (!snapshot.files) throw new Error("The calculator's file list could not be read safely.");
      const slot = Number($('usbSlot').value) || 1;
      const name = slotName(slot);
      const saved = S.saves(snapshot.files);
      const entry = [...saved].find(([fileName]) => fileName.toLowerCase() === name.toLowerCase());
      if (!entry || !entry[1] || !entry[1].length)
        throw new Error('Calculator slot ' + slot + ' does not contain a NumDash custom level.');
      const bytes = entry[1].slice();
      const meta = decodeNDL(bytes);
      return {bytes, meta, slot};
    } finally { busy = false; controls(); }
  }
  window.numdashReadCalculatorLevel = readCalculatorLevel;

  async function readCalculatorProgress() {
    if (!calc || !snapshot || busy) throw new Error('Connect your NumWorks calculator first.');
    busy = true; controls();
    try {
      snapshot = await calc.files();
      if (!snapshot.files) throw new Error("The calculator's file list could not be read safely.");
      const saved = S.saves(snapshot.files);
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
        if (!extraEntry) throw new Error('The calculator is missing numdash.ndc, which stores progress for slots 4–16.');
        const ndc = extraEntry[1], magic = new TextDecoder().decode(ndc.slice(0,4));
        const versions = {NDC1:{version:1,size:40,slots:5,offset:12},NDC2:{version:2,size:67,slots:8,offset:12},
          NDC3:{version:3,size:71,slots:8,offset:16},NDC4:{version:4,size:82,slots:8,offset:16},
          NDC5:{version:5,size:183,slots:16,offset:16}};
        const v = versions[magic];
        if (!v || ndc.length < v.size || ndc[8] !== v.version || rd32(ndc,4) !== ndCrc32(ndc.slice(8,v.size)))
          throw new Error('The calculator extra progress file is not a recognized, valid version.');
        if (index >= v.slots) throw new Error('This calculator save version does not contain progress for slot ' + slot + '.');
        percent = ndc[v.offset + (index - 3) * 11];
      }
      if (!Number.isInteger(percent) || percent < 0 || percent > 100)
        throw new Error('The selected slot has invalid Normal Mode progress data.');
      return {slot, percent, bytes:levelBytes, meta};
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
    const size = 16 + (16 - 3) * 11 + 24, tail = 16 + (16 - 3) * 11;
    let out = new Uint8Array(size);
    if (existing) {
      const magic = new TextDecoder().decode(existing.slice(0, 4));
      const versions = {NDC1:{version:1,size:40,offset:12,slots:5,practice:false},NDC2:{version:2,size:67,offset:12,slots:8,practice:false},NDC3:{version:3,size:71,offset:16,slots:8,practice:true},NDC4:{version:4,size:82,offset:16,slots:8,practice:true},NDC5:{version:5,size:size,offset:16,slots:16,practice:true}};
      const v = versions[magic];
      if (!v || existing.length < v.size || existing[8] !== v.version || rd32(existing,4) !== ndCrc32(existing.slice(8,v.size)))
        throw new Error('The calculator’s numdash.ndc progress file is not a recognized, valid version. No save data was changed.');
      if (magic === 'NDC5') out.set(existing.slice(0,size));
      else {
        out.set(new TextEncoder().encode('NDC5'),0); out[8]=5;
        if (v.practice) wr32(out,12,rd32(existing,12));
        let src=v.offset, dst=16;
        for (let i=3;i<v.slots;i++,src+=11,dst+=11) out.set(existing.slice(src,src+11),dst);
        if (magic === 'NDC4') {
          const old=existing.slice(71,82);
          const q=tail;
          wr16(out,q+2,old[0]); out[q+4]=old[1]; wr16(out,q+5,old[2]);
          out.set(old.slice(3,11),q+7);
        }
      }
    } else {
      out.set(new TextEncoder().encode('NDC5'),0); out[8]=5;
    }
    // Older NDC formats (and a first-time NDC file) keep the Silver claim
    // bitmap in numdash.nds. Carry its low eight bits into the NDC5 extension
    // before the game reads NDC5, or the upgrade would clear those claims.
    if ((!existing || !['NDC5'].includes(new TextDecoder().decode(existing.slice(0,4)))) &&
        progress && progress.length >= 192 &&
        new TextDecoder().decode(progress.slice(0,4)) === 'NDS1' &&
        rd32(progress,4) === ndCrc32(progress.slice(8,192))) {
      wr16(out,tail,progress[189]);
    }
    const mask=rd16(out,tail+5), bit=1<<slot;
    if (stars > 0) { wr16(out,tail+5,mask|bit); out[tail+7+slot]=stars; }
    else { wr16(out,tail+5,mask&~bit); out[tail+7+slot]=0; }
    wr32(out,4,ndCrc32(out.slice(8)));
    return out;
  }
  async function downloadToCalculator() {
    if (!calc || !snapshot || busy) return;
    const record = window.numdashSelectedRecord;
    if (!record) { status('Select a level in My Browser Library first.'); return; }
    const slot = Number($('usbSlot').value) || 1, name = slotName(slot);
    // Refresh first, then check the expanded save list: NumDash levels can be
    // stored inside numplay_saves.py rather than as standalone calculator files.
    try {
      snapshot = await calc.files();
      if (!snapshot.files) throw new Error("The calculator's Epsilon file list could not be read safely.");
      const occupied = [...S.saves(snapshot.files).keys()]
        .some(fileName => fileName.toLowerCase() === name.toLowerCase());
      if (occupied && !confirm('Slot ' + slot + ' already contains a level. Overwrite it with “' + record.name + '”? Choose Cancel to leave the existing level untouched.')) {
        status('Download cancelled. The level in calculator slot ' + slot + ' was left unchanged.');
        return;
      }
    } catch (e) {
      status('Could not check calculator slot ' + slot + ': ' + e.message + ' Nothing was changed.');
      return;
    }
    busy = true; controls();
    try {
      snapshot = await calc.files();
      if (!snapshot.files) throw new Error("The calculator's Epsilon file list could not be read safely.");
      const saved = S.saves(snapshot.files);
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
        { name, data: record.bytes },
        { name: 'numdash.ndc', data: extra }
      ];
      if (resetProgress) writes.push({ name: 'numdash.nds', data: resetProgress });
      const result = S.put(snapshot.list, [{ id: 'numdash-level-and-rating', write: writes }]);
      if (result.failed.length) throw new Error(result.failed[0].why === 'room'
        ? 'The calculator does not have enough free storage for the level and rating data.'
        : 'The calculator file list rejected this transfer (' + result.failed[0].why + ').');
      await calc.change(snapshot.list, result.after);
      await refresh();
      status('Downloaded “' + record.name + '” to calculator slot ' + slot +
        (trustedStars ? ' with its official ' + trustedStars + '-star Gold rating.' : ' with no official Gold rating.'));
    } catch (e) { status('Download failed: ' + e.message); }
    finally { busy = false; controls(); }
  }
  $('usbSlot').innerHTML = Array.from({length:16}, (_,i) =>
    '<option value="' + (i+1) + '">SLOT ' + (i+1) + '</option>').join('');
  $('usbConnect').addEventListener('click', connect);
  $('usbDisconnect').addEventListener('click', disconnect);
  $('usbUpload').addEventListener('click', uploadFromCalculator);
  $('usbDownload').addEventListener('click', downloadToCalculator);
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
