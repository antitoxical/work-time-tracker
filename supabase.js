const SB_URL_KEY = "workTimeSupabaseUrl";
const SB_KEY_KEY = "workTimeSupabaseKey";

let client = null;
let userId = null;
let subscription = null;
let clientGeneration = 0;

function getConfig() {
  return {
    url: localStorage.getItem(SB_URL_KEY) || "",
    key: localStorage.getItem(SB_KEY_KEY) || ""
  };
}

export function setConfig(url, key) {
  resetClient();
  localStorage.setItem(SB_URL_KEY, url);
  localStorage.setItem(SB_KEY_KEY, key);
}

export function clearConfig() {
  localStorage.removeItem(SB_URL_KEY);
  localStorage.removeItem(SB_KEY_KEY);
  resetClient();
}

function resetClient() {
  subscription?.unsubscribe();
  subscription=null;
  clientGeneration++;
  client=null;
  userId=null;
}

export function isConfigured() {
  const { url, key } = getConfig();
  return !!(url && key && window.supabase);
}

function getClient() {
  if (client) return client;
  const { url, key } = getConfig();
  if (!url || !key || !window.supabase) return null;
  client = window.supabase.createClient(url, key);
  return client;
}

export function getUserId() {
  return userId;
}

export async function initSupabase(onAuthChange) {
  if (!isConfigured()) return null;

  const sb = getClient();
  if (!sb) return null;

  const generation=clientGeneration;
  subscription?.unsubscribe();
  const {data,error}=await sb.auth.getSession();
  if(generation!==clientGeneration) return null;
  if(error) throw error;
  userId=data.session?.user?.id || null;
  subscription=sb.auth.onAuthStateChange((_event,session)=>{
    if(generation!==clientGeneration) return;
    userId=session?.user?.id || null;
    // Supabase warns against awaiting API calls inside its auth callback.
    setTimeout(()=>{if(generation===clientGeneration && onAuthChange) void onAuthChange(userId);},0);
  }).data.subscription;

  return userId;
}

export async function signIn(email, password) {
  const sb = getClient();
  if (!sb) return { error: "Supabase не настроен" };

  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };

  userId = data.user?.id || null;
  return { user: data.user };
}

export async function signUp(email, password) {
  const sb = getClient();
  if (!sb) return { error: "Supabase не настроен" };

  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: window.location.origin + window.location.pathname }
  });
  if (error) return { error: error.message };

  userId = data.user?.id || null;
  return { user: data.user, needsConfirm: !data.session };
}

export async function signOut() {
  const sb = getClient();
  if (!sb) return;
  const {error}=await sb.auth.signOut();
  if(error) throw error;
  userId = null;
}

export async function syncDown() {
  const sb=getClient();
  const uid=userId;
  if(!sb || !uid) return {status:'error',error:'Нет авторизованного аккаунта'};
  try {
    const {data,error}=await sb.from('tracker_sync').select('payload, updated_at').eq('sync_code',uid).maybeSingle();
    if(error) return {status:'error',error:error.message};
    return data ? {status:'data',payload:data.payload,updatedAt:data.updated_at ?? null} : {status:'empty'};
  } catch(error) { return {status:'error',error:error.message}; }
}

export async function syncUp(payload, previous) {
  const sb=getClient();
  const uid=userId;
  if(!sb || !uid || !previous || previous.status==='error') return {status:'error',error:'Не подтверждено чтение облачной копии'};
  try {
    const previousMs=Date.parse(previous.updatedAt);
    const updatedAt=new Date(Math.max(Date.now(),Number.isFinite(previousMs)?previousMs:0)+1).toISOString();
    const row={sync_code:uid,payload,updated_at:updatedAt};
    let query;
    if(previous.status==='empty') query=sb.from('tracker_sync').insert(row);
    else {
      query=sb.from('tracker_sync').update(row).eq('sync_code',uid);
      query=previous.updatedAt===null ? query.is('updated_at',null) : query.eq('updated_at',previous.updatedAt);
    }
    const {data,error}=await query.select('sync_code');
    if(error) return error.code==='23505' ? {status:'conflict'} : {status:'error',error:error.message};
    if(!data?.length) return {status:'conflict'};
    return {status:'saved'};
  } catch(error) { return {status:'error',error:error.message}; }
}
