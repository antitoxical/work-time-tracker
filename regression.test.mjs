import test from 'node:test';
import assert from 'node:assert/strict';

const memory=new Map();
globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
globalThis.window=new EventTarget();
globalThis.alert=()=>{};
const db=new Map();
let authUser='user-a';
let readError=false;
let writeError=false;
let signOutError=false;
let writes=0;
let race=null;
let pauseRead=false;
let releaseRead;
const client={auth:{signOut:async()=>({error:signOutError?new Error('logout failed'):null}),getSession:async()=>({data:{session:{user:{id:authUser}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:()=>{
  let operation='read',row,uid,expected,hasExpected=false;
  const q={select(){return operation==='read'?q:execute()},eq(name,value){if(name==='sync_code')uid=value;else{expected=value;hasExpected=true}return q},is(name,value){expected=value;hasExpected=true;return q},maybeSingle:async()=>{if(pauseRead)return await new Promise(resolve=>{releaseRead=()=>resolve({data:db.get(uid)||null})});return readError?{error:{message:'offline'}}:{data:db.get(uid)||null}},insert(value){operation='insert';row=value;uid=value.sync_code;return q},update(value){operation='update';row=value;return q}};
  async function execute(){
    writes++;
    if(writeError)return {error:{message:'write denied'}};
    if(race){const f=race;race=null;f()}
    if(operation==='insert' && db.has(uid))return {error:{code:'23505',message:'duplicate'}};
    if(operation==='update' && (!db.has(uid)||(hasExpected && db.get(uid).updated_at!==expected)))return {data:[]};
    db.set(uid,structuredClone(row));return {data:[{sync_code:uid}]};
  }
  return q;
}};
window.supabase={createClient:()=>client};
const storage=await import('./storage.js');
const sb=await import('./supabase.js');
const {migrateRecord,mergeState,validateRecords}=await import('./records.js');
const {normalize,liveNormalized,liveTimerSeconds}=await import('./normalize.js');
const {stamp,diffSec,inBounds,periodBounds}=await import('./time.js');
const make=(id,start='09:00',end='17:00',lunch=0)=>migrateRecord({id,date:'2026-10-12',intervals:[{start,end}],lunch,deductedLunch:lunch,active:false});
const state=(records,tombstones={})=>({records,tombstones,settings:{norm:480,workDays:[1,2,3,4,5]},settingsUpdatedAt:0,schemaVersion:4});
async function account(uid){authUser=uid;sb.setConfig('https://test.supabase.co','public-test-key');await sb.initSupabase();storage.switchAccount(uid)}

test('first tracked lunch and finishing during it preserve 180 work minutes',()=>{
 const e=make('lunch','09:00','12:00',30);e.deductedLunch=0;
 assert.equal(normalize(e).net,180);
 assert.equal(liveTimerSeconds(e),10800);
 const active={...e,active:true,onLunch:true,lunch:0,lunchStart:stamp(new Date())};
 assert.equal(liveNormalized(active).net,180);
});
test('resuming manual work keeps the original 60-minute deduction',()=>{
 const e=make('manual','09:00','17:00',60);
 e.intervals.push({start:stamp(new Date('2026-10-12T18:00:00')),end:stamp(new Date('2026-10-12T19:00:00'))});
 assert.equal(normalize(e).net,480);
 assert.equal(liveTimerSeconds(e),28800);
});
test('fractional minutes are summed before rounding',()=>{
 const e=make('seconds');e.intervals=[{start:'2026-10-12T09:00:00Z',end:'2026-10-12T09:00:29Z'},{start:'2026-10-12T10:00:00Z',end:'2026-10-12T10:00:29Z'}];
 assert.equal(normalize(e).net,58/60);
});
test('UTC stamps distinguish DST repeated hours and remain stable across zones',()=>{
 assert.equal(diffSec('2026-10-25T02:30:00+02:00','2026-10-25T02:30:00+01:00'),3600);
 assert.equal(diffSec('2026-03-29T01:30:00+01:00','2026-03-29T03:30:00+02:00'),3600);
 assert.equal(stamp(new Date('2026-10-12T09:00:00+03:00')),'2026-10-12T06:00:00.000Z');
});
test('last calendar days, December 31 and leap day belong to their periods',()=>{
 assert.ok(inBounds('2026-10-31',new Date(2026,9,1),new Date(2026,9,31)));
 assert.ok(inBounds('2026-12-31',new Date(2026,0,1),new Date(2026,11,31)));
 assert.ok(inBounds('2024-02-29',new Date(2024,1,1),new Date(2024,1,29)));
});
test('legacy tracker breaks and manual deductions migrate differently',()=>{
 const tracked=migrateRecord({id:1,date:'2026-10-12',start:'09:00',end:'12:00',lunch:30,onLunch:false});
 assert.equal(tracked.deductedLunch,0);
 assert.equal(make('manual').schemaVersion,4);
 assert.equal(migrateRecord({id:2,date:'2026-10-12',start:'09:00',end:'17:00',lunch:60}).deductedLunch,60);
 assert.throws(()=>validateRecords([{id:'"><script>',date:'2026-10-12'}]));
});
test('merging different records preserves both; deletion tombstones prevent resurrection',()=>{
 const a={...make('a'),_updatedAt:10},b={...make('b'),_updatedAt:20};
 assert.equal(mergeState(state([a]),state([b])).records.length,2);
 assert.deepEqual(mergeState(state([a]),state([],{a:30})).records,[]);
});
test('account changes isolate guest and each user',async()=>{
 storage.setData([make('guest')]);assert.ok(storage.save());
 await account('user-a');assert.deepEqual(storage.getData(),[]);
 storage.setData([make('a')]);assert.ok(storage.save());
 await account('user-b');assert.deepEqual(storage.getData(),[]);
 await account('user-a');assert.equal(storage.getData()[0].id,'a');
 storage.switchAccount(null);assert.equal(storage.getData()[0].id,'guest');
});
test('failed cloud read never starts a write or replaces history',async()=>{
 await account('read-failure');storage.setData([make('local')]);storage.save();
 readError=true;const count=writes;assert.equal(await storage.syncFromSupabase(),false);readError=false;
 assert.equal(writes,count);assert.equal(storage.getData()[0].id,'local');
 assert.match(storage.getSyncStatus(),/Ошибка/);
});
test('remote and unsent local histories merge, CAS retries preserve a racing device',async()=>{
 await account('merge');storage.setData([make('local')]);storage.save();
 db.set('merge',{payload:state([make('remote')]),updated_at:'old'});
 race=()=>db.set('merge',{payload:state([make('remote'),make('racing')]),updated_at:'raced'});
 assert.equal(await storage.syncFromSupabase(),true);
 assert.deepEqual(storage.getData().map(r=>r.id).sort(),['local','racing','remote']);
 assert.deepEqual(db.get('merge').payload.records.map(r=>r.id).sort(),['local','racing','remote']);
});
test('empty legacy cloud history clears synced legacy entries but retains unsent changes',async()=>{
 await account('empty');localStorage.setItem('workTimeStateV4:empty',JSON.stringify(state([make('legacy')])));
 db.set('empty',{payload:{records:[],settings:state([]).settings},updated_at:'empty'});
 assert.equal(await storage.syncFromSupabase(),true);assert.deepEqual(storage.getData(),[]);
});
test('deleting all records uploads tombstones and cannot resurrect from stale cloud data',async()=>{
 await account('delete');storage.setData([make('deleted')]);storage.save();assert.ok(await storage.syncFromSupabase());
 const stale=structuredClone(db.get('delete').payload);
 storage.setData([]);storage.save();assert.ok(await storage.syncFromSupabase());
 assert.deepEqual(db.get('delete').payload.records,[]);
 db.set('delete',{payload:stale,updated_at:'stale'});assert.ok(await storage.syncFromSupabase());
 assert.deepEqual(storage.getData(),[]);
});
test('write error remains visible and local history survives',async()=>{
 await account('write-failure');storage.setData([make('saved-local')]);storage.save();writeError=true;
 assert.equal(await storage.syncFromSupabase(),false);writeError=false;
 assert.match(storage.getSyncStatus(),/write denied/);assert.equal(storage.getData()[0].id,'saved-local');
});
test('backup import validates before replacing and keeps a recovery snapshot',async()=>{
 await account('backup');storage.setData([make('backup')]);storage.save();
 const exported=storage.exportBackup();assert.throws(()=>storage.importBackup('{"records":[{"id":"bad"}]}'));
 assert.equal(storage.getData()[0].id,'backup');assert.ok(storage.importBackup(exported));
 assert.ok(memory.has('workTimeBackupV4:backup:before-import'));
 storage.switchAccount(null);sb.clearConfig();
});

test('same-record conflicts keep recoverable versions and report the conflict',async()=>{
 await account('conflict');storage.setData([make('same')]);storage.save();
 const remote={...make('same'),lunch:30,deductedLunch:30,_updatedAt:Date.now()+10000};
 db.set('conflict',{payload:state([remote]),updated_at:'conflict'});
 assert.ok(await storage.syncFromSupabase());
 const recovered=JSON.parse(storage.recoveryCopy('conflicting-records'));
 assert.ok(recovered.conflictArchive.some(r=>r.lunch===0));
 assert.ok(recovered.conflictArchive.some(r=>r.lunch===30));
 assert.match(storage.getSyncStatus(),/версии/);
 storage.switchAccount(null);sb.clearConfig();
});
test('a delayed response for another account is ignored',async()=>{
 await account('slow-account');storage.setData([make('private-a')]);storage.save();
 pauseRead=true;const pending=storage.syncFromSupabase();await new Promise(setImmediate);
 await account('new-account');storage.setData([make('private-b')]);storage.save();
 pauseRead=false;releaseRead();assert.equal(await pending,false);
 assert.deepEqual(storage.getData().map(r=>r.id),['private-b']);
 storage.switchAccount(null);sb.clearConfig();
});
test('storage write failure reports failure and retains unsaved data for retry',async()=>{
 await account('quota');storage.setData([make('durable')]);storage.save();
 const original=localStorage.setItem;
 localStorage.setItem=()=>{throw new Error('quota')};
 storage.getData().push(make('unsaved'));assert.equal(storage.save(),false);
 assert.equal(storage.getData().length,2);assert.match(storage.getSyncStatus(),/Не удалось/);
 localStorage.setItem=original;assert.ok(storage.save());
 storage.switchAccount(null);sb.clearConfig();
});
test('malformed local history is preserved and explicit import can recover it',async()=>{
 memory.set('workTimeStateV4:broken','not JSON');
 await account('broken');assert.equal(storage.save(),false);
 assert.equal(memory.get('workTimeStateV4:broken'),'not JSON');
 assert.ok(storage.importBackup(JSON.stringify(state([make('restored')]))));
 assert.equal(storage.getData()[0].id,'restored');
 assert.equal(JSON.parse(storage.recoveryCopy('damaged-before-import')).raw,'not JSON');
 storage.switchAccount(null);sb.clearConfig();
});

test('repeated reads retain the record reference used by editing handlers',async()=>{
 await account('edit-reference');storage.setData([make('edited')]);storage.save();
 const record=storage.getData()[0];storage.getData();storage.getSettings();
 record.lunch=60;record.deductedLunch=60;assert.ok(storage.save());
 assert.equal(storage.getData()[0].deductedLunch,60);
 storage.switchAccount(null);sb.clearConfig();
});

test('failed logout is reported and does not falsely switch the account',async()=>{
 await account('logout');storage.setData([make('account-record')]);storage.save();
 signOutError=true;await assert.rejects(()=>sb.signOut(),/logout failed/);signOutError=false;
 assert.equal(sb.getUserId(),'logout');assert.equal(storage.getData()[0].id,'account-record');
 storage.switchAccount(null);sb.clearConfig();
});
