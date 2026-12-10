// Szimulált Apps Script környezet: a valódi .gs fájlok futnak benne, a megadott sorrendben.
const vm = require('vm'), fs = require('fs'), crypto = require('crypto');
function makeEnv(files, serverFetch) {
  const props = {}, cache = {}, sheets = {};
  function sheet(name) {
    const data = [];
    const sh = {
      name, data,
      getDataRange() { return { getValues: () => (data.length ? data.map(r => r.slice()) : [[]]) }; },
      getLastRow() { return data.length; },
      getRange(r, c, nr, nc) {
        nr = nr || 1; nc = nc || 1;
        return {
          setValues(vals) { for (let i = 0; i < nr; i++) { data[r - 1 + i] = data[r - 1 + i] || []; for (let j = 0; j < nc; j++) { const v = vals[i][j]; data[r - 1 + i][c - 1 + j] = (typeof v === 'string' && v[0] === "'") ? v.slice(1) : v; } } return this; },
          setValue(v) { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = v; return this; },
          getValues() { const o = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(((data[r - 1 + i] || [])[c - 1 + j]) ?? ''); o.push(row); } return o; },
          setFontWeight() { return this; }
        };
      },
      appendRow(row) { data.push(row.map(v => (typeof v === 'string' && v[0] === "'") ? v.slice(1) : v)); },
      deleteRow(n) { data.splice(n - 1, 1); }, deleteRows(n, c) { data.splice(n - 1, c); }, setFrozenRows() {}, clear() { data.length = 0; return sh; }, setName(n) { delete sheets[sh.name]; sh.name = n; sheets[n] = sh; return sh; }
    };
    return sh;
  }
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = sheet(n)), getSheets: () => Object.values(sheets), getId: () => 'DB1', getUrl: () => 'https://sheet' };
  const ctx = {
    console,
    SpreadsheetApp: { create: () => { sheets.Sheet1 = sheet('Sheet1'); return ss; }, openById: () => ss },
    DriveApp: { getFoldersByName: () => ({ hasNext: () => false }), createFolder: () => ({}), getFileById: () => ({ moveTo() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      formatDate: (d, tz, f) => { const iso = new Date(d.getTime() + 3600e3).toISOString(); return f === 'yyyy-MM-dd' ? iso.slice(0, 10) : iso.slice(0, 10) + ' ' + iso.slice(11, 19); },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s).digest()).map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }
    },
    ContentService: { createTextOutput: t => ({ text: t, setMimeType() { return this; } }), MimeType: { JSON: 1 } },
    UrlFetchApp: { fetch: (url, opt) => serverFetch('claude', url, opt), fetchAll: reqs => reqs.map(r => serverFetch('openalex', r.url, r)) }
  };
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f }));
  ctx.sheets = sheets; ctx.props = props;
  ctx.post = (action, token, args) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, token, args }) } }).text);
  ctx.table = name => ctx.readTable_(ss, name);
  return ctx;
}
module.exports = { makeEnv };
