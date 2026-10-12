import { $, pad, fmt, signed, fmtHuman, fmtTimer, displayTime, escapeHTML } from "./utils.js";
import { getData, getSettings } from "./storage.js";
import { today, minBetween, periodBounds, inBounds } from "./time.js";
import {
  normalize,
  liveNormalized,
  liveTimerSeconds,
  lunchTotalSeconds,
  requiredMinutes
} from "./normalize.js";

let month = today().slice(0, 7);

export function getMonth() {
  return month;
}

export function setMonth(m) {
  month = m;
}

export function active() {
  return getData().find(
    x =>
      x &&
      x.active === true &&
      (
        (Array.isArray(x.intervals) &&
          x.intervals.some(i => i?.start && !i?.end)) ||
        (x.onLunch === true &&
          typeof x.lunchStart === "string" &&
          x.lunchStart)
      )
  );
}

export function doneToday() {
  return getData().find(
    x => x.date === today() && !x.active
  );
}

function todayEntry() {
  return active() || doneToday();
}

function updateLunchView(e) {
  const el = $("lunchView");
  if (!el) return;

  if (e) {
    const total = lunchTotalSeconds(e);
    const m = Math.floor(total / 60);
    el.textContent = fmt(m);
  } else {
    el.textContent = fmt(0);
  }
}

export function renderToday() {
  const settings = getSettings();
  const e = todayEntry();
  const a = active();

  $("todayText").textContent =
    new Date().toLocaleDateString("ru-RU", {
      weekday: "long",
      day: "numeric",
      month: "long"
    });

  $("startView").textContent = e ? normalize(e).start.slice(0, 5) : "—";
  $("normView").textContent = fmt(settings.norm);

  if (a) {
    const n = liveNormalized(a);

    $("statusBadge").textContent = a.onLunch ? "На обеде" : "Работаю";
    $("statusBadge").className = `badge ${a.onLunch ? "lunch" : "working"}`;
    $("timerCaption").textContent = a.onLunch ? "Таймер работы на паузе" : "Считается время работы";
    $("startBtn").disabled = true;
    $("startBtn").textContent = "▶ Начать работу";
    $("lunchBtn").disabled = false;
    $("finishBtn").disabled = false;
    $("lunchBtn").textContent = a.onLunch ? "▶ Продолжить работу" : "☕ Начать обед";
    $("timer").textContent = fmtTimer(liveTimerSeconds(a));
    $("grossView").textContent = fmt(n.gross);
    $("netView").textContent = fmt(n.net);
    updateLunchView(a);
    $("balanceView").textContent = signed(n.net - settings.norm);

  } else if (e) {
    const n = normalize(e);

    $("statusBadge").textContent = "День завершён";
    $("statusBadge").className = "badge done";
    $("timerCaption").textContent = "Рабочий день завершён";
    $("startBtn").disabled = false;
    $("startBtn").textContent = "▶ Продолжить работу";
    $("lunchBtn").disabled = true;
    $("finishBtn").disabled = true;
    $("timer").textContent = fmtTimer(liveTimerSeconds(e));
    $("grossView").textContent = fmt(n.gross);
    $("netView").textContent = fmt(n.net);
    updateLunchView(e);
    $("balanceView").textContent = signed(n.balance);

  } else {
    $("statusBadge").textContent = "Не работаю";
    $("statusBadge").className = "badge";
    $("timerCaption").textContent = "Сегодня ещё не начинал работу";
    $("startBtn").disabled = false;
    $("startBtn").textContent = "▶ Начать работу";
    $("lunchBtn").disabled = true;
    $("finishBtn").disabled = true;
    $("timer").textContent = "00:00:00";
    $("grossView").textContent = fmt(0);
    $("netView").textContent = fmt(0);
    updateLunchView(null);
    $("balanceView").textContent = signed(-settings.norm);
  }

  renderIntervals();
}

