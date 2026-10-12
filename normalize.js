import { displayTime, fmtTimer } from "./utils.js";
import { getSettings } from "./storage.js";
import { diffSec, elapsedFromStart, stamp } from "./time.js";

function intervalsOf(e) {
  return Array.isArray(e.intervals) && e.intervals.length ? e.intervals : [{start:e.start,end:e.end}];
}
function deduction(e) {
  if (Number.isFinite(e.deductedLunch)) return Math.max(0,e.deductedLunch);
  // Compatibility for callers and untouched legacy records; persistence migrates this explicitly.
  return e.active || Object.hasOwn(e,"onLunch") || intervalsOf(e).length > 1 ? 0 : Math.max(0,Number(e.lunch)||0);
}
function workSeconds(e, live = false) {
  return intervalsOf(e).reduce((sum, iv) => sum + (!iv?.start ? 0 : iv.end ? diffSec(iv.start,iv.end,e.date) : live && !e.onLunch ? elapsedFromStart(iv.start) : 0),0);
}
export function liveTimerSeconds(e) {
  return Math.max(0,workSeconds(e,e.active) - deduction(e)*60);
}
export function lunchTotalSeconds(e) {
  return Math.max(0,Number(e.lunch)||0)*60 + (e.onLunch && e.lunchStart ? diffSec(e.lunchStart,stamp(),e.date) : 0);
}
export function normalize(e) {
  const intervals = intervalsOf(e);
  const gross = workSeconds(e,e.active)/60;
  const lunch = lunchTotalSeconds(e)/60;
  const net = Math.max(0,gross-deduction(e));
  return {...e,intervals,gross,lunch,net,balance:net-getSettings().norm,start:displayTime(intervals[0]?.start),end:displayTime(intervals.at(-1)?.end)};
}
export function liveNormalized(e) {
  const gross = workSeconds(e,true)/60;
  const lunch = lunchTotalSeconds(e)/60;
  return {gross,lunch,net:Math.max(0,gross-deduction(e))};
}

export function requiredMinutes(a, b) {
  const settings = getSettings();
  let total = 0;
  const d = new Date(a);

  while (d <= b) {
    if (settings.workDays.includes(d.getDay())) {
      total += settings.norm;
    }
    d.setDate(d.getDate() + 1);
  }

  return total;
}