import { isConfigured, getUserId, syncDown, syncUp } from './supabase.js';
import { defaultSettings, validSettings, validateRecords, mergeState } from './records.js';

const LEGACY_KEY = 'workTimeTrackerV3';
const LEGACY_SETTINGS = 'workTimeSettingsV3';
let owner = 'guest';
let state;
let baseline;
let syncTimer = null;
let syncing = false;
let generation = 0;
let status = 'Сохранено локально';
const key = () => `workTimeStateV4:${owner}`;
const clone = value => JSON.parse(JSON.stringify(value));
const empty = () => ({records:[],tombstones:{},settings:defaultSettings(),settingsUpdatedAt:0,schemaVersion:4});
function notify() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tracker:change'));
}
export function getSyncStatus() { return status; }
function setStatus(text) { status=text; notify(); }
function backup(label, value) {
  // Keep recovery snapshots independent of the live account state.
  localStorage.setItem(`workTimeBackupV4:${owner}:${label}`, JSON.stringify(value));
}
function decode(value) {
  if (!value || typeof value !== 'object') throw new Error('Некорректные данные');
  const tombstones=value.tombstones || {};
  if(typeof tombstones!=="object" || Array.isArray(tombstones) || Object.entries(tombstones).some(([id,time])=> !/^[\w.-]{1,100}$/.test(id) || !Number.isSafeInteger(time) || time<0)) throw new Error("Некорректные отметки удаления");
  const settingsUpdatedAt=Number(value.settingsUpdatedAt)||0;
  if(!Number.isSafeInteger(settingsUpdatedAt) || settingsUpdatedAt<0) throw new Error("Некорректная версия настроек");
  return {records:validateRecords(value.records),tombstones,settings:validSettings(value.settings),settingsUpdatedAt,schemaVersion:4};
}
function readStored() {
  const text=localStorage.getItem(key());
  return text ? decode(JSON.parse(text)) : null;
}
function load() {
  if(typeof localStorage === "undefined") { state=empty(); baseline=clone(state); return; }
  try {
    state=readStored();
    if (!state && owner==='guest') {
      const records=localStorage.getItem(LEGACY_KEY);
      const settings=localStorage.getItem(LEGACY_SETTINGS);
      if (records || settings) backup('before-migration',{records:records ? JSON.parse(records) : [],settings:settings ? JSON.parse(settings) : defaultSettings()});
      state=decode({records:records ? JSON.parse(records) : [],settings:settings ? JSON.parse(settings) : defaultSettings()});
      if (records || settings) localStorage.setItem(key(),JSON.stringify(state));
    }
    state ||= empty();
  } catch (error) {
    state=empty();
    status='Ошибка чтения данных. Исходная копия сохранена; запись заблокирована.';
    state.readError=true;
    console.warn('Local data requires recovery:',error.message);
  }
  baseline=clone(state);
}
load();
function refresh() {
  if(typeof localStorage === "undefined") return;
  if (JSON.stringify(state)!==JSON.stringify(baseline)) return;
  try {
    const latest=readStored();
    if(latest && JSON.stringify(latest)!==JSON.stringify(state)) {state=latest;baseline=clone(state);}
  } catch { status='Ошибка чтения локальной копии'; }
}
export async function withStoreLock(action) {
  const requestedOwner=owner;
  const run=()=>{if(requestedOwner!==owner) return false; refresh(); return action();};
  if(typeof navigator!=="undefined" && navigator.locks) return navigator.locks.request(`work-time-state:${owner}`,run);
  return run();
}
export function getData() { refresh(); return state.records; }
export function getSettings() { refresh(); return state.settings; }
export function setData(records) { refresh(); state.records=records; }
export function setSettings(settings) { refresh(); state.settings=validSettings(settings); return save(); }
export function switchAccount(uid) {
  const next=uid || 'guest';
  if(next===owner) return;
  if(syncTimer) clearTimeout(syncTimer);
  generation++; owner=next; syncing=false; status='Сохранено локально'; load();
  if(typeof window!=='undefined') window.dispatchEvent(new CustomEvent('tracker:account'));
  notify();
}
function persist(next) {
  if(state.readError) throw new Error('Сначала восстановите повреждённую историю');
  localStorage.setItem(key(),JSON.stringify(next));
  state=next;baseline=clone(next);
}
export function save() {
  try {
    const latest=readStored() || empty();
    backup("before-local-change",latest);
    const now=Math.max(Date.now(),...baseline.records.map(r=>r._updatedAt||0),...latest.records.map(r=>r._updatedAt||0),...Object.values(latest.tombstones),baseline.settingsUpdatedAt||0)+1;
    const previous=new Map(baseline.records.map(r=>[String(r.id),r]));
    const changed=[];
    for(const raw of state.records) {
      const old=previous.get(String(raw.id));
      if(!old || JSON.stringify(raw)!==JSON.stringify(old)) changed.push({...raw,_updatedAt:now});
      previous.delete(String(raw.id));
    }
    const tombstones={...state.tombstones};
    for(const id of previous.keys()) tombstones[id]=now;
    const settingsChanged=JSON.stringify(state.settings)!==JSON.stringify(baseline.settings);
    const delta={records:validateRecords(changed),tombstones,settings:state.settings,settingsUpdatedAt:settingsChanged?now:state.settingsUpdatedAt};
    const next=mergeState(latest,delta);
    if(next.records.filter(r=>r.active).length>1) {
      backup('simultaneous-active-session',state);
      state=latest;baseline=clone(state);
      setStatus('Другая смена уже запущена. Изменения сохранены в резервной копии.');
      return false;
    }
    persist(next);
    setStatus('Сохранено локально');
    scheduleSync();
    return true;
  } catch(error) {
    setStatus('Не удалось сохранить данные — не закрывайте страницу');
    if(typeof alert==='function') alert(`Не удалось сохранить данные: ${error.message}`);
    return false;
  }
}
function scheduleSync() {
  if(!isConfigured() || !getUserId() || owner!==getUserId()) return;
  if(syncTimer) clearTimeout(syncTimer);
  setStatus('Ожидает отправки');
  syncTimer=setTimeout(()=>{syncTimer=null;void syncFromSupabase();},1000);
}
function mergeCloud(local, cloud) {
  const remote=decode(cloud);
  // A legacy empty history is authoritative for previously synced legacy entries only.
  // Unsynced/versioned changes survive; V4 deletions use explicit tombstones.
  if(cloud.schemaVersion!==4 && remote.records.length===0) for(const r of local.records) if(!r._updatedAt) remote.tombstones[r.id]=1;
  const merged=mergeState(local,remote);
  if(JSON.stringify(local.records)!==JSON.stringify(remote.records)) backup('before-cloud-merge',local);
  const conflicts=local.records.filter(r=>remote.records.some(s=>s.id===r.id && JSON.stringify(s)!==JSON.stringify(r)));
  if(conflicts.length) {
    const previousText=localStorage.getItem(`workTimeBackupV4:${owner}:conflicting-records`);
    const previous=previousText ? JSON.parse(previousText) : null;
    const versions=[...(previous?.conflictArchive || []),...conflicts,...remote.records.filter(r=>conflicts.some(s=>s.id===r.id))];
    const unique=new Map(versions.map(record=>[JSON.stringify(record),record]));
    backup('conflicting-records',{...(previous || local),conflictArchive:[...unique.values()]});
  }
  if(merged.records.filter(r=>r.active).length>1) throw new Error('Конфликт активных смен. Локальная копия сохранена; автоматическая отправка остановлена.');
  return merged;
}
export async function syncFromSupabase() {
  if(!isConfigured() || !getUserId() || owner!==getUserId() || syncing) return false;
  const token=generation;
  const uid=owner;
  let conflictDetected=false;
  syncing=true;setStatus('Синхронизация…');
  try {
    for(let attempt=0;attempt<3;attempt++) {
      const result=await syncDown();
      if(token!==generation || uid!==getUserId()) return false;
      if(result.status==='error') throw new Error(result.error);
      refresh();
      if(result.status==='data') conflictDetected ||= state.records.some(r=>result.payload?.records?.some(s=>String(s.id)===r.id && (Number(s._updatedAt)||0)!==r._updatedAt));
      const next=result.status==='data'?mergeCloud(state,result.payload):clone(state);
      await withStoreLock(()=>{
        if(token!==generation || uid!==getUserId()) return;
        refresh();
        const current=mergeState(state,next);
        persist(current);notify();
      });
      if(token!==generation || uid!==getUserId()) return false;
      const sent=clone(state);
      const written=await syncUp(sent,result);
      if(token!==generation || uid!==getUserId()) return false;
      if(written.status==='conflict') continue;
      if(written.status==='error') throw new Error(written.error);
      refresh();
      if(JSON.stringify(state)!==JSON.stringify(sent)) scheduleSync();
      else setStatus(conflictDetected ? 'Синхронизировано. Разные версии сохранены в резервных копиях.' : 'Синхронизировано');
      return true;
    }
    throw new Error('Облако изменилось одновременно. Повторите синхронизацию.');
  } catch(error) {
    if(token===generation) setStatus(`Ошибка синхронизации: ${error.message}`);
    return false;
  } finally { if(token===generation) syncing=false; }
}
const recoveryLabels={
  'before-migration':'До обновления формата',
  'before-local-change':'До последнего изменения',
  'before-cloud-merge':'До объединения с облаком',
  'conflicting-records':'Разные версии конфликтующей записи',
  'simultaneous-active-session':'Конфликт активных смен',
  'before-clear':'До удаления всей истории',
  'before-import':'До восстановления из файла',
  'damaged-before-import':'Исходная повреждённая копия'
};
export function recoveryCopies() {
  return Object.entries(recoveryLabels).filter(([label])=>localStorage.getItem(`workTimeBackupV4:${owner}:${label}`)).map(([id,label])=>({id,label}));
}
export function recoveryCopy(id) {
  if(!Object.hasOwn(recoveryLabels,id)) throw new Error('Неизвестная резервная копия');
  return localStorage.getItem(`workTimeBackupV4:${owner}:${id}`);
}
export function backupBeforeClear() {
  try { backup('before-clear',state);return true; }
  catch(error) {setStatus('Не удалось создать резервную копию — удаление отменено');return false;}
}
export function exportBackup() {
  return JSON.stringify({...clone(state),exportedAt:new Date().toISOString()},null,2);
}
export function importBackup(text) {
  const restored=decode(JSON.parse(text));
  backup('before-import',state);
  if(state.readError) {
    backup('damaged-before-import',{raw:localStorage.getItem(key()) || localStorage.getItem(LEGACY_KEY)});
    state=empty();baseline=clone(state);
    localStorage.setItem(key(),JSON.stringify(state));
  }
  // Import is an explicit user replacement; stamp changes/deletions through save.
  state.records=restored.records;
  state.settings=restored.settings;
  return save();
}
if(typeof window!=='undefined') {
  window.addEventListener('storage',event=>{if(event.key===key()){refresh();notify();}});
  window.addEventListener('online',()=>void syncFromSupabase());
}
