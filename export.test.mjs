import assert from 'node:assert/strict';

const memory = new Map();
globalThis.localStorage = {getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, String(value)), removeItem: key => memory.delete(key)};
globalThis.window = new EventTarget();
const alerts = [];
globalThis.alert = message => alerts.push(message);
globalThis.Option = class {constructor(label,value){this.label=label;this.value=value}};
const elements = new Map();
const element = id => {
  if (!elements.has(id)) elements.set(id, {value: '', classList: {add(){}, remove(){}}, querySelectorAll: () => [], replaceChildren(){}, reportValidity(){return Boolean(this.value)}});
  return elements.get(id);
};
const downloads = [];
globalThis.document = {
  getElementById: element,
  querySelectorAll: () => [],
  addEventListener(){},
  createElement: () => ({click(){downloads.push({name: this.download, blob: blobs.get(this.href)})}})
};
const blobs = new Map();
URL.createObjectURL = blob => {const url = `blob:test-${blobs.size}`; blobs.set(url, blob); return url};
URL.revokeObjectURL = url => blobs.delete(url);
const storage = await import('./storage.js');
const render = await import('./render.js');
const {migrateRecord} = await import('./records.js');
const {setupHandlers} = await import('./handlers.js');
const entry = (id, date, start='09:00', end='17:00', lunch=0, active=false) => migrateRecord({id,date,start,end,lunch,active});
storage.setData([
  entry('november','2026-11-01'),
  entry('october-later','2026-10-20','09:00','15:00',60),
  entry('september','2026-09-30'),
  entry('october-earlier','2026-10-12','09:00','17:00',60),
  entry('last-year','2025-10-12'),
  entry('night','2026-10-31','22:00','06:00'),
  entry('active','2026-10-22','09:00',null,0,true),
  {...entry('zero','2026-10-21','09:00','09:00'),isZeroDay:true}
]);
assert.equal(storage.save(), true);
const before = structuredClone(storage.getData());
render.setMonth('2026-09');
setupHandlers();
element('settingsBtn').onclick();
assert.equal(element('exportMonth').value, '2026-09');
async function csv(month) {
  element('exportMonth').value = month;
  element('exportBtn').onclick();
  const download = downloads.at(-1);
  assert.equal(download.name, `work-time-${month}.csv`);
  assert.equal(download.blob.type, 'text/csv;charset=utf-8');
  const bytes = new Uint8Array(await download.blob.arrayBuffer());
  assert.deepEqual([...bytes.slice(0,3)], [239,187,191]);
  return Buffer.from(bytes).toString('utf8');
}
const september = await csv('2026-09');
assert.match(september, /"2026-09-30"/);
assert.doesNotMatch(september, /2026-10|2026-11|2025-10/);
const october = await csv('2026-10');
assert.deepEqual(october.split('\n').slice(1,5).map(line => line.split(';')[0]), ['"2026-10-12"','"2026-10-20"','"2026-10-21"','"2026-10-31"']);
assert.match(october, /"2026-10 — итого";"";"";"";"20:00";""/);
assert.match(october, /"2026-10 — среднее\/день";"";"";"";"5:00";""/);
assert.doesNotMatch(october, /2026-09|2026-11|2025-10|2026-10-22/);
const november = await csv('2026-11');
assert.match(november, /"2026-11-01"/);
assert.doesNotMatch(november, /2026-10/);
const lastYear = await csv('2025-10');
assert.match(lastYear, /"2025-10-12"/);
assert.doesNotMatch(lastYear, /2026-/);
element('exportMonth').value = '2027-01';
element('exportBtn').onclick();
assert.match(alerts.pop(), /нет завершённых записей/);
element('exportMonth').value = '';
element('exportBtn').onclick();
assert.equal(downloads.length, 4);
assert.deepEqual(storage.getData(), before);
element('backupBtn').onclick();
assert.equal(JSON.parse(await downloads.at(-1).blob.text()).records.length, 8);
render.setMonth('2026-10');
element('settingsBtn').onclick();
assert.equal(element('exportMonth').value, '2026-10');
console.log('PASS actual export/settings handlers: month/year selection, filename, BOM, rows, sort, totals, averages, overnight, active and zero days, empty selection, unchanged records and full JSON backup. DOM/download APIs mocked.');
