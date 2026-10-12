// Versioned records: work intervals exclude tracked breaks; manual deductions are explicit.
export const RECORD_VERSION = 4;
export const defaultSettings = () => ({ norm: 480, workDays: [1, 2, 3, 4, 5] });
export function validSettings(value) {
  return { norm: Number.isFinite(value?.norm) && value.norm >= 0 && value.norm <= 1440 ? value.norm : 480,
    workDays: Array.isArray(value?.workDays) && value.workDays.some(d => Number.isInteger(d) && d >= 0 && d <= 6)
      ? [...new Set(value.workDays.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : [1, 2, 3, 4, 5] };
}
const validDate = value => {
  if(typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d=new Date(`${value}T12:00:00`);
  return Number.isFinite(d.getTime()) && d.getFullYear()===Number(value.slice(0,4)) && d.getMonth()+1===Number(value.slice(5,7)) && d.getDate()===Number(value.slice(8));
};
function instant(value, date) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new Error('Некорректное время записи');
  const text = /^\d{2}:\d{2}(:\d{2})?$/.test(value) ? `${date}T${value}` : value;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.test(text)) throw new Error('Некорректная временная метка');
  const ms = new Date(text).getTime();
  if (!Number.isFinite(ms)) throw new Error('Некорректная временная метка');
  return new Date(ms).toISOString();
}
export function migrateRecord(raw) {
  if (!raw || !validDate(raw.date) || !/^[\w.-]{1,100}$/.test(String(raw.id))) throw new Error('Некорректная запись');
  const source = Array.isArray(raw.intervals) && raw.intervals.length ? raw.intervals : [{start: raw.start, end: raw.end}];
  const intervals = source.map(iv => {
    const start = instant(iv.start, raw.date);
    let end = instant(iv.end, raw.date);
    if (!start) throw new Error('Не указано начало интервала');
    // Only historical clock-only intervals imply midnight rollover.
    if (end && end < start && !String(iv.start).includes('T') && !String(iv.end).includes('T')) end = new Date(new Date(end).getTime() + 86400000).toISOString();
    if (end && end < start) throw new Error('Конец интервала раньше начала');
    return {start, end};
  }).sort((a,b) => a.start.localeCompare(b.start));
  const lunch = Math.max(0, Number(raw.lunch) || 0);
  if(!Number.isFinite(lunch)) throw new Error("Некорректная длительность обеда");
  const tracked = raw.active || Object.hasOwn(raw, 'onLunch') || intervals.length > 1;
  const deductedLunch = Number.isFinite(raw.deductedLunch) ? Math.max(0, raw.deductedLunch) : tracked ? 0 : lunch;
  return {...raw, id: String(raw.id), date: raw.date, intervals, start: intervals[0]?.start, end: raw.active ? null : intervals.at(-1)?.end,
    lunch, deductedLunch, breaks: Array.isArray(raw.breaks) ? raw.breaks.map(b => ({start:instant(b.start,raw.date),end:instant(b.end,raw.date)})) : [],
    lunchStart: instant(raw.lunchStart,raw.date), active: raw.active === true, onLunch: raw.onLunch === true,
    legacyTimeZoneAssumed: raw.legacyTimeZoneAssumed || (raw.schemaVersion !== RECORD_VERSION && !raw.timeZone && source.some(iv => !/T.*(Z|[+-]\d{2}:\d{2})$/.test(iv.start)) ? Intl.DateTimeFormat().resolvedOptions().timeZone : null),
    schemaVersion: RECORD_VERSION, timeZone: raw.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    _updatedAt: Number.isSafeInteger(raw._updatedAt) && raw._updatedAt >= 0 ? raw._updatedAt : 0};
}
export function validateRecords(records) {
  if (!Array.isArray(records)) throw new Error('Некорректная история');
  const result = records.map(migrateRecord);
  if (new Set(result.map(r=>r.id)).size !== result.length) throw new Error('Повторяющиеся идентификаторы');
  return result;
}
export function mergeState(a, b) {
  const tombstones = {...a.tombstones};
  for (const [id, time] of Object.entries(b.tombstones || {})) if (/^[\w.-]{1,100}$/.test(id) && Number.isFinite(time)) tombstones[id] = Math.max(tombstones[id] || 0, time);
  const records = new Map();
  for (const record of [...a.records, ...b.records]) {
    const existing = records.get(record.id);
    if (!existing || record._updatedAt > existing._updatedAt || (record._updatedAt === existing._updatedAt && JSON.stringify(record) > JSON.stringify(existing))) records.set(record.id, record);
  }
  return {records:[...records.values()].filter(r => !(r.id in tombstones) || tombstones[r.id] < r._updatedAt), tombstones,
    settings: (b.settingsUpdatedAt || 0) > (a.settingsUpdatedAt || 0) ? b.settings : a.settings,
    settingsUpdatedAt: Math.max(a.settingsUpdatedAt || 0,b.settingsUpdatedAt || 0), schemaVersion: RECORD_VERSION};
}
