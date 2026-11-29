import { $, pad, fmt, signed, timeInputValue, combineStamp, displayTime } from "./utils.js";
import { getData, setData, getSettings, setSettings, save, exportBackup, importBackup, withStoreLock, recoveryCopies, recoveryCopy, backupBeforeClear } from "./storage.js";
import { today, stamp, minBetween, parseStamp, diffSec, dateKey } from "./time.js";
import { normalize } from "./normalize.js";
import {
  active,
  doneToday,
  getMonth,
  setMonth,
  renderAll,
  renderTable,
  renderStats,
  renderToday
} from "./render.js";

let editingVersion = null;

function renderCalendarGrid() {
  if (window._renderCalendarGrid) window._renderCalendarGrid();
}

function endStamp(date, raw, nextDay) {
  const d = new Date(`${date}T12:00:00`);
  if (nextDay) d.setDate(d.getDate()+1);
  const day = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  return combineStamp(day,raw);
}

function deleteFromHistory(btn) {
  if(!confirm("Удалить эту запись?")) return;
  setData(getData().filter(x=>String(x.id)!==String(btn.dataset.id)));
  save();renderAll();renderCalendarGrid();
}

export function setupHandlers() {

  // Delete + Edit from table
  document.addEventListener("click", ev => {
    if(ev.target.closest(".del")) {
      void withStoreLock(()=>deleteFromHistory(ev.target.closest(".del")));
      return;
    }
    const editBtn = ev.target.closest(".edit");
    if (editBtn) {
      openEdit(editBtn.dataset.id);
    }
  });

  // Edit modal
  document.querySelectorAll(".closeEdit").forEach(btn => {
    btn.onclick = closeEdit;
  });

  $("addIntervalBtn").onclick = () => {
    const rows = [...document.querySelectorAll(".edit-row")];
    const ints = rows.map(row => {
      const date=row.querySelector(".edit-start-date").value || $("editDate").value;
      const startRaw=row.querySelector(".edit-start").value;
      const endRaw=row.querySelector(".edit-end").value;
      return { start:startRaw?combineStamp(date,startRaw):"", end:endRaw?endStamp(date,endRaw,row.querySelector(".edit-next-day").checked):"" };
    });
    ints.push({ start: "", end: "" });
    renderEditIntervals(ints);
  };

  $("editDate").onfocus=()=>{$("editDate").dataset.previous=$("editDate").value;};
  $("editDate").onchange=()=>{
    const previous=$("editDate").dataset.previous;
    if(previous) {
      const offset=(Date.parse($("editDate").value)-Date.parse(previous))/86400000;
      for(const input of document.querySelectorAll(".edit-start-date")) {
        const d=new Date(`${input.value}T12:00:00`);d.setDate(d.getDate()+offset);input.value=dateKey(d);
      }
    }
    $("editDate").dataset.previous=$("editDate").value;
  };
  $("editForm").onsubmit = ev => {ev.preventDefault();void withStoreLock(()=>handleEditSubmit(ev));};

  // Manual form
  $("manualForm").onsubmit = ev => {ev.preventDefault();void withStoreLock(()=>handleManualSubmit(ev));};

  // Main actions
  $("startBtn").onclick = () => void withStoreLock(handleStart);
  $("lunchBtn").onclick = () => void withStoreLock(handleLunch);
  $("finishBtn").onclick = () => void withStoreLock(handleFinish);

  // Settings
  $("settingsBtn").onclick = openSettings;
  $("closeSettings").onclick = () => $("settingsModal").classList.add("hidden");
  $("saveSettings").onclick = () => void withStoreLock(handleSaveSettings);
  $("clearBtn").onclick = () => void withStoreLock(handleClear);
  $("exportBtn").onclick = handleExport;
  function downloadBackup(text,name) {
    const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $("backupBtn").onclick = ()=>downloadBackup(exportBackup(),"work-time-backup.json");
  $("downloadRecovery").onclick = ()=>{
    const id=$("recoveryCopies").value;
    if(id) downloadBackup(recoveryCopy(id),`work-time-recovery-${id}.json`);
  };
  $("importBackup").onchange = async ev => {
    const file=ev.target.files[0]; if(!file) return;
    if(!confirm("Восстановить историю из файла? Текущая копия будет сохранена отдельно.")) return;
    try { const text=await file.text(); if(await withStoreLock(()=>importBackup(text))) { renderAll();renderCalendarGrid(); } }
    catch(error) {alert(`Не удалось восстановить: ${error.message}`);}
    ev.target.value="";
  };

  // Period / Month
  $("period").onchange = renderStats;

  const MONTHS_RU = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

  function updateMonthLabel() {
    const m = getMonth();
    const [y, mo] = m.split("-");
    $("monthLabel").textContent = `${MONTHS_RU[Number(mo) - 1]} ${y}`;
  }

  $("prevMonth").onclick = () => {
    const d = new Date(`${getMonth()}-01T12:00:00`);
    d.setMonth(d.getMonth() - 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    updateMonthLabel();
    renderTable();
  };

  $("nextMonth").onclick = () => {
    const d = new Date(`${getMonth()}-01T12:00:00`);
    d.setMonth(d.getMonth() + 1);
    setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
    updateMonthLabel();
    renderTable();
  };

  updateMonthLabel();

  // Tabs
  document.querySelectorAll(".tab").forEach(b => {
    b.onclick = () => {
      document.querySelectorAll(".tab").forEach(x => x.classList.remove("active"));
      document.querySelectorAll(".screen").forEach(x => x.classList.remove("active"));

      b.classList.add("active");
      $(`${b.dataset.screen}Screen`).classList.add("active");

      if (b.dataset.screen === "calendar") renderCalendarGrid();
      if (b.dataset.screen === "stats") renderStats();
      if (b.dataset.screen === "history") renderTable();
    };
  });

  // Resize
  window.addEventListener("resize", () => {
    if ($("statsScreen").classList.contains("active")) renderStats();
  });
}

export function openEdit(id) {
  const e = getData().find(x => String(x.id) === String(id));
  if (!e) return;

  editingVersion=e._updatedAt;
  $("editModal").querySelector("h2").textContent = "Изменить запись";
  $("editDeductLunch").checked = (e.deductedLunch || 0) > 0;
  $("editId").value = e.id;
  $("editDate").value = e.date;
  $("editLunch").value = Number(e.lunch) || 0;

  const ints =
    Array.isArray(e.intervals) && e.intervals.length
      ? e.intervals
      : [{ start: e.start, end: e.end }];

  renderEditIntervals(ints);
  $("editModal").classList.remove("hidden");
}

export function renderEditIntervals(ints) {
  $("editIntervals").innerHTML =
    ints.map((i, n) =>
      `<div class="edit-row">
        <label>
          Начало
          <input type="time" class="edit-start" value="${timeInputValue(i.start)}">
        </label>
        <label>
          Конец
          <input type="time" class="edit-end" value="${timeInputValue(i.end)}">
        </label>
        <button type="button" class="ghost remove-interval" aria-label="Удалить интервал">✕</button>
        <label class="interval-date">Дата интервала<input type="date" class="edit-start-date" value="${i.start && i.start.includes('T') ? dateKey(new Date(i.start)) : $("editDate").value}"></label>
        <label class="checkbox-label overnight"><input type="checkbox" class="edit-next-day" ${i.end && parseStamp(i.end) >= parseStamp(i.start) && new Date(i.end).getDate() !== new Date(i.start).getDate() ? 'checked' : ''}> Конец на следующий день</label>
      </div>`
    ).join("");

  document.querySelectorAll(".remove-interval").forEach(btn => {
    btn.onclick = () => {
      const rows = [...document.querySelectorAll(".edit-row")];
      if (rows.length <= 1) {
        alert("Должен остаться хотя бы один интервал.");
        return;
      }
      btn.closest(".edit-row")?.remove();
    };
  });
}

function closeEdit() {
  $("editModal").classList.add("hidden");
}

function handleEditSubmit(ev) {
  ev.preventDefault();

  const id = $("editId").value;
  const isEdit = !!id;
  const obj = isEdit ? getData().find(x => String(x.id) === String(id)) : null;
  if (isEdit && !obj) {alert("Запись удалена в другой вкладке.");return;}
  if (obj && obj._updatedAt!==editingVersion && !confirm("Запись изменена в другой вкладке или устройстве. Сохранить поверх новой версии? Предыдущая копия останется в резервных копиях.")) return;

  const date = $("editDate").value;
  if (!date) { alert("Укажите дату."); return; }

  const rows = [...document.querySelectorAll(".edit-row")];
  const ints = [];

  for (const row of rows) {
    const startRaw = row.querySelector(".edit-start").value;
    const endRaw = row.querySelector(".edit-end").value;

    if (!startRaw || (!endRaw && !(obj?.active && !obj.onLunch && row === rows.at(-1)))) {
      alert("Укажите начало и конец каждого интервала.");
      return;
    }

    const intervalDate=row.querySelector(".edit-start-date").value || date;
    const start = combineStamp(intervalDate, startRaw);
    const end = endRaw ? endStamp(intervalDate, endRaw, row.querySelector(".edit-next-day").checked) : null;

    if (end && diffSec(start,end) < 60) {
      alert("Конец должен быть позже начала минимум на минуту. Для ночной смены отметьте следующий день.");
      return;
    }

    ints.push({ start, end });
  }

  if (!ints.length) { alert("Добавьте хотя бы один интервал."); return; }

  // Check overlapping intervals
  const sorted = [...ints].sort((a, b) => parseStamp(a.start) - parseStamp(b.start));
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = parseStamp(sorted[i - 1].end);
    const currStart = parseStamp(sorted[i].start);
    if (!sorted[i - 1].end || currStart < prevEnd) {
      const prevIdx = ints.indexOf(sorted[i - 1]) + 1;
      const currIdx = ints.indexOf(sorted[i]) + 1;
      alert(`Интервалы ${prevIdx} и ${currIdx} пересекаются.`);
      return;
    }
  }

  ints.splice(0,ints.length,...sorted);
  const lunch = Math.max(0, Number($("editLunch").value) || 0);
  const deductedLunch = $("editDeductLunch").checked ? lunch : 0;
  const gross = ints.reduce((sum, i) => sum + minBetween(i.start, i.end), 0);

  if (deductedLunch > gross && !ints.some(i=>!i.end)) {
    alert("Обед не может быть больше рабочего времени.");
    return;
  }

  const duplicate = getData().find(
    x => x.date === date && String(x.id) !== String(id)
  );

  if (duplicate) {
    if (!confirm("За эту дату уже есть запись. Заменить её?")) return;
    setData(getData().filter(x => String(x.id) !== String(duplicate.id)));
  }

  if (isEdit && obj) {
    obj.date = date;
    obj.intervals = ints;
    obj.lunch = lunch;
    obj.deductedLunch = deductedLunch;
    obj.isZeroDay = false;
    obj.breaks = [];
    obj.start = ints[0].start;
    obj.end = ints.at(-1).end;
    obj.active = ints.some(i=>!i.end);
    delete obj.onLunch;
    delete obj.lunchStart;
  } else {
    getData().push({
      id: crypto.randomUUID(),
      date, start: ints[0].start, end: ints.at(-1).end, lunch, deductedLunch,
      intervals: ints,
      active: false
    });
  }

  if (!save()) return;
  closeEdit();
  renderAll();
  renderCalendarGrid();
}

function handleManualSubmit(ev) {
  ev.preventDefault();

  const date = $("mDate").value;
  const startRaw = $("mStart").value;
  const endRaw = $("mEnd").value;
  const lunch = Math.max(0, Number($("mLunch").value) || 0);

  if (!date || !startRaw || !endRaw) {
    alert("Заполните дату, начало и конец.");
    return;
  }

  const start = combineStamp(date, startRaw);
  const end = endStamp(date, endRaw, $("mNextDay").checked);

  if (diffSec(start,end) < 60) {
    alert("Конец должен быть позже начала минимум на минуту. Для ночной смены отметьте следующий день.");
    return;
  }

  const gross = minBetween(start, end);

  if (lunch > gross) {
    alert("Обед не может быть больше рабочего времени.");
    return;
  }

  const existing = getData().find(x => x.date === date);
  if (existing?.active) { alert("За эту дату уже идёт смена. Завершите или измените её."); return; }

  if (existing) {
    if (!confirm("За эту дату уже есть запись. Заменить её?")) return;
    setData(getData().filter(x => x !== existing));
  }

  getData().push({
    id: crypto.randomUUID(),
    date, start, end, lunch, deductedLunch: lunch,
    intervals: [{ start, end }],
    active: false
  });

  if (!save()) return;
  $("manualForm").reset();
  $("mLunch").value = 60;
  renderAll();
  renderCalendarGrid();
}

function handleStart() {
  if (active()) { alert("Рабочий день уже идёт."); return; }

  const start = stamp();
  const finished = doneToday();

  if (finished) {
    const ints =
      Array.isArray(finished.intervals) && finished.intervals.length
        ? finished.intervals
        : [{ start: finished.start, end: finished.end }];

    if (finished.isZeroDay) ints.length = 0;
    finished.isZeroDay = false;
    ints.push({ start, end: null });
    finished.intervals = ints;
    finished.start = ints[0].start;
    finished.end = null;
    finished.active = true;
    finished.onLunch = false;
    finished.lunchStart = null;
    save();
    renderAll();
    renderCalendarGrid();
    return;
  }

  getData().push({
    id: crypto.randomUUID(),
    date: today(),
    start, end: null, lunch: 0, deductedLunch: 0, breaks: [],
    intervals: [{ start, end: null }],
    active: true,
    onLunch: false,
    lunchStart: null
  });

  save();
  renderAll();
  renderCalendarGrid();
}

function handleLunch() {
  const e = active();
  if (!e) return;

  const now = stamp();

  if (!e.onLunch) {
    const current = e.intervals?.find(i => i.start && !i.end);
    if (current) current.end = now;

    e.onLunch = true;
    e.lunchStart = now;
  } else {
    const lunchMinutes = diffSec(e.lunchStart, now)/60;
    e.lunch = Math.max(0, Number(e.lunch) || 0) + lunchMinutes;
    (e.breaks ||= []).push({start:e.lunchStart,end:now});

    e.intervals.push({ start: now, end: null });
    e.onLunch = false;
    e.lunchStart = null;
  }

  save();
  renderAll();
  renderCalendarGrid();
}

function handleFinish() {
  const e = active();
  if (!e) return;
  if (!confirm("Завершить рабочий день?")) return;

  const now = stamp();

  if (e.onLunch) {
    const lunchMinutes = diffSec(e.lunchStart, now)/60;
    e.lunch = Math.max(0, Number(e.lunch) || 0) + lunchMinutes;
    (e.breaks ||= []).push({start:e.lunchStart,end:now});
    e.onLunch = false;
    e.lunchStart = null;
  }

  const current = e.intervals?.find(i => i.start && !i.end);
  if (current) current.end = now;

  e.active = false;
  e.start = e.intervals?.[0]?.start || e.start;
  e.end = e.intervals?.at(-1)?.end || now;

  save();
  renderAll();
  renderCalendarGrid();
}

function openSettings() {
  $("normInput").value = getSettings().norm / 60;
  $("exportMonth").value = getMonth();

  [...$("workDays").querySelectorAll("input")].forEach(o => {
    o.checked = getSettings().workDays.includes(Number(o.value));
  });

  const copies=recoveryCopies();
  $("recoveryCopies").replaceChildren(...copies.map(copy=>new Option(copy.label,copy.id)));
  $("recoverySection").hidden=!copies.length;
  $("settingsModal").classList.remove("hidden");
}

function handleSaveSettings() {
  const h = Number($("normInput").value);
  const days = [...$("workDays").querySelectorAll("input:checked")].map(o => Number(o.value));

  if (!Number.isFinite(h) || h < 0 || h > 24 || !days.length) {
    alert("Укажите норму и хотя бы один рабочий день.");
    return;
  }

  setSettings({ norm: Math.round(h * 60), workDays: days });
  $("settingsModal").classList.add("hidden");
  renderAll();
  renderCalendarGrid();
}

function handleClear() {
  if (confirm("Удалить все рабочие дни?")) {
    if(!backupBeforeClear()) {alert("Удаление отменено: не удалось создать резервную копию.");return;}
    setData([]);
    if(!save()) return;
    $("settingsModal").classList.add("hidden");
    renderAll();
    renderCalendarGrid();
  }
}

function handleExport() {
  const monthInput = $("exportMonth");
  if (!monthInput.reportValidity()) return;
  const month = monthInput.value;
  const list = getData()
    .filter(e => !e.active && e.date?.slice(0, 7) === month)
    .map(normalize)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!list.length) {
    alert("За выбранный месяц нет завершённых записей для экспорта.");
    return;
  }

  const header = ["Дата", "Интервалы", "Обед", "На работе", "Отработано", "Баланс"];

  const dataRows = list.map(e => [
    e.date,
    e.intervals.map(i => `${displayTime(i.start)}-${displayTime(i.end)}`).join(", "),
    fmt(e.lunch), fmt(e.gross), fmt(e.net), signed(e.balance)
  ]);

  const total = list.reduce((s, e) => s + e.net, 0);
  const summaryRows = [
    [`${month} — итого`, "", "", "", fmt(total), ""],
    [`${month} — среднее/день`, "", "", "", fmt(total / list.length), ""]
  ];

  const rows = [header, ...dataRows, [], ...summaryRows];

  const csv =
    "\uFEFF" +
    rows.map(row =>
      row.map(value =>
        `"${String(value).replaceAll('"', '""')}"`
      ).join(";")
    ).join("\n");

  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `work-time-${month}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