function renderIntervals() {
  const e = todayEntry();
  const box = $("todayIntervals");

  if (!e) {
    box.innerHTML = "";
    $("todayEmpty").style.display = "block";
    return;
  }

  $("todayEmpty").style.display = "none";

  const ints = e.intervals?.length ? e.intervals : [{start:e.start,end:e.end}];
  const events = ints.map(iv=>({...iv,label:"Работа"}));
  for (const pause of e.breaks || []) events.push({...pause,label:"Обед"});
  if(e.onLunch && e.lunchStart) events.push({start:e.lunchStart,end:null,label:"Обед"});
  events.sort((a,b)=>new Date(a.start)-new Date(b.start));
  const items=events.map(iv=>`<div class="interval-item"><div><b>${iv.label}</b><small>${displayTime(iv.start).slice(0,5)} — ${iv.end?displayTime(iv.end).slice(0,5):"сейчас"}</small></div><b>${iv.end?fmt(minBetween(iv.start,iv.end,e.date)):"Идёт"}</b></div>`);
  if(e.deductedLunch>0) items.push(`<div class="interval-item"><div><b>Обед внутри интервалов</b><small>Вычитается из рабочего времени</small></div><b>${fmt(e.deductedLunch)}</b></div>`);

  box.innerHTML = items.join("");
}

export function renderTable() {
  const list = getData()
    .filter(e => e.date?.startsWith(month) && !e.active)
    .map(normalize)
    .sort((a, b) => b.date.localeCompare(a.date));

  $("empty").style.display = list.length ? "none" : "block";

  $("rows").innerHTML =
    list.map(e =>
      `<tr>
        <td data-label="Дата">${e.date.split("-").reverse().join(".")}</td>
        <td data-label="Начало">${e.start.slice(0, 5)}</td>
        <td data-label="Конец">${e.end.slice(0, 5)}</td>
        <td data-label="Обед">${fmt(e.lunch)}</td>
        <td data-label="Интервалы">${fmt(e.gross)}</td>
        <td data-label="Отработано" class="net">${fmt(e.net)}</td>
        <td data-label="Баланс">${signed(e.balance)}</td>
        <td data-label="Действия">
          <button aria-label="Изменить запись" class="ghost edit" data-id="${escapeHTML(e.id)}">✎</button>
          <button aria-label="Удалить запись" class="ghost del" data-id="${escapeHTML(e.id)}">✕</button>
        </td>
      </tr>`
    ).join("");

  return list;
}

export function renderStats() {
  const settings = getSettings();
  const [a, b] = periodBounds($("period").value);

  const list = getData()
    .filter(e => inBounds(e.date, a, b))
    .map(normalize)
    .sort((a,b)=>a.date.localeCompare(b.date));

  const net = list.reduce((s, e) => s + e.net, 0);
  const req = requiredMinutes(a, b);
  const days = new Set(list.map(e=>e.date)).size;
  const avg = days ? net / days : 0;
  const elapsedEnd = new Date(Math.min(b.getTime(),new Date().getTime()));
  const elapsedReq = requiredMinutes(a,elapsedEnd);

  $("sDays").textContent = days;
  $("sNet").textContent = fmtHuman(net);
  $("sAvg").textContent = fmtHuman(avg);
  $("sBalance").textContent = signed(net - elapsedReq);
  $("requiredNorm").textContent = fmtHuman(req);
  $("requiredNormHint").textContent =
    `К текущей дате: ${fmtHuman(elapsedReq)} · План: ${settings.workDays.length} рабочих дней в неделю`;

  // Summary text
  const summaryEl = $("statsSummary");
  if (summaryEl) {
    if (list.length === 0) {
      summaryEl.textContent = "Нет данных за выбранный период";
    } else {
      const parts = [];
      parts.push(`Итого отработано ${fmtHuman(net)}`);
      parts.push(`в среднем ${fmtHuman(avg)} в день`);
      if (net >= elapsedReq) {
        parts.push(`переработка ${fmtHuman(net - elapsedReq)}`);
      } else {
        parts.push(`недоработка ${fmtHuman(elapsedReq - net)}`);
      }
      summaryEl.textContent = parts.join(" · ");
    }
  }

  const buckets=new Map();
  const yearly=$("period").value==="year";
  for(const entry of list) {
    const key=yearly?entry.date.slice(0,7):entry.date;
    const bucket=buckets.get(key) || {date:key,net:0};
    bucket.net+=entry.net;buckets.set(key,bucket);
  }
  drawChart([...buckets.values()].sort((a,b)=>a.date.localeCompare(b.date)),yearly);

}

