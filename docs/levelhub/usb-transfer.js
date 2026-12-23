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
  async function downloadToCalculator() {
    if (!calc || !snapshot || busy) return;
    const record = window.numdashSelectedRecord;
    if (!record) { status('Select a level in My Browser Library first.'); return; }
    const slot = Number($('usbSlot').value) || 1, name = slotName(slot);
    if (snapshot.files.some(f => f.name === name) &&
        !confirm('Replace the level currently stored in calculator slot ' + slot + '?')) return;
    busy = true; controls();
    try {
      const result = S.put(snapshot.list, [{ id: 'numdash-level', write: [{ name, data: record.bytes }] }]);
      if (result.failed.length) throw new Error(result.failed[0].why === 'room'
        ? 'The calculator does not have enough free storage for this level.'
        : 'The calculator file list rejected this level (' + result.failed[0].why + ').');
      await calc.change(snapshot.list, result.after);
      await refresh();
      status('Downloaded “' + record.name + '” to calculator slot ' + slot + '.');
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
