/* NumDash <-> Geometry Dash .gdlvl conversion.
 * Static BG/G1 RGB pairs are taken from the RGB-complete NumDash conversion chart.
 * Animated sequence order and speed intervals follow its Animated Transitions sheet.
 */
(() => {
  const $ = id => document.getElementById(id);
  const COLORS = [[40,62,255,0,19,200],[255,4,181,226,0,138],[6,255,0,7,163,0],[255,40,79,255,0,51],[40,125,255,0,102,255],[213,0,238,157,0,163],[149,26,255,112,0,200],[117,247,0,49,144,0],[102,0,99,191,0,255],[255,128,0,165,70,0],[235,235,235,145,145,145],[0,0,0,42,42,42],[120,72,40,72,42,24],[128,0,32,72,0,18],[0,128,128,0,72,72],[112,116,126,55,58,68],[255,210,0,175,135,0],[105,190,255,40,105,170],[190,140,0,105,75,0],[190,35,75,100,15,40],[75,55,160,35,25,85],[220,35,35,110,12,15],[105,65,190,45,25,95],[90,210,165,35,115,85],[230,155,25,125,75,8],[190,195,205,95,100,110],[65,70,82,28,30,38],[220,35,190,105,12,92],[235,70,25,115,30,8],[135,190,25,65,105,8],[225,25,45,115,8,20],[242,142,12,130,70,4],[195,200,12,90,110,4],[104,119,255,76,89,216],[255,79,203,234,76,173],[80,255,76,81,190,76],[255,104,131,255,76,112],[104,164,255,76,147,255],[225,76,243,186,76,190],[180,94,255,154,76,216],[158,249,76,110,177,76],[147,76,145,210,76,255],[255,166,76,192,125,76],[241,241,241,178,178,178],[76,76,76,105,105,105],[160,126,104,126,105,93],[166,76,98,126,76,89],[76,166,166,76,126,126],[154,157,164,115,117,124],[255,223,76,199,171,76],[150,209,255,104,150,195],[209,174,76,150,129,76],[209,101,129,146,87,104],[129,115,188,101,94,136],[230,101,101,153,84,87],[150,122,209,108,94,143],[139,223,192,101,157,136],[237,185,94,164,129,82],[209,213,220,143,146,153],[122,125,133,96,97,103],[230,101,209,150,84,140],[241,125,94,157,97,82],[171,209,94,122,150,82],[234,94,108,157,82,90],[245,175,84,167,125,79],[213,216,84,139,153,79],[28,43,178,0,13,140],[178,2,126,158,0,96],[4,178,0,4,114,0],[178,28,55,178,0,35],[28,87,178,0,71,178],[149,0,166,109,0,114],[104,18,178,78,0,140],[81,172,0,34,100,0],[71,0,69,133,0,178],[178,89,0,115,49,0],[164,164,164,101,101,101],[0,0,0,29,29,29],[84,50,28,50,29,16],[89,0,22,50,0,12],[0,89,89,0,50,50],[78,81,88,38,40,47],[178,147,0,122,94,0],[73,133,178,28,73,119],[133,98,0,73,52,0],[133,24,52,70,10,28],[52,38,112,24,17,59],[154,24,24,77,8,10],[73,45,133,31,17,66],[63,147,115,24,80,59],[161,108,17,87,52,5],[133,136,143,66,70,77],[45,49,57,19,21,26],[154,24,133,73,8,64],[164,49,17,80,21,5],[94,133,17,45,73,5],[157,17,31,80,5,14],[169,99,8,91,49,2],[136,140,8,63,77,2]];
  const OBJ_GD = [0,1,2,3,4,6,7,5,73,40,62,65,66,68,8,39,103,9,15,16,17,18,19,20,21,41,110,54,35,67,140,36,141,84,10,11,12,13,1329,47,111,101,99,91,92,93,94,95,96,69,70,72,75,116,117,118,119,120,121,122,161,162,163,164,165,166,167,169,170,171,191,193,198,199,61,177,178,179,144,145,146,88,89,98,183,184,185,186,187,85,86,87,137,138,139,154,180,181,182,106,107,48,49,129,130,131,50,51,53,132,150,151,152,153,190,157,158,159,113,114,0,503,1011,1292,1291,504,1012,505,1273,1274,467,468,469,470,471,472,473,474,475,662,663,664,1202,1208,1210,665,666,652,687,688,1014,1016,1162,1163,1164,1165,1167,1168,1170,1171,1173,1174,1176,1186,1322,1187,1188,1189,1190,1325,1191,1194,916,917,211,506,507,508,509,510,511,512,578,579,583,584,624,628,980,981,983,986,869,870,871,872,1266,1267,867,880,881,882,883,884,891,893,853,857,859,807,808,809,810,811,812,813,814,815,817,820,823,824,827,830,1079,1080,1081,738,668,669,671,672,421,446,447,667,989,991,720,368,422,768,719,721,990,992,216,218,458,459,205,147,1228,1050,1052,419,420,767,1054,494,149,1002,1003,1004,1005,1019,1020,997,998,999,1000,1058,1059,1055,1056,1057,920,921,923,924,675,676,677,397,398,918,200,201,202,203,660,745,286,287,747,1022,1275,1276,2467,2466,3092,2465,2468,2596,4318,4372,4368,2538,2310,2255,2312,2360,2361,4187,4322,2481,2417,2620,1602,2101,2103,2104,2118,2119,2123,2124,2125,2143,2171,2172,2222,2372,2373,2374,2375,2407,2414,2452,2469,2488,2489,2498,2499,2501,2506,2507,2529,2530,2536,2537,2542,2546,2551,2554,2570,2578,2579,2600,2601,2602,2603,2604,2632,2646,2694,3458,3576,3577,3578,4000,4082,4231,4233,4269,4300,4384,2083,1888,1886,1887,1762,1759,1269,1009,1013,1743,1744,955,661,1903,1910,392,498,1327,2012,1619,1583,2032,3000,2888,1856,1519,1936,2042,2864,2027,1752,460,1753,1600,1601,1603,942,1331,1933,1704,1751,3004,1333,1332,1594,2902,4401,2069,3645,1816,1829,1859,1755,2866,1813,919,1730,1731,217,678,679,680,188,1154,1203,1204,1209,1205,1343,1338,1758,1745,1748,45,46,914,133,222,223,406,414,906,1048,693,873,874,885,1062,1159,1160,1161,1328,976,952,974,975,905,1045,1293,1090,1082,1083,1084,1085,1086,1091,1093,1099,1100,1101,1102,1103,1104,1107,1112,1114,1116,1117,1118,841,843,846,847,848,97,115,499,1764,1765,734];
  const GD_ND = Object.create(null);
  OBJ_GD.forEach((gd, type) => { if (gd > 0 && GD_ND[gd] === undefined) GD_ND[gd] = type; });
  // Both editors use 30-unit cells. Keep the conversion explicit so
  // coordinates remain correct if either game's grid spacing ever changes.
  // Both coordinate systems share the same origin and cell-center offset.
  const GD_GRID_UNITS = 30, NUMDASH_GRID_UNITS = 30;
  const gdToNumDashCoord = value => Math.round(value * NUMDASH_GRID_UNITS / GD_GRID_UNITS);
  const numDashToGDCoord = value => Math.round(value * GD_GRID_UNITS / NUMDASH_GRID_UNITS);
  const SPEEDS = [7,4,2,1,0.3];
  // Geometry Dash gameplay/effect triggers have no NumDash object equivalent.
  const GD_TRIGGER_IDS = new Set([899,1006,1007,1008,1049,1268,1346,1520,1585,1595,1615,1811,1812,1813,1814,1815,1816,1817,1818,1819,1820,1821,1822,1823,1824,1825,1826,1827,1828,1829,1830,1831,1832,1833,1834,1835,1836,1837,1838,1839,1840,1841,1842,1843,1844,1845,1846,1847,1848,1849,1850,1851,1852,1853,1854,1855,1856,1857,1858,1859,1860,1861,1862,1863,1864,1912,1913,1914,1915,2066,2067]);
  const SPECIAL = [
    [11,0,11,3],[11,2,11,32],[0,3],[2,32],
    [3,9,16,2,17,0,6,1],[69,75,82,68,83,66,72,67],
    [36,42,49,35,50,33,39,34],[11,10],
    [11,3,11,9,11,16,11,2,11,17,11,0,11,6,11,1,11],
    [77,69,77,75,77,82,77,68,77,83,77,66,77,72,77,67]
  ];
  function status(s) { $('usbStatus').textContent = s; }
  function u16(a,p) { return a[p] | (a[p+1] << 8); }
  function u32(a,p) { return (a[p] | a[p+1]<<8 | a[p+2]<<16 | a[p+3]<<24) >>> 0; }
  function w16(a,p,v) { a[p]=v&255; a[p+1]=(v>>>8)&255; }
  function w32(a,p,v) { a[p]=v&255; a[p+1]=(v>>>8)&255; a[p+2]=(v>>>16)&255; a[p+3]=(v>>>24)&255; }
  function crc32(bytes) {
    let c=0xffffffff;
    for (const b of bytes) { c^=b; for(let k=0;k<8;k++) c=(c>>>1)^((c&1)?0xedb88320:0); }
    return (c^0xffffffff)>>>0;
  }
  function b64(bytes) {
    let s=''; for(let i=0;i<bytes.length;i+=0x8000) s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
    return btoa(s);
  }
  function fromB64(s) { return Uint8Array.from(atob(s),c=>c.charCodeAt(0)); }
  function b64url(bytes) { return b64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
  function fromB64url(s) { s=s.replace(/-/g,'+').replace(/_/g,'/').replace(/=+$/,''); return fromB64(s+'='.repeat((4-s.length%4)%4)); }
  async function gzip(bytes) {
    if (!window.CompressionStream) throw new Error('This browser does not support GDLVL compression. Use an up-to-date Chrome or Edge browser.');
    const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function gunzip(bytes) {
    if (!window.DecompressionStream) throw new Error('This browser does not support GDLVL decompression. Use an up-to-date Chrome or Edge browser.');
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function xmlEscape(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;'); }
  function xmlUnescape(s) { return String(s||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&'); }
  function plistString(xml,key) {
    const m=xml.match(new RegExp('<k>'+key+'</k><s>([\\s\\S]*?)</s>'));
    return m ? xmlUnescape(m[1]) : '';
  }
  function putVar(out,v) {
    v=Math.floor(v);
    while(v>127) { out.push((v&127)|128); v=Math.floor(v/128); }
    out.push(v);
  }
  function getVar(a,state,end) {
    let v=0,shift=0,b;
    do { if(state.p>=end||shift>28) throw new Error('Invalid compressed NumDash object data.'); b=a[state.p++]; v|=(b&127)<<shift; shift+=7; } while(b&128);
    return v>>>0;
  }
  function decodeNDLObjects(a) {
    if(a.length<16) throw new Error('NumDash level file is too short.');
    const magic=new TextDecoder().decode(a.slice(0,4));
    if(!['NDL1','NDL2','NDL3','NDL4','NDL5'].includes(magic)) throw new Error('The selected calculator slot is not a supported NumDash level.');
    const head=magic==='NDL5'?24:(magic==='NDL4'?19:(magic==='NDL3'?17:16));
    const end=head+u16(a,8),count=u16(a,10),theme=u16(a,14);
    if(a.length<head||end>a.length||count>5000||u32(a,4)!==crc32(a.slice(8,end))) throw new Error('The NumDash level failed its integrity check.');
    if(magic==='NDL5'&&(a[19]>1||u16(a,20)>2100||u16(a,22)>39)) throw new Error('The NumDash thumbnail camera metadata is invalid.');
    const state={p:head},out=[]; let x=0,y=0;
    for(let i=0;i<count;i++) {
      x+=getVar(a,state,end);
      const zz=getVar(a,state,end),dy=(zz&1)?-((zz+1)/2):zz/2; y+=dy;
      if(state.p+(magic==='NDL1'?2:3)>end) throw new Error('The NumDash object list is truncated.');
      let type=magic==='NDL1'?a[state.p]:u16(a,state.p); state.p+=magic==='NDL1'?1:2;
      // Preserve the serialized type here; the shared normalizer below
      // converts slab variants to OT_PLANK (internal type 9).
      const xf=a[state.p++];
      out.push({x,y,type,xf,typeOffset:state.p-(magic==='NDL1'?2:3)});
    }
    if(state.p!==end) throw new Error('The NumDash object data has unexpected trailing bytes.');
    const flags=magic==='NDL1'?a[15]:a[16];
    return {theme,flags,objects:out};
  }
  function makeNDL(objects,theme,flags=0) {
    if(objects.length>5000) throw new Error('The converted level exceeds NumDash’s 5,000-object limit.');
    objects.sort((a,b)=>a.x-b.x || a.y-b.y);
    const body=[]; let px=0,py=0;
    for(const o of objects) {
      const dx=o.x-px,dy=o.y-py;
      if(dx<0) throw new Error('The converted objects could not be sorted safely.');
      putVar(body,dx); putVar(body,dy>=0?dy*2:-dy*2-1);
      body.push(o.type&255,(o.type>>>8)&255,o.xf&15);
      px=o.x; py=o.y;
    }
    if(body.length>65535) throw new Error('The converted level is too large for a NumDash save.');
    const out=new Uint8Array(19+body.length);
    out.set(new TextEncoder().encode('NDL4'),0);
    w16(out,8,body.length); w16(out,10,objects.length); w16(out,14,theme);
    out[16]=flags&255; out[17]=0; out[18]=0; out.set(body,19); w32(out,4,crc32(out.slice(8)));
    return out;
  }
  function nearestTheme(rgb) {
    let best=0,dist=Infinity;
    for(let i=0;i<COLORS.length;i++) {
      const c=COLORS[i],d=(rgb[0]-c[0])**2+(rgb[1]-c[1])**2+(rgb[2]-c[2])**2;
      if(d<dist) { dist=d; best=i; }
    }
    return best;
  }
  function parseProps(record) {
    const t=record.split(','),p=Object.create(null);
    for(let i=0;i+1<t.length;i+=2) { const k=Number(t[i]),v=Number(t[i+1]); if(Number.isFinite(k)&&Number.isFinite(v)) p[k]=v; }
    return p;
  }
  async function importGDLVL(file, options={}) {
    const outerText=new TextDecoder().decode(await gunzip(fromB64url((await file.text()).replace(/\s/g,''))));
    const packed=plistString(outerText,'k4');
    if(!packed) throw new Error('This .gdlvl file does not contain a Geometry Dash level payload.');
    const inner=new TextDecoder().decode(await gunzip(fromB64url(packed)));
    const marker='kA11,0;',at=inner.indexOf(marker);
    if(at<0) throw new Error('The Geometry Dash object section could not be found.');
    let bg=[40,62,255];
    const channelText=inner.slice(0,at).replace(/^kS38,/,'');
    for(const part of channelText.split('|')) {
      const m=part.match(/^1_(\d+)_2_(\d+)_3_(\d+).*?_6_(\d+)/);
      if(m&&Number(m[4])===1000) { bg=[Number(m[1]),Number(m[2]),Number(m[3])]; break; }
    }
    const theme=nearestTheme(bg),records=inner.slice(at+marker.length).split(';');
    // Normalize imported Geometry Dash slab variants before writing the NDL:
    // NumDash editor object 7 is the standard black slab. Colourable and
    // white slab variants must all become object 7 during GD → NumDash import.
    const startValue=(key,fallback)=>{const m=inner.match(new RegExp('(?:^|[,|])'+key+',(-?\\d+(?:\\.\\d+)?)'));return m?Number(m[1]):fallback;};
    const mode=Math.max(0,Math.min(7,Math.round(startValue('kA2',0))));
    const mini=startValue('kA3',0)?1:0;
    // Geometry Dash kA4: 0=Normal, 1=Slow, 2=Fast, 3=Faster, 4=Fastest.
    // NumDash stores: 0=Slow, 1=Normal, 2=Fast, 3=Faster, 4=Fastest.
    const gdSpeed=Math.max(0,Math.min(4,Math.round(startValue('kA4',0))));
    const speed=([1,0,2,3,4])[gdSpeed];
    const dual=startValue('kA8',0)?1:0, flippedGravity=startValue('kA11',0)?1:0;
    const startFlags=(mode&7)|(mini<<3)|(dual<<4)|(speed<<5);
    const objects=[],unknown=Object.create(null); let adjusted=0,ignoredTriggers=0;
    for(const record of records) {
      if(!record.startsWith('1,')) continue;
      const p=parseProps(record),gd=Number(p[1]);
      if(GD_TRIGGER_IDS.has(gd)) { ignoredTriggers++; continue; }
      let type=GD_ND[gd];
      if(!type) { unknown[gd]=(unknown[gd]||0)+1; continue; }
      // GD object 1903 is the colourable slab used by the supplied Level 2
      // example. Map it directly to NumDash's solid black OT_PLANK (type 9).
      // Keep the existing legacy slab-variant normalization as well.
      if(gd===1903 || (type>=10&&type<=13)) type=9;
      const x=gdToNumDashCoord(Number(p[2])),y=gdToNumDashCoord(Number(p[3]));
      if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>65535||y< -600||y>3000) { adjusted++; continue; }
      const rot=Number(p[6])||0,norm=((rot%360)+360)%360,q=Math.round(norm/90)%4;
      if(Math.abs(norm-q*90)>0.01) adjusted++;
      const xf=q|((Number(p[4])?4:0))|((Number(p[5])?8:0));
      objects.push({x,y,type,xf});
      if(objects.length>5000) throw new Error('This Geometry Dash level has more than 5,000 supported objects.');
    }
    if(!objects.length) throw new Error('No supported Geometry Dash objects were found. This level may use object types that NumDash does not contain.');
    const bytes=makeNDL(objects,theme,startFlags);
    let description='';
    const encoded=plistString(outerText,'k3');
    if(encoded) { try { description=new TextDecoder().decode(fromB64(encoded)); } catch(_) {} }
    const name=plistString(outerText,'k2')||file.name.replace(/\.gdlvl$/i,'');
    const skipped=Object.entries(unknown).sort((a,b)=>b[1]-a[1]).slice(0,8).map(x=>x[0]+' ('+x[1]+')');
    const converted={bytes,name,creator:'Geometry Dash',description:description||'Imported from a Geometry Dash .gdlvl file.',sourceName:file.name,requestedStars:0,officialStars:0};
    if(options.returnOnly)return converted;
    await window.numdashAddModerationLevel(bytes,{name:name,creator:converted.creator,description:converted.description});
    let msg='Converted '+objects.length+' supported objects from '+file.name+'; closest NumDash background: '+theme+'. Added to My Browser Library.';
    if(ignoredTriggers) msg+=' Ignored '+ignoredTriggers+' Geometry Dash triggers; triggers do not become NumDash objects.';
    if(skipped.length) msg+=' Skipped unsupported GD object IDs: '+skipped.join(', ')+(Object.keys(unknown).length>8?' and more.':'.');
    if(adjusted) msg+=' '+adjusted+' objects had coordinates outside NumDash limits or rotations rounded to 90° steps.';
    if(flippedGravity) msg+=' Note: Geometry Dash starts with flipped gravity, which NumDash cannot represent; imported gravity defaults to normal.';
    msg+=' Preserved start settings: '+['Cube','Ship','Ball','UFO','Wave','Robot','Spider','Swing'][mode]+', '+['Slow','Normal','Fast','Faster','Fastest'][speed]+' speed'+(mini?', mini':'')+(dual?', dual':'')+'. Select the converted level and use DOWNLOAD TO CALCULATOR to install it.';
    status(msg);
  }
  function themeSequence(theme) {
    if(theme<99) return null;
    if(theme<264) { const k=theme-99,family=Math.floor(k/5); return {steps:[family,family+33,family+66],duration:SPEEDS[k%5]}; }
    if(theme<314) { const k=theme-264; return {steps:SPECIAL[Math.floor(k/5)],duration:SPEEDS[k%5]}; }
    return null;
  }
  function channelEntry(rgb,id) {
    return '1_'+rgb[0]+'_2_'+rgb[1]+'_3_'+rgb[2]+'_11_255_12_255_13_255_4_-1_6_'+id+'_7_1_15_1_18_0_8_1';
  }
  function makeColorTrigger(x,y,rgb,channel,fade) {
    return '1,899,2,'+x+',3,'+y+',7,'+rgb[0]+',8,'+rgb[1]+',9,'+rgb[2]+',10,'+fade+',21,'+channel+',155,1';
  }
  async function exportGDLVL() {
    if(!window.numdashReadCalculatorLevel) throw new Error('USB transfer is not ready. Refresh the page and reconnect your calculator.');
    const read=await window.numdashReadCalculatorLevel();
    const parsed=decodeNDLObjects(read.bytes),theme=parsed.theme,flags=parsed.flags||0;
    const startMode=flags&7,startMini=(flags>>3)&1,startDual=(flags>>4)&1,startNDSpeed=Math.min(4,(flags>>5)&7);
    // Convert NumDash's stored speed enum back to Geometry Dash's kA4 enum.
    const startSpeed=([1,0,2,3,4])[startNDSpeed];
    const colors=COLORS[Math.min(98,theme)]||COLORS[0],seq=themeSequence(theme);
    const channels=[
      channelEntry(seq?COLORS[seq.steps[0]].slice(0,3):colors.slice(0,3),1000),
      channelEntry(seq?COLORS[seq.steps[0]].slice(3,6):colors.slice(3,6),1001),
      channelEntry([182,9,237],1009),channelEntry([255,255,255],1002),
      channelEntry([40,125,255],1013),channelEntry([40,125,255],1014),
      channelEntry([255,0,125],1005),channelEntry([255,255,0],1006),
      channelEntry([255,255,255],1004),channelEntry([255,255,255],1010)
    ];
    const objects=[],skipped=Object.create(null); let maxX=0;
    // NumDash editor cells are 30 units tall. Keep every animated BG/G1
    // Color Trigger one full block above the highest placed level object.
    const triggerY=numDashToGDCoord((parsed.objects.length?parsed.objects.reduce((highest,o)=>Math.max(highest,o.y),-Infinity):0)+NUMDASH_GRID_UNITS);
    for(const o of parsed.objects) {
      const gd=OBJ_GD[o.type]||0;
      if(!gd) { skipped[o.type]=(skipped[o.type]||0)+1; continue; }
      const gdX=numDashToGDCoord(o.x),gdY=numDashToGDCoord(o.y);
      const parts=['1',gd,'2',gdX,'3',gdY,'155',1];
      if(o.xf&4) parts.push('4',1);
      if(o.xf&8) parts.push('5',1);
      const rotation=(o.xf&3)*90;
      if(rotation) parts.push('6',rotation);
      objects.push(parts.join(','));
      if(gdX>maxX) maxX=gdX;
    }
    // Establish NumDash's standard starting gravity in every exported GD level.
    // The reference GD save uses Gravity Trigger object 2066, with gravity
    // on property 148 and the trigger's standard editor/type properties.
    objects.push('1,2066,2,0,3,0,155,2,36,1,148,0.99');
    let triggerCount=0,animationNote='';
    if(seq&&seq.steps&&seq.steps.length>1) {
      const loop=seq.steps.length*seq.duration;
      const cycles=Math.max(3,Math.ceil((maxX+600)/(loop*100))+1);
      if(objects.length+cycles*seq.steps.length*2>5000)
        throw new Error('This level is too long to fit all of its chart-timed color cycles within Geometry Dash’s 5,000-object conversion limit.');
      for(let cycle=0;cycle<cycles;cycle++) for(let i=0;i<seq.steps.length;i++) {
        const target=COLORS[seq.steps[(i+1)%seq.steps.length]],time=(cycle*seq.steps.length+i+1)*seq.duration,x=Math.round(time*100);
        objects.push(makeColorTrigger(x,triggerY,target.slice(0,3),1000,seq.duration));
        objects.push(makeColorTrigger(x,triggerY,target.slice(3,6),1001,seq.duration));
        triggerCount+=2; if(x>maxX) maxX=x;
      }
      animationNote=' Added '+triggerCount+' BG/G1 Color Triggers across '+cycles+' chart-timed cycles (nominal placement: 100 GD units per second).';
    }
    if(!objects.length) throw new Error('No NumDash objects could be represented in Geometry Dash.');
    if(objects.length>5000) throw new Error('The exported Geometry Dash level would exceed 5,000 objects.');
    const inner='kS38,'+channels.join('|')+'|,kA13,0,kA15,0,kA16,0,kA14,|,kA6,0,kA7,0,kA25,0,kA17,0,kA18,0,kS39,0,kA2,'+startMode+',kA3,'+startMini+',kA8,'+startDual+',kA4,'+startSpeed+',kA9,0,kA10,0,kA22,0,kA23,0,kA24,0,kA27,1,kA40,1,kA57,1,kA58,1,kA48,1,kA41,1,kA42,1,kA63,0,kA29,0,kA31,1,kA32,1,kA36,0,kA43,0,kA44,0,kA45,1,kA46,0,kA47,0,kA33,1,kA34,1,kA35,0,kA37,1,kA38,1,kA39,1,kA19,0,kA26,0,kA20,0,kA21,0,kA49,0,kA50,0,kA51,0,kA52,0,kA53,,kA54,0,,,,,,,kA11,0;'+objects.join(';')+';';
    const innerPacked=b64url(await gzip(new TextEncoder().encode(inner)));
    const name='NumDash Slot '+read.slot;
    const description='Converted from NumDash. BG/G1 colors and animation timing follow the NumDash RGB-complete conversion chart.';
    const xml='<?xml version="1.0"?><plist version="1.0" gjver="2.0"><dict><k>kCEK</k><i>4</i><k>k2</k><s>'+xmlEscape(name)+'</s><k>k4</k><s>'+innerPacked+'</s><k>k3</k><s>'+b64(new TextEncoder().encode(description))+'</s><k>k101</k><s>0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0</s><k>k8</k><i>4</i><k>k21</k><i>3</i><k>k17</k><i>22</i><k>k80</k><i>45</i><k>k50</k><i>51</i><k>k48</k><i>'+objects.length+'</i><k>k66</k><i>10</i></dict></plist>';
    const output=b64url(await gzip(new TextEncoder().encode(xml)));
    const bytes=new TextEncoder().encode(output);
    const blob=new Blob([bytes],{type:'application/octet-stream'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='NumDash_Slot_'+read.slot+'.gdlvl';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    const skippedTypes=Object.entries(skipped).slice(0,8).map(x=>x[0]+' ('+x[1]+')');
    status('Exported '+objects.length+' Geometry Dash objects from calculator slot '+read.slot+'.'+animationNote+
      (skippedTypes.length?' Skipped NumDash-only object types: '+skippedTypes.join(', ')+(Object.keys(skipped).length>8?' and more.':'.'):'')+
      ' The .gdlvl file was downloaded.');
  }
  // Normalize legacy colourable slabs in-place so every NDL generation,
  // including NDL5 files with saved thumbnail-camera metadata, keeps its
  // original header, settings, and camera position.
  window.numdashNormalizeLevelSlabs=(source)=>{
    const bytes=source instanceof Uint8Array?new Uint8Array(source):new Uint8Array(source);
    const parsed=decodeNDLObjects(bytes);
    let changed=0;
    for(const object of parsed.objects){
      if(object.type===389||(object.type>=10&&object.type<=13)){
        const offset=object.typeOffset;
        bytes[offset]=9;
        if(new TextDecoder().decode(bytes.slice(0,4))!=='NDL1')bytes[offset+1]=0;
        changed++;
      }
    }
    if(changed){
      const magic=new TextDecoder().decode(bytes.slice(0,4));
      const head=magic==='NDL5'?24:magic==='NDL4'?19:magic==='NDL3'?17:16;
      w32(bytes,4,crc32(bytes.slice(8,head+u16(bytes,8))));
    }
    return {bytes,changed};
  };
  window.numdashConvertGDFile=(file)=>{if(window.numdashBatchAdmin!==true)throw new Error('Administrator access is required for batch Geometry Dash imports.');return importGDLVL(file,{returnOnly:true});};
  $('usbImportGD').addEventListener('click',()=>$('gdLevelFile').click());
  $('gdLevelFile').addEventListener('change',async e=>{
    const file=e.target.files&&e.target.files[0]; if(!file) return;
    try { status('Reading and converting Geometry Dash level…'); await importGDLVL(file); }
    catch(err) { status('GD → NumDash conversion failed: '+(err.message||String(err))); }
    finally { e.target.value=''; }
  });
  window.numdashExportGDLVL=()=>{if(window.numdashBatchAdmin!==true)throw new Error('Administrator access is required for batch Geometry Dash exports.');return exportGDLVL();};
  $('usbExportGD').addEventListener('click',async()=>{
    try { status('Reading calculator slot and building Geometry Dash level…'); await exportGDLVL(); }
    catch(err) { status('NumDash → GD conversion failed: '+(err.message||String(err))); }
  });
})();