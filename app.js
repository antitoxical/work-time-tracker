import { setupDialogs } from "./dialogs.js";
import { getSyncStatus, syncFromSupabase } from "./storage.js";
import { renderAll, tick, renderStats } from "./render.js";
import { setupHandlers } from "./handlers.js";
import { initTheme } from "./theme.js";
import { setupSupabaseAuth } from "./supabase-auth.js";
import { initCalendarView, renderCalendarGrid } from "./calendar-view.js";

console.log("[app] v11 loaded");

window._renderCalendarGrid = renderCalendarGrid;

window.addEventListener("tracker:theme",()=>{if(document.getElementById("statsScreen").classList.contains("active")) renderStats();});
initTheme();
setupHandlers();
setupDialogs();
initCalendarView();
renderAll();
tick();
setupSupabaseAuth();

window.addEventListener("tracker:change",()=>{
  renderAll(); renderCalendarGrid();
  const status=document.getElementById("saveStatus");
  if(status) status.textContent=getSyncStatus();
});
document.getElementById("saveStatus").textContent=getSyncStatus();
window.addEventListener("tracker:account",()=>{
  for(const modal of document.querySelectorAll(".modal")) modal.classList.add("hidden");
});
document.getElementById("retrySync").onclick=()=>void syncFromSupabase();
setInterval(tick, 1000);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(error=>console.warn("Service worker:",error));
}
