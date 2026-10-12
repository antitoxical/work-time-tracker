import { $, pad, fmt, signed, fmtHuman } from "./utils.js";
import { getData, setData, getSettings, save, withStoreLock } from "./storage.js";
import { today } from "./time.js";
import { openEdit, renderEditIntervals } from "./handlers.js";
import { renderAll } from "./render.js";
import { normalize } from "./normalize.js";

let calendar = null;
let selectedDate = null;

export function initCalendarView() {
  try {
    const calEl = document.getElementById("fullCalendar");
    if (!calEl || typeof FullCalendar === "undefined") {
      console.warn("FullCalendar not loaded");
      return;
    }

    calendar = new FullCalendar.Calendar(calEl, {
      initialView: "dayGridMonth",
      locale: "ru",
      firstDay: 1,
      height: "auto",
      headerToolbar: {
        left: "prev,next today",
        center: "title",
        right: "dayGridMonth"
      },
      buttonText: {
        today: "Сегодня",
        month: "Месяц"
      },
      dateClick: function (info) {
        selectedDate = info.dateStr;

        document.querySelectorAll(".fc-day-selected").forEach(el => el.classList.remove("fc-day-selected"));
        info.dayEl.classList.add("fc-day-selected");

        showDayDetail(info.dateStr);
      },
      eventClick: function (info) {
        selectedDate = info.event.startStr;

        document.querySelectorAll(".fc-day-selected").forEach(el => el.classList.remove("fc-day-selected"));
        const cell = document.querySelector(`[data-date="${info.event.startStr}"]`);
        if (cell) cell.classList.add("fc-day-selected");

        showDayDetail(info.event.startStr);
      },
      events: getCalendarEvents(),
      eventDisplay: "block",
      dayMaxEvents: 2,
    });

    calendar.render();

    const closeBtn = $("calDetailClose");
    if (closeBtn) closeBtn.onclick = () => {
      selectedDate = null;
      $("calDayDetail").classList.add("hidden");
      document.querySelectorAll(".fc-day-selected").forEach(el => el.classList.remove("fc-day-selected"));
    };

    const addBtn = $("calAddEntry");
    if (addBtn) addBtn.onclick = () => {
      if (!selectedDate) return;
      openAddForDate(selectedDate);
    };

    const markBtn = $("calMarkDay");
    if (markBtn) markBtn.onclick = () => {
      if (!selectedDate) return;
      void withStoreLock(()=>markDayAsWorked(selectedDate));
    };

  } catch (e) {
    console.warn("FullCalendar init error:", e);
  }
}

function getCalendarEvents() {
  const data = getData();
  const settings = getSettings();
  const events = [];

  for (const entry of data) {
    if (entry.active) {
      events.push({
        title: "Идёт…",
        start: entry.date,
        color: "#007aff",
        textColor: "#fff",
        classNames: ["fc-event-active"],
      });
    } else if (entry.isZeroDay) {
      events.push({
        title: "Рабочий",
        start: entry.date,
        color: "rgba(142, 142, 147, 0.12)",
        textColor: "var(--text-secondary)",
        borderColor: "rgba(142, 142, 147, 0.25)",
        classNames: ["fc-event-zero"],
      });
    } else {
      const n = normalize(entry);
      const mins = n.net;
      const h = Math.floor(Math.round(mins) / 60);
      const m = Math.round(mins) % 60;
      const isOk = mins >= settings.norm;

      events.push({
        title: `${h}:${pad(m)}`,
        start: entry.date,
        color: isOk ? "rgba(52, 199, 89, 0.15)" : "rgba(255, 149, 0, 0.15)",
        textColor: isOk ? "var(--success)" : "var(--amber)",
        borderColor: isOk ? "rgba(52, 199, 89, 0.3)" : "rgba(255, 149, 0, 0.3)",
        classNames: [isOk ? "fc-event-ok" : "fc-event-warn"],
        extendedProps: {
          entryId: entry.id,
          net: mins,
          start: n.start,
          end: n.end,
          lunch: n.lunch,
          balance: n.balance,
        }
      });
    }
  }

  return events;
}

export function renderCalendarGrid() {
  if (calendar) {
    calendar.removeAllEvents();
    calendar.addEventSource(getCalendarEvents());
    if (selectedDate && !$("calDayDetail").classList.contains("hidden")) showDayDetail(selectedDate);
  }
}