function drawChart(list, yearly = false) {
  const settings = getSettings();
  const c = $("chart");
  const ctx = c.getContext("2d");
  const w = c.clientWidth;
  const h = c.clientHeight;
  const dpr = devicePixelRatio || 1;

  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const style = getComputedStyle(document.documentElement);
  const accentSolid = style.getPropertyValue("--accent").trim() || "#007aff";
  const textColor = style.getPropertyValue("--text-secondary").trim() || "rgba(255,255,255,0.55)";
  const lineColor = style.getPropertyValue("--text-muted").trim() || "rgba(255,255,255,0.3)";

  if (!list.length) {
    ctx.fillStyle = textColor;
    ctx.textAlign = "center";
    ctx.font = "14px Inter, sans-serif";
    ctx.fillText("Нет данных для графика", w / 2, h / 2);
    return;
  }

  const chartNorm = yearly ? 0 : settings.norm;
  const max = Math.max(chartNorm, ...list.map(e => e.net), 60);
  const px = 46;
  const py = 20;
  const base = h - 35;
  const uw = w - px * 2;
  const step = uw / list.length;

  const barGrad = ctx.createLinearGradient(0, base, 0, base - (h - py - 55));
  barGrad.addColorStop(0, accentSolid);
  barGrad.addColorStop(1, accentSolid + "88");

  list.forEach((e, i) => {
    const bh = e.net / max * (h - py - 55);
    const x = px + i * step + step * 0.2;
    const bw = Math.max(1, step * 0.65);

    ctx.fillStyle = barGrad;
    ctx.beginPath();
    ctx.roundRect(x, base - bh, bw, bh, 4);
    ctx.fill();

    ctx.fillStyle = textColor;
    ctx.font = "10px Inter, sans-serif";
    ctx.textAlign = "center";
    if(list.length<=12 || i%Math.ceil(list.length/12)===0) {
      const label=yearly?e.date.slice(5):e.date.slice(8);
      ctx.fillText(label, x+bw/2, base+17);
    }
  });

  ctx.fillStyle=textColor;
  ctx.textAlign="right";
  ctx.font="11px sans-serif";
  for(let i=0;i<=4;i++) {
    const minutes=max*i/4;
    ctx.fillText(`${Math.round(minutes/60)} ч`,px-8,base-minutes/max*(h-py-55)+4);
  }
  c.onmousemove=event=>{
    const rect=c.getBoundingClientRect();
    const index=Math.floor((event.clientX-rect.left-px)/step);
    c.title=list[index]?`${list[index].date}: ${fmtHuman(list[index].net)}`:"";
  };
  if(yearly) return;
  const ny = base - chartNorm / max * (h - py - 55);
  ctx.textAlign="left";
  ctx.fillText(`Норма ${fmt(chartNorm)}`,px+4,Math.max(12,ny-6));

  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(px, ny);
  ctx.lineTo(w - px, ny);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function renderAll() {
  renderToday();
  renderTable();

  if ($("statsScreen").classList.contains("active")) {
    renderStats();
  }
}

export function tick() {
  const a = active();
  const e = todayEntry();

  if (a) {
    const n = liveNormalized(a);

    $("timer").textContent = fmtTimer(liveTimerSeconds(a));
    $("grossView").textContent = fmt(n.gross);
    $("netView").textContent = fmt(n.net);
    updateLunchView(a);
    $("balanceView").textContent = signed(n.net - getSettings().norm);
    return;
  }

  if (e) {
    $("timer").textContent = fmtTimer(liveTimerSeconds(e));
    return;
  }

  $("timer").textContent = "00:00:00";
}