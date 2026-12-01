// Stateless transport only: no guest records, cookies, credentials, or request logs.
const GOOGLE_URL = 'https://script.google.com/macros/s/AKfycbzeugqrKHe4ZmZbBYWx-xDZ_UcdQL06z4W0ZM4PDoLPTxv_xu-LugLsRyw1hiuKdFtU/exec';
const API = 'sia-rsvp-v1';
type Action = 'challenge' | 'submit';
const origins = new Set(['https://shivanshi.ca', 'https://www.shivanshi.ca', 'https://sia-blessings.nmims-monalisa.chatgpt.site']);
const rates = new Map<string, {start: number; count: number}>();
function permitted(request: Request) {
  const origin = request.headers.get('origin');
  return !origin || origins.has(origin);
}
function json(request: Request, body: unknown, status = 200) {
  const headers = new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'});
  const origin = request.headers.get('origin');
  if (origin && permitted(request)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
  }
  return new Response(JSON.stringify(body), {status, headers});
}
async function smallText(stream: ReadableStream<Uint8Array> | null, limit: number) {
  if (!stream) throw new Error('Empty body');
  const reader = stream.getReader(), decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) { await reader.cancel(); throw new Error('Too large'); }
      text += decoder.decode(value, {stream:true});
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}
function limited(request: Request) {
  // Best-effort per-isolate throttle. Apps Script also enforces durable daily/hourly/email limits.
  const ip = request.headers.get('cf-connecting-ip');
  if (!ip) return false;
  const now = Date.now();
  for (const [key, value] of rates) if (now - value.start >= 60000) rates.delete(key);
  const entry = rates.get(ip) || {start:now, count:0};
  if (!rates.has(ip) && rates.size >= 2000) return true;
  entry.count++; rates.set(ip,entry);
  return entry.count > 30;
}
export async function relay(request: Request, action: Action, upstream: typeof fetch = fetch) {
  if (!permitted(request)) return json(request, {ok:false,code:'ORIGIN_DENIED'},403);
  if (request.method === 'OPTIONS') return json(request, {ok:true});
  if (request.method !== (action === 'challenge' ? 'GET' : 'POST')) return json(request,{ok:false,code:'METHOD_NOT_ALLOWED'},405);
  if (limited(request)) return json(request,{ok:false,code:'RATE_LIMIT'},429);
  let input;
  if (action === 'submit') {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return json(request,{ok:false,code:'INVALID_REQUEST'},400);
    try {
      input = JSON.parse(await smallText(request.body,10000));
      if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.challenge !== 'string' || input.challenge.length > 200) throw new Error('Invalid');
      // Copy only form fields. Never accept a URL, method, headers, or organizer action.
      input = Object.fromEntries(['name','email','phone','attendance','adults','children','blessing','website','publishConsent','challenge'].map(key => [key,input[key]]));
    } catch { return json(request,{ok:false,code:'INVALID_REQUEST'},400); }
  }
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(),65000);
  try {
    const response = await upstream(GOOGLE_URL, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({api:API,action,input}),redirect:'follow',credentials:'omit',signal:controller.signal});
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Upstream unavailable');
    const result = JSON.parse(await smallText(response.body,12000));
    if (result.api !== API) throw new Error('Wrong protocol');
    if (!result.ok) {
      const allowed = ['NOT_READY','INVALID_INPUT','SESSION_EXPIRED','RETRY_SAME_REPLY','INVALID_REQUEST'];
      const code = allowed.includes(result.code) ? result.code : 'RETRY_SAME_REPLY';
      const body: {ok:boolean;code:string;message?:string} = {ok:false,code};
      if (code === 'INVALID_INPUT' && typeof result.message === 'string') body.message = result.message.slice(0,200);
      return json(request,body,code === 'INVALID_INPUT' ? 400 : 503);
    }
    if (action === 'challenge') {
      if (typeof result.challenge !== 'string' || result.challenge.length > 200) throw new Error('Invalid challenge');
      return json(request,{ok:true,challenge:result.challenge});
    }
    if (result.saved !== true || typeof result.reference !== 'string' || !/^[a-f0-9-]{36}$/i.test(result.reference)) throw new Error('Invalid receipt');
    return json(request,{ok:true,saved:true,reference:result.reference,emailStatus:result.emailStatus === 'sent' ? 'sent' : 'pending'});
  } catch {
    return json(request,{ok:false,code:action === 'challenge' ? 'NOT_READY' : 'RETRY_SAME_REPLY'},503);
  } finally { clearTimeout(timeout); }
}