function showDayDetail(dateStr) {
  try {
    const data = getData();
    const settings = getSettings();
    const entries = data.filter(e => e.date === dateStr);
    const panel = $("calDayDetail");
    const content = $("calDetailContent");

    if (!panel || !content) return;

    const d = new Date(dateStr + "T12:00:00");
    const dow = d.getDay();
    const DAYS_FULL = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
    const MONTHS_RU = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    const dateEl = $("calDetailDate");
    if (dateEl) dateEl.textContent = `${DAYS_FULL[dow]}, ${d.getDate()} ${MONTHS_RU[d.getMonth()]}`;

    panel.classList.remove("hidden");

    // Show/hide mark button
    const markBtn = $("calMarkDay");
    if (markBtn) markBtn.style.display = entries.length ? "none" : "";

    if (!entries.length) {
      content.innerHTML = `
        <div class="cal-detail-empty">
          <div class="cal-detail-empty-icon">📋</div>
          <div>Нет записей</div>
          <div class="cal-detail-empty-hint">Нажмите «+» или «Отметить как рабочий день»</div>
        </div>`;
      return;
    }

    const parts = [];
    for (const entry of entries) {
      const n = normalize(entry);
      const isZero = entry.isZeroDay;
      const statusClass = isZero ? "zero" : (entry.active ? "active" : (n.net >= settings.norm ? "ok" : "partial"));
      const statusText = isZero ? "Рабочий день (0ч)" : (entry.active ? "В процессе" : (n.net >= settings.norm ? "Норма выполнена" : "Неполный день"));

      parts.push(`
        <div class="cal-detail-entry">
          <div class="cal-detail-status ${statusClass}">${statusText}</div>
          ${isZero ? `
            <div class="cal-detail-zero-hint">День отмечен как рабочий без трекинга времени</div>
          ` : `
          <div class="cal-detail-grid">
            <div class="cal-detail-cell">
              <span class="cal-detail-label">Начало</span>
              <span class="cal-detail-value">${n.start}</span>
            </div>
            <div class="cal-detail-cell">
              <span class="cal-detail-label">Конец</span>
              <span class="cal-detail-value">${entry.active ? "…" : n.end}</span>
            </div>
            <div class="cal-detail-cell">
              <span class="cal-detail-label">Обед</span>
              <span class="cal-detail-value">${fmtHuman(n.lunch)}</span>
            </div>
            <div class="cal-detail-cell">
              <span class="cal-detail-label">Отработано</span>
              <span class="cal-detail-value ${statusClass}">${fmtHuman(n.net)}</span>
            </div>
          </div>
          <div class="cal-detail-row">
            <span class="cal-detail-label">Баланс за день</span>
            <span class="cal-detail-value">${signed(n.balance)}</span>
          </div>
          `}
          <div class="cal-detail-actions">
            <button class="ghost cal-edit-btn" data-id="${entry.id}">✎ Изменить</button>
            <button class="ghost cal-del-btn" data-id="${entry.id}">✕ Удалить</button>
          </div>
        </div>
      `);
    }

    content.innerHTML = parts.join("");

    content.querySelectorAll(".cal-edit-btn").forEach(btn => {
      btn.onclick = () => {
        openEdit(btn.dataset.id);
      };
    });

    content.querySelectorAll(".cal-del-btn").forEach(btn => {
      btn.onclick = () => void withStoreLock(() => {
        if (!confirm("Удалить эту запись?")) return;
        setData(getData().filter(x => String(x.id) !== String(btn.dataset.id)));
        save();
        renderAll();
        showDayDetail(dateStr);
        renderCalendarGrid();
      });
    });
  } catch (e) {
    console.warn("Day detail error:", e);
  }
}

function openAddForDate(dateStr) {
  openQuickAdd(dateStr);
}

function openQuickAdd(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  const DAYS = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

  $("editId").value = "";
  $("editDate").value = dateStr;
  $("editLunch").value = "60";
  $("editDeductLunch").checked = true;

  renderEditIntervals([{ start: "", end: "" }]);

  const modal = $("editModal");
  modal.classList.remove("hidden");

  const titleEl = modal.querySelector("h2");
  if (titleEl) titleEl.textContent = `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;

  const startInput = modal.querySelector(".edit-start");
  if (startInput) setTimeout(() => startInput.focus(), 100);
}

function markDayAsWorked(dateStr) {
  const data = getData();
  const existing = data.find(e => e.date === dateStr);

  if (existing) {
    if (!confirm("За этот день уже есть запись. Отметить как рабочий (0 часов)? Это заменит существующую запись.")) return;
    setData(data.filter(e => e.date !== dateStr));
  }

  const stamp = dateStr + "T00:00:00";
  getData().push({
    id: crypto.randomUUID(),
    date: dateStr,
    start: stamp,
    end: stamp,
    lunch: 0,
    intervals: [{ start: stamp, end: stamp }],
    active: false,
    isZeroDay: true
  });

  save();
  renderAll();
  renderCalendarGrid();
  showDayDetail(dateStr);
}
