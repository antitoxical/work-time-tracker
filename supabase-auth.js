import { $ } from "./utils.js";
import { syncFromSupabase, switchAccount, getSyncStatus } from "./storage.js";
import { renderAll } from "./render.js";
import {
  isConfigured,
  setConfig,
  clearConfig,
  initSupabase,
  signIn,
  signUp,
  signOut,
  getUserId
} from "./supabase.js";

function renderCalendarGrid() {
  if (window._renderCalendarGrid) window._renderCalendarGrid();
}

function msg(text, isError) {
  const el = $("authMessage");
  el.textContent = text;
  el.style.color = isError ? "var(--danger-text)" : "var(--success)";
}

function updateUI() {
  const configDiv = $("supabaseConfig");
  const authDiv = $("authSection");
  const statusEl = $("authStatus");
  const formEl = $("authForm");
  const actionsEl = $("authActions");

  if (!isConfigured()) {
    configDiv.style.display = "";
    authDiv.style.display = "none";
    return;
  }

  configDiv.style.display = "none";
  authDiv.style.display = "";

  if (getUserId()) {
    statusEl.textContent = getSyncStatus();
    statusEl.className = `auth-status ${getSyncStatus().startsWith("Ошибка") ? "disconnected" : "connected"}`;
    formEl.style.display = "none";
    actionsEl.style.display = "";
  } else {
    statusEl.textContent = "Не авторизован";
    statusEl.className = "auth-status disconnected";
    formEl.style.display = "";
    actionsEl.style.display = "none";
  }
}

async function handleAuthChange(uid) {
  switchAccount(uid);
  renderAll();
  renderCalendarGrid();
  if(uid) {
    msg("Синхронизация данных...");
    await syncFromSupabase();
    renderAll();
    renderCalendarGrid();
    msg(getSyncStatus(),getSyncStatus().startsWith("Ошибка"));
  }
  updateUI();
}

export function setupSupabaseAuth() {
  const { url, key } = {
    url: localStorage.getItem("workTimeSupabaseUrl") || "",
    key: localStorage.getItem("workTimeSupabaseKey") || ""
  };

  if (url && key) {
    $("sbUrl").value = url;
    $("sbKey").value = key;
  }

  $("sbSaveConfig").onclick = async () => {
    const url = $("sbUrl").value.trim();
    const key = $("sbKey").value.trim();

    if (!url || !key) {
      msg("Заполните оба поля", true);
      return;
    }

    setConfig(url, key);
    msg("Подключение...");

    const uid = await initSupabase(handleAuthChange);

    await handleAuthChange(uid);
    if (!uid) msg("Подключено. Войдите для синхронизации.", false);

    updateUI();
  };

  $("authSignIn").onclick = async () => {
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;

    if (!email || !password) {
      msg("Введите email и пароль", true);
      return;
    }

    msg("Вход...");
    const result = await signIn(email, password);

    if (result.error) {
      msg(result.error, true);
    } else {
      msg("");
      $("authPassword").value = "";
    }
  };

  $("authSignUp").onclick = async () => {
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;

    if (!email || !password) {
      msg("Введите email и пароль", true);
      return;
    }

    if (password.length < 6) {
      msg("Пароль должен быть не менее 6 символов", true);
      return;
    }

    msg("Регистрация...");
    const result = await signUp(email, password);

    if (result.error) {
      msg(result.error, true);
    } else if (result.needsConfirm) {
      msg("Проверьте email для подтверждения", false);
    } else {
      msg("");
      $("authPassword").value = "";
    }
  };

  $("authSignOut").onclick = async () => {
    await signOut();
    clearConfig();
    switchAccount(null);
    renderAll();
    renderCalendarGrid();
    $("sbUrl").value = "";
    $("sbKey").value = "";
    $("authPassword").value = "";
    msg("");
    updateUI();
  };

  for(const id of ['sbSaveConfig','authSignIn','authSignUp','authSignOut']) {
    const button=$(id), action=button.onclick;
    button.onclick=async()=>{
      button.disabled=true;
      try {await action();}
      catch(error) {msg(error.message || "Не удалось выполнить запрос",true);}
      finally {button.disabled=false;updateUI();}
    };
  }
  window.addEventListener('tracker:change',updateUI);
  if (isConfigured()) {
    initSupabase(handleAuthChange).then(handleAuthChange).catch(error=>msg(error.message,true));
  } else {
    updateUI();
  }
}
