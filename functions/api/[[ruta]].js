/* Portero del formulario: única parte que habla con GHL. La clave vive solo en Cloudflare (GHL2_TOKEN).
   POST /api/lead     → crea o actualiza el contacto, le pone la etiqueta del subdominio, deja la oportunidad
                        en Setter 2.0 "Requiere atención humana" con las respuestas en notas y devuelve los horarios.
   POST /api/agendar  → vuelve a verificar el horario, crea la cita y pasa la oportunidad a "Agendado 📆".
   POST /api/evento   → guarda el recorrido de cada visita (pantallas, respuestas, errores, clics, salida), sin datos personales.
   POST /api/panel    → entrega las cifras del panel privado; exige la clave PANEL_KEY guardada en Cloudflare.
   Agenda con las reglas de Sofía (flujos KAd4A y knRiI): consultor por ventas diarias, 36 h sin domingos ni
   festivos, mínimo 90 min de anticipación, a la misma hora desempata el orden de prioridad. */

import { FUENTES, NOMBRE_NUEVO, EXTRAS } from '../index.js';

const GHL = 'https://services.leadconnectorhq.com';
const LOC = '04Ruck2fFcV5VVehGEaY';
const CAL = {
  ricardo: { id: 'wbosNoajpiNqOi79OTov', user: 'rn8huM7r4EaowZPQWYuc', nombre: 'Ricardo López' },
  daniel: { id: 'pLxOxkmiYWRlOTsjRU9c', user: 'ow5XoyQR2vErA7LRpPwG', nombre: 'Daniel Plata' },
  felipe: { id: 'JouqwRatah2JtsetGZUM', user: '0eDdMo2fBgSW2OAL1X3v', nombre: 'Felipe Gómez' },
  sonia: { id: 'c26zCEkXlaL02zKcLtkk', user: 'ZyfPiYBpPvmF8OuoblUK', nombre: 'Sonia Gómez' },
  yucelis: { id: 'fXAQgjiWJJCqUAzWnVEv', user: 'k5k2I9MQP2XQG4yBzpw7', nombre: 'Yucelis Cárdenas' }
};
const DURACION_MIN = 45;
// Regla de Daniel: el consultor sale solo de las ventas diarias (el formulario ya filtró lo demás)
const ORDEN = { B1: ['ricardo', 'daniel', 'felipe', 'sonia'], B2: ['sonia', 'yucelis', 'ricardo'], B3: ['sonia', 'yucelis'] };
const tierDe = v => v >= 70 ? 'B1' : v >= 20 ? 'B2' : 'B3';
// Festivos de Colombia hasta 2030 (los mismos de Sofía). Ampliar antes de 2031.
const FESTIVOS = new Set(['2026-11-16', '2026-12-08', '2026-12-25', '2027-01-01', '2027-01-11', '2027-03-22', '2027-03-25', '2027-03-26', '2027-05-01', '2027-05-10', '2027-05-31', '2027-06-07', '2027-07-05', '2027-07-20', '2027-08-07', '2027-08-16', '2027-10-18', '2027-11-01', '2027-11-15', '2027-12-08', '2027-12-25', '2028-01-01', '2028-01-10', '2028-03-20', '2028-04-13', '2028-04-14', '2028-05-01', '2028-05-29', '2028-06-19', '2028-06-26', '2028-07-03', '2028-07-20', '2028-08-07', '2028-08-21', '2028-10-16', '2028-11-06', '2028-11-13', '2028-12-08', '2028-12-25', '2029-01-01', '2029-01-08', '2029-03-19', '2029-03-29', '2029-03-30', '2029-05-01', '2029-05-14', '2029-06-04', '2029-06-11', '2029-07-02', '2029-07-20', '2029-08-07', '2029-08-20', '2029-10-15', '2029-11-05', '2029-11-12', '2029-12-08', '2029-12-25', '2030-01-01', '2030-01-07', '2030-03-25', '2030-04-18', '2030-04-19', '2030-05-01', '2030-06-03', '2030-06-24', '2030-07-01', '2030-07-20', '2030-08-07', '2030-08-19', '2030-10-14', '2030-11-04', '2030-11-11', '2030-12-08', '2030-12-25']);

/* Respuestas válidas: lo que no esté aquí se rechaza */
const OPC = {
  plataforma: { dropi: 'Dropi', effi: 'Effi', hoko: 'Hoko', mastershop: 'MasterShop', otra: 'Otra plataforma', transportadora: 'Despacho directo con transportadora', ninguna: 'No usa ninguna' },
  canal: { pagina: 'Landing Page', whatsapp_redes: 'WhatsApp', pagina_whatsapp: 'Landing y WhatsApp', solo_marketplace: 'Solo marketplaces', solo_fisica: 'Solo tienda física' },
  pauta: { meta: 'Meta', tiktok: 'TikTok', google: 'Google', no: 'No pauta' },
  pago: { contraentrega: 'Contraentrega', ambos: 'Contraentrega y anticipado', anticipado: 'Solo anticipado' },
  chatbot: { manual: 'A mano (él o su equipo)', chatbot: 'Con chatbot' },
  chatbot_cual: { chateapro: 'Chatea Pro', lucidbot: 'LucidBot', lilibot: 'LiliBot', pancake: 'Pancake', sellerchat: 'SellerChat', icomfly: 'Icomfly', otro: 'Otro' },
  // «Un bot» salió del formulario el 13-nov-2026; se sigue aceptando por si alguien tenía abierta la versión anterior
  confirma: { yo: 'Él mismo', socio: 'Su socio', empleados: 'Empleados', tercero: 'Empresa externa', bot: 'Un bot' },
  problema: { devoluciones: 'Devoluciones', confirmaciones: 'Confirmar pedidos', novedades: 'Novedades sin resolver', atencion: 'No da abasto con los chats', tiempo: 'Le falta tiempo para crecer', ventas_bajaron: 'Sus ventas bajaron', escalar: 'Ninguno, quiere escalar' },
  socios: { solo: 'Decide solo', socios: 'Con socio(s) o pareja' }
};
const MULTI = new Set(['plataforma', 'pauta', 'problema']);

/* ---------- utilidades ---------- */
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const falla = (status, error) => json({ ok: false, error }, status);
const limpio = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>"\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const bogDia = ms => new Date(ms - 5 * 3600e3).toISOString().slice(0, 10);
const noLaboral = d => FESTIVOS.has(d) || new Date(d + 'T12:00:00-05:00').getUTCDay() === 0;
const isoBog = ms => new Date(ms - 5 * 3600e3).toISOString().slice(0, 19) + '-05:00';
// GHL entrega la hora de las citas sin zona ("2026-11-13 15:00:00"): es hora de Bogotá, la de la cuenta
const leerHoraGhl = s => { const t = String(s || '').trim().replace(' ', 'T'); return Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(t) ? t : t + '-05:00'); };

// Límite de intentos por IP (por servidor de Cloudflare; frena ráfagas, no reemplaza la verificación anti-robots).
// Es holgado porque en un evento presencial muchos asistentes comparten el mismo wifi.
const VISTAS = new Map();
function demasiados(ip, clave, max, ventanaMs) {
  const k = clave + ip, ahora = Date.now();
  const lista = (VISTAS.get(k) || []).filter(t => ahora - t < ventanaMs);
  lista.push(ahora); VISTAS.set(k, lista);
  if (VISTAS.size > 5000) VISTAS.clear();
  return lista.length > max;
}

/* Permiso firmado: lo entrega /api/lead y /api/agendar solo acepta ese (no se puede inventar ni cambiar) */
const b64 = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64 = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
async function llaveFirma(env) {
  const base = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('firma-formulario|' + env.GHL2_TOKEN));
  return crypto.subtle.importKey('raw', base, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function firmar(env, datos) {
  const cuerpo = b64(unescape(encodeURIComponent(JSON.stringify(datos))));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await llaveFirma(env), new TextEncoder().encode(cuerpo)));
  return cuerpo + '.' + b64(String.fromCharCode(...sig));
}
async function verificar(env, token) {
  if (typeof token !== 'string' || token.length > 2000 || !token.includes('.')) return null;
  const [cuerpo, sig] = token.split('.');
  try {
    const bytes = Uint8Array.from(deB64(sig), c => c.charCodeAt(0));
    if (!await crypto.subtle.verify('HMAC', await llaveFirma(env), bytes, new TextEncoder().encode(cuerpo))) return null;
    const datos = JSON.parse(decodeURIComponent(escape(deB64(cuerpo))));
    return datos.exp > Date.now() ? datos : null;
  } catch { return null; }
}

/* ---------- GHL ---------- */
async function ghl(env, ruta, { method = 'GET', body, version = '2021-07-28' } = {}) {
  const r = await fetch(GHL + ruta, {
    method,
    headers: { Authorization: 'Bearer ' + env.GHL2_TOKEN, Version: version, Accept: 'application/json', 'User-Agent': 'FenixFormularioWeb/1.0', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = {};
  try { data = await r.json(); } catch { }
  return { ok: r.ok, status: r.status, data };
}

// Ids que no cambian (embudo, etapas, campo de hora local): se buscan por nombre una vez por servidor
let IDS = null;
async function ids(env) {
  if (IDS) return IDS;
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const [p, f] = await Promise.all([ghl(env, '/opportunities/pipelines?locationId=' + LOC), ghl(env, '/locations/' + LOC + '/customFields?model=contact')]);
  const pipe = (p.data.pipelines || []).find(x => norm(x.name).includes('setter 2.0'));
  if (!pipe) throw new Error('No encontré el embudo Setter 2.0');
  const etapa = t => (pipe.stages || []).find(s => norm(s.name).includes(t));
  const atencion = etapa('atencion humana'), agendado = etapa('agendado');
  if (!atencion || !agendado) throw new Error('No encontré las etapas de Setter 2.0');
  const hora = (f.data.customFields || []).find(c => c.fieldKey === 'contact.hora_local_cita');
  IDS = { pipeline: pipe.id, atencion: atencion.id, agendado: agendado.id, horaLocal: hora ? hora.id : null };
  return IDS;
}

/* Disponibilidad: de ahora+90 min hasta 5 días, sin domingos ni festivos, por consultor */
async function libres(env, tier, desdeMs, hastaMs) {
  const res = {};
  await Promise.all(ORDEN[tier].map(async k => {
    const r = await ghl(env, '/calendars/' + CAL[k].id + '/free-slots?startDate=' + desdeMs + '&endDate=' + hastaMs + '&timezone=America/Bogota', { version: '2021-04-15' });
    const minMs = Date.now() + 90 * 60e3;
    const out = [];
    Object.keys(r.data || {}).forEach(d => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || noLaboral(d)) return;
      (r.data[d].slots || []).forEach(s => { const t = Date.parse(s); if (t >= minMs) out.push(t); });
    });
    res[k] = [...new Set(out)].sort((a, b) => a - b);
  }));
  return res;
}
// Ventana de Sofía: 36 h; cada domingo o festivo que cae dentro la alarga un día
function limite36() {
  let lim = Date.now() + 36 * 3600e3, cur = Date.parse(bogDia(Date.now()) + 'T12:00:00-05:00');
  while (cur <= lim + 12 * 3600e3) {
    const d = bogDia(cur);
    if (Date.parse(d + 'T00:00:00-05:00') > lim) break;
    if (noLaboral(d)) lim += 24 * 3600e3;
    cur += 24 * 3600e3;
  }
  return lim;
}
function armarHorarios(tier, porCloser) {
  const lim = limite36(), u = new Map();
  ORDEN[tier].forEach(k => (porCloser[k] || []).forEach(t => { if (t <= lim && !u.has(t)) u.set(t, k); }));
  const opciones = [...u.entries()].sort((a, b) => a[0] - b[0]).map(([ms, cl]) => ({ ms, cl }));
  // Respaldo: el consultor con más espacios en los próximos 2 días hábiles
  const dias = [...new Set(Object.values(porCloser).flat().map(bogDia))].sort().slice(0, 2);
  let mejor = null, n = -1;
  ORDEN[tier].forEach(k => { const c = (porCloser[k] || []).filter(t => dias.includes(bogDia(t))).length; if (c > n) { n = c; mejor = k; } });
  const respaldo = mejor && n > 0 ? { cl: mejor, dias: dias.map(d => ({ d, slots: porCloser[mejor].filter(t => bogDia(t) === d) })) } : null;
  return { opciones, respaldo };
}

/* ---------- validación ---------- */
function leerRespuestas(a) {
  if (!a || typeof a !== 'object') return null;
  const r = {};
  const v = a.ventas;
  if (!Number.isInteger(v) || v < 1 || v > 1000) return null;
  r.ventas = v;
  for (const k of Object.keys(OPC)) {
    const x = a[k];
    if (x === undefined || x === null) continue;
    if (MULTI.has(k)) {
      if (!Array.isArray(x) || x.length > 10 || !x.every(y => Object.hasOwn(OPC[k], y))) return null;
      r[k] = [...new Set(x)];
    } else {
      if (!Object.hasOwn(OPC[k], x)) return null;
      r[k] = x;
    }
  }
  const ch = a.chatbot_b3 !== undefined ? a.chatbot_b3 : a.chatbot;
  if (ch !== undefined) { if (!Object.hasOwn(OPC.chatbot, ch)) return null; r.chatbot = ch; }
  r.plataforma_otra = limpio(a.plataforma_otra, 60);
  // Cuál chatbot: solo cuenta si dijo que usa uno
  if (r.chatbot !== 'chatbot') delete r.chatbot_cual;
  r.chatbot_otro = r.chatbot_cual === 'otro' ? limpio(a.chatbot_otro, 60) : '';
  // Si su socio confirma los pedidos, el formulario no pregunta por socios: se da por hecho que los tiene (Daniel, 13-nov)
  if (!r.socios && r.confirma === 'socio') { r.socios = 'socios'; r.sociosDeducido = true; }
  // Opcionales para la reunión (van en la pantalla de datos): con socio, su nombre y correo; sin socio, un correo de alguien más.
  // Un correo mal escrito se descarta en silencio: nunca hace perder al lead.
  const correo = v => { const m = limpio(v, 120).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m) ? m : ''; };
  r.socio_nombre = r.socios === 'socios' ? limpio(a.socio_nombre, 80) : '';
  r.socio_correo = r.socios === 'socios' ? correo(a.socio_correo) : '';
  r.invitado_correo = r.socios === 'socios' ? '' : correo(a.invitado_correo);
  // Mismo filtro del formulario: si no lo pasa, no debió llegar aquí
  const PLATS = ['dropi', 'effi', 'hoko', 'mastershop', 'otra'];
  if (!(r.plataforma || []).some(x => PLATS.includes(x))) return null;
  if (!['pagina', 'whatsapp_redes', 'pagina_whatsapp'].includes(r.canal)) return null;
  if (!(r.pauta || []).some(x => ['meta', 'tiktok', 'google'].includes(x))) return null;
  if (!['contraentrega', 'ambos'].includes(r.pago)) return null;
  r.seguimiento = r.ventas < 20 && r.chatbot === 'chatbot';
  return r;
}
function leerContacto(c) {
  if (!c || typeof c !== 'object') return null;
  const nombre = limpio(c.nombre, 80);
  const tel = typeof c.tel === 'string' ? c.tel.replace(/[^\d]/g, '') : '';
  if (nombre.length < 2 || tel.length < 8 || tel.length > 15) return null;
  // Lo que solo sirve para mostrar (correo, zona, país) nunca hace perder al lead: si viene raro se descarta ese dato
  let mail = limpio(c.mail, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) mail = '';
  let tz = limpio(c.tz, 40);
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { tz = 'America/Bogota'; }
  let pais = limpio(c.pais, 40);
  if (!/^[\p{L}\p{M} .()'’-]{2,40}$/u.test(pais)) pais = 'Colombia';
  return { nombre, tel: '+' + tel, mail, tz, pais };
}
function etiquetaDe(request) {
  const host = new URL(request.url).hostname;
  const m = host.match(/^(form[a-z-]*)\.fenixventures\.co$/);
  if (!m) return 'form-pruebas';
  return NOMBRE_NUEVO[m[1]] || m[1];
}
// Etiquetas del lead en GHL: la de su dirección, las de más que tenga esa fuente (EXTRAS) y, si Cloudflare dudó, la de revisar
const etiquetasLead = (etiqueta, verificado) => [etiqueta, ...((EXTRAS[etiqueta] || {}).etiquetas || []), ...(verificado ? [] : ['revisar-antirobots'])];
// Línea que va al principio de las notas del lead según su fuente (vacía si la fuente no tiene)
const lineaExtra = etiqueta => (EXTRAS[etiqueta] || {}).nota || '';

/* ---------- notas ---------- */
function horaLocal(ms, tz, pais) {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(x => p[x.type] = x.value);
  const DIA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'], MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const d = new Date(Date.parse(p.year + '-' + p.month + '-' + p.day + 'T12:00:00Z'));
  const h = +p.hour, h12 = h % 12 || 12;
  return DIA[d.getUTCDay()] + ', ' + (+p.day) + ' de ' + MES[d.getUTCMonth()] + (h12 === 1 ? ' a la ' : ' a las ') + h12 + ':' + p.minute + (h < 12 ? ' am' : ' pm') + ' (Hora de ' + pais + ')';
}
/* ---------- hora local de cualquier cita (la llama un workflow de GHL) ---------- */
// Sofía, los consultores (a mano) y el bot crean citas sin «Hora Local Cita», y la confirmación y el recordatorio la usan.
// El país sale del prefijo del WhatsApp con las mismas listas del formulario (DIAL y TZ_PAIS de app.js, copiadas aquí).
const DIAL_SERV = 'AF93 AX358 AL355 DZ213 AS1684 AD376 AO244 AI1264 AG1268 AR54 AM374 AW297 AU61 AT43 AZ994 BS1242 BH973 BD880 BB1246 BY375 BE32 BZ501 BJ229 BM1441 BT975 BO591 BA387 BW267 BR55 IO246 VG1284 BN673 BG359 BF226 BI257 KH855 CM237 CA1 CV238 BQ599 KY1345 CF236 TD235 CL56 CN86 CX61 CC61 CO57 KM269 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CW599 CY357 CZ420 DK45 DJ253 DM1767 DO1 EC593 EG20 SV503 GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FI358 FR33 GF594 PF689 GA241 GM220 GE995 DE49 GH233 GI350 GR30 GL299 GD1473 GP590 GU1671 GT502 GG44 GN224 GW245 GY592 HT509 HN504 HK852 HU36 IS354 IN91 ID62 IR98 IQ964 IE353 IM44 IL972 IT39 JM1876 JP81 JE44 JO962 KZ7 KE254 KI686 XK383 KW965 KG996 LA856 LV371 LB961 LS266 LR231 LY218 LI423 LT370 LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MR222 MU230 YT262 MX52 FM691 MD373 MC377 MN976 ME382 MS1664 MA212 MZ258 MM95 NA264 NR674 NP977 NL31 NC687 NZ64 NI505 NE227 NG234 NU683 NF672 KP850 MK389 MP1670 NO47 OM968 PK92 PW680 PS970 PA507 PG675 PY595 PE51 PH63 PL48 PT351 PR1 QA974 RE262 RO40 RU7 RW250 BL590 SH290 KN1869 LC1758 MF590 PM508 VC1784 WS685 SM378 ST239 SA966 SN221 RS381 SC248 SL232 SG65 SX1721 SK421 SI386 SB677 SO252 ZA27 KR82 SS211 ES34 LK94 SD249 SR597 SJ47 SE46 CH41 SY963 TW886 TJ992 TZ255 TH66 TL670 TG228 TK690 TO676 TT1868 TN216 TR90 TM993 TC1649 TV688 VI1340 UG256 UA380 AE971 GB44 US1 UY598 UZ998 VU678 VA39 VE58 VN84 WF681 EH212 YE967 ZM260 ZW263';
const ZONA_DE = Object.fromEntries('AF:Asia/Kabul AX:Europe/Mariehamn AL:Europe/Tirane DZ:Africa/Algiers AS:Pacific/Pago_Pago AD:Europe/Andorra AO:Africa/Luanda AI:America/Anguilla AG:America/Antigua AR:America/Argentina/Buenos_Aires AM:Asia/Yerevan AW:America/Aruba AU:Australia/Sydney AT:Europe/Vienna AZ:Asia/Baku BS:America/Nassau BH:Asia/Bahrain BD:Asia/Dhaka BB:America/Barbados BY:Europe/Minsk BE:Europe/Brussels BZ:America/Belize BJ:Africa/Porto-Novo BM:Atlantic/Bermuda BT:Asia/Thimphu BO:America/La_Paz BA:Europe/Sarajevo BW:Africa/Gaborone BR:America/Sao_Paulo IO:Indian/Chagos VG:America/Tortola BN:Asia/Brunei BG:Europe/Sofia BF:Africa/Ouagadougou BI:Africa/Bujumbura KH:Asia/Phnom_Penh CM:Africa/Douala CA:America/Toronto CV:Atlantic/Cape_Verde BQ:America/Kralendijk KY:America/Cayman CF:Africa/Bangui TD:Africa/Ndjamena CL:America/Santiago CN:Asia/Shanghai CX:Indian/Christmas CC:Indian/Cocos CO:America/Bogota KM:Indian/Comoro CG:Africa/Brazzaville CD:Africa/Kinshasa CK:Pacific/Rarotonga CR:America/Costa_Rica CI:Africa/Abidjan HR:Europe/Zagreb CU:America/Havana CW:America/Curacao CY:Asia/Nicosia CZ:Europe/Prague DK:Europe/Copenhagen DJ:Africa/Djibouti DM:America/Dominica DO:America/Santo_Domingo EC:America/Guayaquil EG:Africa/Cairo SV:America/El_Salvador GQ:Africa/Malabo ER:Africa/Asmara EE:Europe/Tallinn SZ:Africa/Mbabane ET:Africa/Addis_Ababa FK:Atlantic/Stanley FO:Atlantic/Faroe FJ:Pacific/Fiji FI:Europe/Helsinki FR:Europe/Paris GF:America/Cayenne PF:Pacific/Tahiti GA:Africa/Libreville GM:Africa/Banjul GE:Asia/Tbilisi DE:Europe/Berlin GH:Africa/Accra GI:Europe/Gibraltar GR:Europe/Athens GL:America/Nuuk GD:America/Grenada GP:America/Guadeloupe GU:Pacific/Guam GT:America/Guatemala GG:Europe/Guernsey GN:Africa/Conakry GW:Africa/Bissau GY:America/Guyana HT:America/Port-au-Prince HN:America/Tegucigalpa HK:Asia/Hong_Kong HU:Europe/Budapest IS:Atlantic/Reykjavik IN:Asia/Kolkata ID:Asia/Jakarta IR:Asia/Tehran IQ:Asia/Baghdad IE:Europe/Dublin IM:Europe/Isle_of_Man IL:Asia/Jerusalem IT:Europe/Rome JM:America/Jamaica JP:Asia/Tokyo JE:Europe/Jersey JO:Asia/Amman KZ:Asia/Almaty KE:Africa/Nairobi KI:Pacific/Tarawa XK:Europe/Belgrade KW:Asia/Kuwait KG:Asia/Bishkek LA:Asia/Vientiane LV:Europe/Riga LB:Asia/Beirut LS:Africa/Maseru LR:Africa/Monrovia LY:Africa/Tripoli LI:Europe/Vaduz LT:Europe/Vilnius LU:Europe/Luxembourg MO:Asia/Macau MG:Indian/Antananarivo MW:Africa/Blantyre MY:Asia/Kuala_Lumpur MV:Indian/Maldives ML:Africa/Bamako MT:Europe/Malta MH:Pacific/Majuro MQ:America/Martinique MR:Africa/Nouakchott MU:Indian/Mauritius YT:Indian/Mayotte MX:America/Mexico_City FM:Pacific/Pohnpei MD:Europe/Chisinau MC:Europe/Monaco MN:Asia/Ulaanbaatar ME:Europe/Podgorica MS:America/Montserrat MA:Africa/Casablanca MZ:Africa/Maputo MM:Asia/Yangon NA:Africa/Windhoek NR:Pacific/Nauru NP:Asia/Kathmandu NL:Europe/Amsterdam NC:Pacific/Noumea NZ:Pacific/Auckland NI:America/Managua NE:Africa/Niamey NG:Africa/Lagos NU:Pacific/Niue NF:Pacific/Norfolk KP:Asia/Pyongyang MK:Europe/Skopje MP:Pacific/Saipan NO:Europe/Oslo OM:Asia/Muscat PK:Asia/Karachi PW:Pacific/Palau PS:Asia/Gaza PA:America/Panama PG:Pacific/Port_Moresby PY:America/Asuncion PE:America/Lima PH:Asia/Manila PL:Europe/Warsaw PT:Europe/Lisbon PR:America/Puerto_Rico QA:Asia/Qatar RE:Indian/Reunion RO:Europe/Bucharest RU:Europe/Moscow RW:Africa/Kigali BL:America/St_Barthelemy SH:Atlantic/St_Helena KN:America/St_Kitts LC:America/St_Lucia MF:America/Marigot PM:America/Miquelon VC:America/St_Vincent WS:Pacific/Apia SM:Europe/San_Marino ST:Africa/Sao_Tome SA:Asia/Riyadh SN:Africa/Dakar RS:Europe/Belgrade SC:Indian/Mahe SL:Africa/Freetown SG:Asia/Singapore SX:America/Lower_Princes SK:Europe/Bratislava SI:Europe/Ljubljana SB:Pacific/Guadalcanal SO:Africa/Mogadishu ZA:Africa/Johannesburg KR:Asia/Seoul SS:Africa/Juba ES:Europe/Madrid LK:Asia/Colombo SD:Africa/Khartoum SR:America/Paramaribo SJ:Arctic/Longyearbyen SE:Europe/Stockholm CH:Europe/Zurich SY:Asia/Damascus TW:Asia/Taipei TJ:Asia/Dushanbe TZ:Africa/Dar_es_Salaam TH:Asia/Bangkok TL:Asia/Dili TG:Africa/Lome TK:Pacific/Fakaofo TO:Pacific/Tongatapu TT:America/Port_of_Spain TN:Africa/Tunis TR:Europe/Istanbul TM:Asia/Ashgabat TC:America/Grand_Turk TV:Pacific/Funafuti VI:America/St_Thomas UG:Africa/Kampala UA:Europe/Kiev AE:Asia/Dubai GB:Europe/London US:America/New_York UY:America/Montevideo UZ:Asia/Tashkent VU:Pacific/Efate VA:Europe/Vatican VE:America/Caracas VN:Asia/Ho_Chi_Minh WF:Pacific/Wallis EH:Africa/El_Aaiun YE:Asia/Aden ZM:Africa/Lusaka ZW:Africa/Harare'.split(' ').map(x => x.split(':')));
// Prefijos que comparten varios países: el principal, salvo República Dominicana y Puerto Rico (+1 con su código de área)
const PRINCIPAL = { 1: 'US', 7: 'RU', 39: 'IT', 44: 'GB', 47: 'NO', 61: 'AU', 212: 'MA', 262: 'RE', 358: 'FI', 590: 'GP', 599: 'CW' };
const AREA_1 = { 787: 'PR', 809: 'DO', 829: 'DO', 849: 'DO', 939: 'PR' };
const ISO_DE = {};
DIAL_SERV.split(' ').forEach(x => { const iso = x.slice(0, 2), cod = x.slice(2); if (!ISO_DE[cod] || PRINCIPAL[cod] === iso) ISO_DE[cod] = iso; });
// Los nombres como los escribe el formulario (Intl en español); los de la región van fijos por si Intl no está
const NOMBRES = { AR: 'Argentina', BO: 'Bolivia', BR: 'Brasil', CL: 'Chile', CO: 'Colombia', CR: 'Costa Rica', DO: 'República Dominicana', EC: 'Ecuador', ES: 'España', GT: 'Guatemala', HN: 'Honduras', MX: 'México', NI: 'Nicaragua', PA: 'Panamá', PE: 'Perú', PR: 'Puerto Rico', PY: 'Paraguay', SV: 'El Salvador', US: 'Estados Unidos', UY: 'Uruguay', VE: 'Venezuela' };
function paisDeTelefono(tel) {
  const t = String(tel || '').trim();
  // Sin el + no se sabe dónde termina el indicativo: se toma Colombia, como en el resto del formulario
  if (!t.startsWith('+')) return { pais: 'Colombia', tz: 'America/Bogota' };
  const d = t.replace(/\D/g, '');
  let iso = d.startsWith('1') ? AREA_1[d.slice(1, 4)] : null;
  for (let n = 4; !iso && n >= 1; n--) iso = ISO_DE[d.slice(0, n)];
  if (!iso) return { pais: 'Colombia', tz: 'America/Bogota' };
  let pais = NOMBRES[iso];
  if (!pais) { try { pais = new Intl.DisplayNames(['es'], { type: 'region' }).of(iso); } catch { pais = iso; } }
  return { pais, tz: ZONA_DE[iso] || 'America/Bogota' };
}
const idGhl = v => typeof v === 'string' && /^[A-Za-z0-9]{8,40}$/.test(v) ? v : '';
const citaViva = e => e && !/cancel|invalid|noshow/i.test(String(e.appointmentStatus || e.appoinmentStatus || ''));
// Recibe el contacto y, si viene, la cita. No confía en nada más del pedido: lee la cita y el WhatsApp en GHL
// y escribe solo lo que sale de ahí, así que repetir la llamada nunca deja un dato equivocado.
async function horaLocalDeCita(env, cuerpo) {
  // GHL manda contact_id arriba, la cita en calendar y lo que se agregue a mano en customData
  const obj = v => v && typeof v === 'object' ? v : {};
  const cal = obj(cuerpo.calendar), extra = obj(cuerpo.customData);
  const contactoId = idGhl(cuerpo.contactId) || idGhl(cuerpo.contact_id) || idGhl(obj(cuerpo.contact).id) || idGhl(extra.contactId);
  const citaId = idGhl(cuerpo.citaId) || idGhl(cuerpo.appointmentId) || idGhl(cal.appointmentId) || idGhl(extra.citaId);
  if (!contactoId && !citaId) return falla(400, 'datos');
  let cita = null;
  if (citaId) {
    const r = await ghl(env, '/calendars/events/appointments/' + citaId, { version: '2021-04-15' });
    const e = r.ok ? (r.data.appointment || r.data.event || null) : null;
    if (e && e.locationId === LOC && (!contactoId || e.contactId === contactoId) && citaViva(e)) cita = e;
  }
  // Sin cita indicada (o si no sirve): la próxima del contacto que no esté cancelada
  if (!cita && contactoId) {
    const r = await ghl(env, '/contacts/' + contactoId + '/appointments');
    const proximas = ((r.ok && r.data.events) || []).filter(e => citaViva(e) && leerHoraGhl(e.startTime) > Date.now() - 2 * 3600e3)
      .sort((a, b) => leerHoraGhl(a.startTime) - leerHoraGhl(b.startTime));
    cita = proximas[0] || null;
  }
  if (!cita) return json({ ok: true, cita: false });
  const quien = idGhl(cita.contactId) || contactoId;
  const [c, I] = await Promise.all([ghl(env, '/contacts/' + quien), ids(env).catch(() => null)]);
  if (!c.ok || !I || !I.horaLocal) return falla(502, 'ghl');
  const contacto = c.data.contact || {};
  const { pais, tz } = paisDeTelefono(contacto.phone);
  const texto = horaLocal(leerHoraGhl(cita.startTime), tz, pais);
  const actual = (contacto.customFields || []).find(x => x.id === I.horaLocal);
  if (actual && actual.value === texto) return json({ ok: true });
  const w = await ghl(env, '/contacts/' + quien, { method: 'PUT', body: { customFields: [{ id: I.horaLocal, field_value: texto }] } });
  if (!w.ok) { console.log('hora local no guardada', w.status); return falla(502, 'ghl'); }
  return json({ ok: true });
}

function notaRespuestas(r, c, etiqueta, origen, tier, parcial, verificado = true) {
  const lista = (k, v) => [].concat(v).map(x => OPC[k][x]).join(', ');
  const fuente = FUENTES[etiqueta] || 'Pruebas';
  const filas = [
    ...(lineaExtra(etiqueta) ? [lineaExtra(etiqueta)] : []),
    '📝 FORMULARIO WEB · Consultoría Logística Gratis',
    'Entró por: ' + etiqueta + '.fenixventures.co (' + fuente + ')',
    'Resultado: ' + (r.seguimiento ? 'SEGUIMIENTO (vende menos de 20 al día y ya tiene chatbot; no se le ofreció agenda)' : tier + (parcial ? '' : ' · se le mostró la agenda')),
    ...(parcial ? ['⚠️ DEJÓ SUS DATOS PERO NO TOCÓ «' + (r.seguimiento ? 'Enviar' : 'Ver horarios') + '»: hay que escribirle o llamarlo.'] : []),
    ...(r.seguimiento && !parcial && (EXTRAS[etiqueta] || {}).videos ? ['📺 AÚN NO APLICA PARA LA CONSULTORÍA: el formulario le dio acceso al curso de logística → ' + EXTRAS[etiqueta].videos] : []),
    ...(verificado ? [] : ['⚠️ REVISAR: Cloudflare no pudo confirmar que sea una persona (puede ser un robot).']),
    '',
    'Nombre: ' + c.nombre,
    'WhatsApp: ' + c.tel + ' (' + c.pais + ')',
    'Correo: ' + (c.mail || 'no lo dejó'),
    '',
    'Ventas diarias: ' + r.ventas,
    'Plataformas: ' + lista('plataforma', r.plataforma) + (r.plataforma_otra ? ' (' + r.plataforma_otra + ')' : ''),
    'Le llegan los pedidos por: ' + OPC.canal[r.canal],
    'Pauta en: ' + lista('pauta', r.pauta),
    'Sus clientes pagan: ' + OPC.pago[r.pago]
  ];
  if (r.chatbot) filas.push('Responde los mensajes: ' + OPC.chatbot[r.chatbot]);
  if (r.chatbot_cual) filas.push('Chatbot que usa: ' + OPC.chatbot_cual[r.chatbot_cual] + (r.chatbot_otro ? ' (' + r.chatbot_otro + ')' : ''));
  if (r.confirma) filas.push('Confirma los pedidos: ' + OPC.confirma[r.confirma]);
  if (r.problema) filas.push('Principales problemas: ' + lista('problema', r.problema));
  if (r.socios) filas.push('Decisiones: ' + OPC.socios[r.socios] + (r.sociosDeducido ? ' (no se le preguntó: su socio confirma los pedidos)' : ''));
  if (r.socio_nombre || r.socio_correo) filas.push('Socio(a) para la reunión: ' + [r.socio_nombre, r.socio_correo].filter(Boolean).join(' · '));
  if (r.invitado_correo) filas.push('Invitar también a la reunión: ' + r.invitado_correo);
  if (origen) filas.push('', 'Origen del clic: ' + origen);
  return filas.join('\n');
}

/* Anti-robots (Turnstile de Cloudflare, modo invisible): revisa en cuanto la clave TURNSTILE_SECRET está guardada en Cloudflare */
async function esPersona(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const f = new FormData();
  f.append('secret', env.TURNSTILE_SECRET); f.append('response', token); f.append('remoteip', ip);
  try {
    const j = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: f })).json();
    return j.success === true && HOST_OK.test(j.hostname || '');
  } catch { return false; }
}
// Solo se atiende desde las direcciones oficiales (no desde copias viejas de la página)
const HOST_OK = /^(form(-[a-z]+)*\.fenixventures\.co|form[a-z]+\.fenixventures\.co|consultoria-logistica-gratis\.pages\.dev)$/;

/* ---------- Base de visitas (D1) ---------- */
// Las tablas se crean solas la primera vez; así el esquema vive en este archivo
let BASE_LISTA = false;
async function base(env) {
  if (BASE_LISTA) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS sesiones (sesion TEXT PRIMARY KEY, inicio INTEGER NOT NULL, ultimo INTEGER, fuente TEXT,
      pais TEXT, dispositivo TEXT, navegador TEXT, origen TEXT, referido TEXT, pantalla TEXT, avance TEXT, empezo INTEGER DEFAULT 0,
      datos INTEGER DEFAULT 0, resultado TEXT, agendo INTEGER DEFAULT 0, contacto TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, sesion TEXT NOT NULL, ts INTEGER NOT NULL,
      tipo TEXT NOT NULL, paso TEXT, valor TEXT, ms_paso INTEGER)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS eventos_sesion ON eventos (sesion, ts)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS sesiones_inicio ON sesiones (inicio)')
  ]);
  BASE_LISTA = true;
}
const SESION_OK = /^[a-z0-9]{8,32}$/;
const TIPOS_EV = new Set(['pantalla', 'empezar', 'respuesta', 'desliza', 'atras', 'error', 'resultado', 'datos', 'guardado', 'agenda', 'horario',
  'otro', 'texto', 'respaldo', 'agendado', 'ocupado', 'agenda_error', 'reintentar', 'reinicio', 'clic_vacio', 'salida', 'volver', 'parcial', 'videos']);

/* ---------- POST /api/evento ---------- */
async function evento(request, env, cuerpo) {
  if (!env.DB) return json({ ok: true }); // sin base conectada no se mide
  const s = cuerpo.s, lote = cuerpo.e, m = cuerpo.m && typeof cuerpo.m === 'object' ? cuerpo.m : {};
  if (typeof s !== 'string' || !SESION_OK.test(s) || !Array.isArray(lote) || !lote.length || lote.length > 40) return falla(400, 'datos');
  const ahora = Date.now(), filas = [];
  for (const x of lote) {
    if (!Array.isArray(x) || !TIPOS_EV.has(x[0])) continue;
    filas.push({
      ts: Number.isFinite(x[4]) && Math.abs(x[4] - ahora) < 864e5 ? Math.round(x[4]) : ahora,
      tipo: x[0], paso: limpio(x[1], 40) || null, valor: x[2] == null ? null : limpio(String(x[2]), 80) || null,
      ms: Number.isInteger(x[3]) && x[3] >= 0 && x[3] < 864e5 ? x[3] : null
    });
  }
  if (!filas.length) return json({ ok: true });
  await base(env);
  const ua = request.headers.get('user-agent') || '';
  const disp = /iPad|Tablet/i.test(ua) ? 'tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'celular' : 'computador';
  const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Otro';
  const ultimo = t => { for (let i = filas.length - 1; i >= 0; i--) if (filas[i].tipo === t) return filas[i]; return null; };
  const hay = t => filas.some(f => f.tipo === t) ? 1 : 0;
  const avance = ultimo('pantalla'), res = ultimo('resultado');
  const sesion = env.DB.prepare(`INSERT INTO sesiones (sesion, inicio, ultimo, fuente, pais, dispositivo, navegador, origen, referido, pantalla,
      avance, empezo, datos, resultado, agendo) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
      ON CONFLICT (sesion) DO UPDATE SET ultimo = MAX(ultimo, excluded.ultimo), avance = COALESCE(excluded.avance, avance),
      empezo = MAX(empezo, excluded.empezo), datos = MAX(datos, excluded.datos), resultado = COALESCE(excluded.resultado, resultado),
      agendo = MAX(agendo, excluded.agendo)`)
    .bind(s, filas[0].ts, filas[filas.length - 1].ts, etiquetaDe(request), request.headers.get('CF-IPCountry') || null, disp, nav,
      limpio(m.o, 200) || null, limpio(m.r, 80) || null, limpio(m.w, 20) || null, avance ? avance.paso : null,
      hay('empezar'), hay('datos'), res ? res.valor : null, hay('agendado'));
  const ins = env.DB.prepare('INSERT INTO eventos (sesion, ts, tipo, paso, valor, ms_paso) VALUES (?1, ?2, ?3, ?4, ?5, ?6)');
  await env.DB.batch([sesion, ...filas.map(f => ins.bind(s, f.ts, f.tipo, f.paso, f.valor, f.ms))]);
  return json({ ok: true });
}

/* ---------- POST /api/panel ---------- */
// La clave se compara por su huella, en tiempo constante
async function claveOk(dada, real) {
  if (typeof dada !== 'string' || !dada || dada.length > 200 || !real) return false;
  const h = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
  const [a, b] = await Promise.all([h(dada), h(real)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function panel(request, env, cuerpo) {
  if (!env.DB || !env.PANEL_KEY) return falla(503, 'config');
  if (!await claveOk(cuerpo.clave, env.PANEL_KEY)) return falla(401, 'clave');
  await base(env);
  const dias = [1, 7, 30, 3650].includes(cuerpo.dias) ? cuerpo.dias : 7;
  const desde = Date.now() - dias * 864e5;
  const fuente = typeof cuerpo.fuente === 'string' && /^form[a-z-]{0,20}$/.test(cuerpo.fuente) ? cuerpo.fuente : null;
  const F = fuente ? ' AND s.fuente = ?2' : '';
  const q = sql => env.DB.prepare(sql).bind(...(fuente ? [desde, fuente] : [desde]));
  const deS = 'FROM sesiones s WHERE s.inicio >= ?1' + F;
  const deE = 'FROM eventos e JOIN sesiones s ON s.sesion = e.sesion WHERE s.inicio >= ?1' + F;
  const r = await env.DB.batch([
    q(`SELECT COUNT(*) visitas, SUM(s.empezo) empezaron, SUM(s.datos) datos, SUM(CASE WHEN s.resultado IN ('b1','b2','b3') THEN 1 ELSE 0 END) calificados,
       SUM(s.agendo) agendaron ${deS}`),
    q(`SELECT e.paso, COUNT(DISTINCT e.sesion) n ${deE} AND e.tipo = 'pantalla' GROUP BY e.paso`),
    q(`SELECT e.valor paso, e.ms_paso ms ${deE} AND e.tipo = 'pantalla' AND e.valor IS NOT NULL AND e.ms_paso IS NOT NULL`),
    q(`SELECT e.paso, e.valor, COUNT(DISTINCT e.sesion) n ${deE} AND e.tipo = 'respuesta' GROUP BY e.paso, e.valor ORDER BY e.paso, n DESC`),
    q(`SELECT e.paso, e.valor, COUNT(*) n ${deE} AND e.tipo = 'error' GROUP BY e.paso, e.valor ORDER BY n DESC LIMIT 30`),
    q(`SELECT e.paso, e.valor, COUNT(*) n ${deE} AND e.tipo = 'clic_vacio' GROUP BY e.paso, e.valor ORDER BY n DESC LIMIT 30`),
    q(`SELECT s.avance, COUNT(*) n ${deS} AND s.resultado IS NULL GROUP BY s.avance ORDER BY n DESC`),
    q(`SELECT s.resultado, COUNT(*) n ${deS} AND s.resultado IS NOT NULL GROUP BY s.resultado ORDER BY n DESC`),
    env.DB.prepare(`SELECT s.fuente, COUNT(*) visitas, SUM(s.datos) datos, SUM(s.agendo) agendaron FROM sesiones s WHERE s.inicio >= ?1
       GROUP BY s.fuente ORDER BY visitas DESC`).bind(desde),
    q(`SELECT s.dispositivo, COUNT(*) n ${deS} GROUP BY s.dispositivo ORDER BY n DESC`),
    q(`SELECT s.pais, COUNT(*) n ${deS} GROUP BY s.pais ORDER BY n DESC LIMIT 15`),
    q(`SELECT s.* ${deS} ORDER BY s.inicio DESC LIMIT 60`)
  ]);
  const filas = i => r[i].results || [];
  const personas = filas(11);
  let recorridos = [];
  if (personas.length) {
    const marcas = personas.map((_, i) => '?' + (i + 1)).join(',');
    recorridos = (await env.DB.prepare(`SELECT sesion, ts, tipo, paso, valor, ms_paso FROM eventos WHERE sesion IN (${marcas}) ORDER BY ts`)
      .bind(...personas.map(p => p.sesion)).all()).results || [];
  }
  return json({
    ok: true, dias, fuente, totales: filas(0)[0] || {}, pantallas: filas(1), tiempos: filas(2), respuestas: filas(3), errores: filas(4),
    clics: filas(5), salidas: filas(6), resultados: filas(7), fuentes: filas(8), dispositivos: filas(9), paises: filas(10), personas, recorridos,
    ghl: 'https://app.gohighlevel.com/v2/location/' + LOC + '/contacts/detail/'
  });
}

/* ---------- POST /api/lead ---------- */
async function lead(request, env, cuerpo) {
  const r = leerRespuestas(cuerpo.respuestas), c = leerContacto(cuerpo.contacto);
  if (!r || !c) return falla(400, 'datos');
  // Si Cloudflare no confirma que es una persona, el lead no se pierde: entra marcado para revisar (Daniel, 13-nov).
  // Para que un robot no llene GHL, sin esa confirmación se aceptan pocos envíos por conexión.
  const ipLead = request.headers.get('CF-Connecting-IP') || '';
  const verificado = await esPersona(env, cuerpo.ts, ipLead);
  if (!verificado && demasiados(ipLead, 'sv', 10, 60 * 60e3)) return falla(429, 'espera');
  const etiqueta = etiquetaDe(request);
  const origen = limpio(cuerpo.origen, 300);
  const tier = tierDe(r.ventas);

  // La agenda se busca al mismo tiempo que se guarda el contacto
  const parcial = cuerpo.parcial === true;
  const notaPrevia = typeof cuerpo.nota === 'string' && /^[A-Za-z0-9]{8,40}$/.test(cuerpo.nota) ? cuerpo.nota : null;
  const agenda = r.seguimiento || parcial ? null : libres(env, tier, Date.now(), Date.now() + 5 * 86400e3).then(x => armarHorarios(tier, x)).catch(() => null);
  // 1. Contacto: se busca por WhatsApp. Si no existe, se crea completo y con su etiqueta en un solo paso (así cualquier
  //    flujo de GHL que arranque al crearlo ya lo ve con nombre). Si existe, no se crea otro ni se le pisan datos:
  //    solo se llena lo vacío y se le suma la etiqueta.
  const partes = c.nombre.split(' ');
  const nombre = { firstName: partes[0], ...(partes.length > 1 ? { lastName: partes.slice(1).join(' ') } : {}) };
  const [I, dup] = await Promise.all([
    ids(env).catch(e => { console.log('ids', e.message); return null; }),
    ghl(env, '/contacts/search/duplicate?locationId=' + LOC + '&number=' + encodeURIComponent(c.tel))
  ]);
  let ct = dup.ok && dup.data.contact && dup.data.contact.id ? dup.data.contact : null, nuevo = false;
  if (!ct) {
    const base = { locationId: LOC, phone: c.tel, ...nombre, source: 'Formulario web ' + etiqueta, tags: etiquetasLead(etiqueta, verificado) };
    let cr = await ghl(env, '/contacts/', { method: 'POST', body: c.mail ? { ...base, email: c.mail } : base });
    if (!cr.ok && c.mail) cr = await ghl(env, '/contacts/', { method: 'POST', body: base }); // el correo ya es de otro contacto
    if (cr.ok && cr.data.contact && cr.data.contact.id) { ct = cr.data.contact; nuevo = true; }
  }
  if (!ct) { // último recurso, como Sofía: upsert solo por WhatsApp
    const up = await ghl(env, '/contacts/upsert', { method: 'POST', body: { locationId: LOC, phone: c.tel, source: 'Formulario web ' + etiqueta } });
    ct = up.ok && up.data.contact && up.data.contact.id ? up.data.contact : null;
  }
  if (!ct) return falla(502, 'ghl');
  const cid = ct.id;
  // La visita queda unida al contacto, para ver en el panel el recorrido de cada lead
  if (env.DB && typeof cuerpo.s === 'string' && SESION_OK.test(cuerpo.s)) {
    await base(env).then(() => env.DB.prepare(`INSERT INTO sesiones (sesion, inicio, fuente, contacto, datos) VALUES (?1, ?2, ?3, ?4, 1)
      ON CONFLICT (sesion) DO UPDATE SET contacto = excluded.contacto, datos = 1`).bind(cuerpo.s, Date.now(), etiqueta, cid).run())
      .catch(e => console.log('visita', e.message));
  }
  // 2. Nota con todas las respuestas. Si antes se guardó sola (salió sin tocar el botón), se completa esa misma nota
  const texto = notaRespuestas(r, c, etiqueta, origen, tier, parcial, verificado);
  const crearNota = () => ghl(env, '/contacts/' + cid + '/notes', { method: 'POST', body: { body: texto } });
  const tareas = [notaPrevia && !parcial
    ? ghl(env, '/contacts/' + cid + '/notes/' + notaPrevia, { method: 'PUT', body: { body: texto } }).then(x => x.ok ? x : crearNota())
    : crearNota()];
  if (!nuevo) {
    // 3. Contacto que ya existía: etiqueta del subdominio y las de su fuente (se suman a las que tenga) y solo lo vacío
    tareas.push(ghl(env, '/contacts/' + cid + '/tags', { method: 'POST', body: { tags: etiquetasLead(etiqueta, verificado) } }));
    const vacio = v => !v || /^[\d\s+().-]+$/.test(String(v).trim());
    const relleno = vacio(ct.firstName) && vacio(ct.lastName) ? { ...nombre } : {};
    if (c.mail && !ct.email) relleno.email = c.mail;
    if (Object.keys(relleno).length) tareas.push(ghl(env, '/contacts/' + cid, { method: 'PUT', body: relleno })
      .then(x => x.ok || !relleno.email ? x : ghl(env, '/contacts/' + cid, { method: 'PUT', body: { ...relleno, email: undefined } })));
  }
  // 4. Oportunidad en Setter 2.0: si ya tiene una abierta se mueve (sin sacarla de Agendado); si no, se crea
  let oid = null;
  if (I) {
    const busq = await ghl(env, '/opportunities/search?location_id=' + LOC + '&pipeline_id=' + I.pipeline + '&contact_id=' + cid + '&status=open');
    const abierta = (busq.data.opportunities || [])[0];
    if (abierta) {
      oid = abierta.id;
      if (abierta.pipelineStageId !== I.agendado) tareas.push(ghl(env, '/opportunities/' + oid, { method: 'PUT', body: { pipelineId: I.pipeline, pipelineStageId: I.atencion, status: 'open' } }));
    } else {
      const nueva = await ghl(env, '/opportunities/', { method: 'POST', body: { locationId: LOC, pipelineId: I.pipeline, pipelineStageId: I.atencion, contactId: cid, name: c.nombre + ' · Formulario web', status: 'open', source: etiqueta } });
      oid = nueva.data && nueva.data.opportunity ? nueva.data.opportunity.id : null;
      if (!oid) console.log('aviso: oportunidad', nueva.status);
    }
  }
  const hechos = await Promise.all(tareas);
  hechos.forEach(h => { if (!h.ok) console.log('aviso GHL', h.status); });

  if (parcial) return json({ ok: true, parcial: true, nota: hechos[0].data && hechos[0].data.note ? hechos[0].data.note.id : null });
  if (r.seguimiento) return json({ ok: true, seguimiento: true });
  const invitar = [r.socio_nombre && r.socio_correo ? r.socio_nombre + ' (' + r.socio_correo + ')' : r.socio_correo || (r.socio_nombre ? r.socio_nombre + ' (sin correo)' : ''), r.invitado_correo].filter(Boolean).join(', ');
  // Invitados de la cita (socio o la persona adicional): solo los que tienen correo y no repiten el del lead
  const invitados = [[r.socio_nombre || 'Socio(a) de ' + partes[0], r.socio_correo], ['Invitado(a) de ' + partes[0], r.invitado_correo]]
    .filter(([, e]) => e && e !== c.mail);
  const token = await firmar(env, { c: cid, o: oid, t: tier, n: partes[0], tz: c.tz, p: c.pais, ...(invitar ? { i: invitar } : {}), ...(invitados.length ? { g: invitados } : {}), ...(verificado ? {} : { sv: 1 }), exp: Date.now() + 3 * 3600e3 });
  return json({ ok: true, tier, token, agenda: await agenda });
}

/* ---------- POST /api/agendar ---------- */
// GHL crea (o reutiliza, por el correo) un contacto por cada invitado al guardar la cita. Aquí se marca con la etiqueta
// «invitado-consultoria» y una nota, para que el equipo sepa de dónde salió. Los flujos de citas de Fénix (SETTING 04B,
// 05, 06 y 08) están en «Contact only», así que a los invitados no les escribe nadie: solo reciben la invitación de Google.
async function marcarInvitados(env, guests, T, cl, ms) {
  const lead = 'https://app.gohighlevel.com/v2/location/' + LOC + '/contacts/detail/' + T.c;
  for (const g of guests) {
    const d = await ghl(env, '/contacts/search/duplicate?locationId=' + LOC + '&email=' + encodeURIComponent(g.email));
    const id = d.ok && d.data.contact && d.data.contact.id;
    if (!id) { console.log('invitado sin contacto en GHL'); continue; }
    await Promise.all([
      ghl(env, '/contacts/' + id + '/tags', { method: 'POST', body: { tags: ['invitado-consultoria'] } }),
      ghl(env, '/contacts/' + id + '/notes', { method: 'POST', body: { body: '👥 INVITADO(A) A UNA CONSULTORÍA DESDE EL FORMULARIO WEB\nLo invitó: ' + T.n + ' (' + T.t + ') ' + lead + '\nCon: ' + CAL[cl].nombre + '\nHora Colombia: ' + horaLocal(ms, 'America/Bogota', 'Colombia') + '\nRecibe la invitación de Google con el Meet. Los flujos de citas no lo incluyen.' } })
    ]);
  }
}

async function agendar(request, env, cuerpo, enFondo) {
  const T = await verificar(env, cuerpo.token);
  if (!T) return falla(401, 'permiso');
  const ms = cuerpo.ms, pedido = cuerpo.cl;
  if (!Number.isInteger(ms) || ms < Date.now() || ms > Date.now() + 10 * 86400e3) return falla(400, 'hora');
  if (!ORDEN[T.t].includes(pedido)) return falla(400, 'consultor');
  // En paralelo: ids de GHL, citas que ya tenga y horarios libres de ese día
  const dia = bogDia(ms);
  const [I, citas, porCloser] = await Promise.all([
    ids(env).catch(() => null),
    ghl(env, '/contacts/' + T.c + '/appointments'),
    libres(env, T.t, Date.parse(dia + 'T00:00:00-05:00'), Date.parse(dia + 'T23:59:59-05:00'))
  ]);
  // Una sola cita por persona: si ya tiene una próxima, no se crea otra
  const proxima = (citas.data.events || []).find(e => leerHoraGhl(e.startTime) > Date.now() && !/cancel|invalid|noshow/i.test(String(e.appointmentStatus || e.appoinmentStatus || '')));
  if (proxima) return json({ ok: true, ya: true, ms: leerHoraGhl(proxima.startTime) });

  // El horario se verifica de nuevo en GHL: primero con el consultor elegido y, si se ocupó, con el siguiente por prioridad
  const cl = (porCloser[pedido] || []).includes(ms) ? pedido : ORDEN[T.t].find(k => (porCloser[k] || []).includes(ms));
  if (!cl) {
    const nuevos = await libres(env, T.t, Date.now(), Date.now() + 5 * 86400e3).then(x => armarHorarios(T.t, x)).catch(() => null);
    return json({ ok: false, error: 'ocupado', agenda: nuevos }, 409);
  }
  const hora = horaLocal(ms, T.tz, T.p);
  // La hora local va antes de la cita: la confirmación de GHL la usa
  if (I && I.horaLocal) await ghl(env, '/contacts/' + T.c, { method: 'PUT', body: { customFields: [{ id: I.horaLocal, field_value: hora }] } });
  const datosCita = { calendarId: CAL[cl].id, locationId: LOC, contactId: T.c, assignedUserId: CAL[cl].user, startTime: isoBog(ms), endTime: isoBog(ms + DURACION_MIN * 60e3), title: ('Consultoría Fénix - ' + T.n).slice(0, 70) + ' (' + T.t + ')', appointmentStatus: 'confirmed' };
  // Socio e invitado van como invitados de la misma cita (función «Añadir invitados» del calendario en GHL).
  // Si GHL rechazara la cita por los invitados, se crea sin ellos: el lead nunca pierde su cita por esto.
  const guests = Array.isArray(T.g) ? T.g.filter(x => Array.isArray(x) && typeof x[1] === 'string' && x[1].includes('@')).slice(0, 2)
    .map(([n, e]) => ({ name: limpio(n, 80), fullName: limpio(n, 80), email: limpio(e, 120) })) : [];
  const crearCita = body => ghl(env, '/calendars/events/appointments', { method: 'POST', version: '2021-04-15', body });
  let conInvitados = guests.length > 0;
  let cita = await crearCita(conInvitados ? { ...datosCita, guests } : datosCita);
  if (!cita.ok && conInvitados && cita.status >= 400 && cita.status < 500) {
    console.log('cita con invitados rechazada', cita.status, '- se crea sin ellos');
    conInvitados = false;
    cita = await crearCita(datosCita);
  }
  if (!cita.ok) {
    console.log('cita rechazada', cita.status);
    const nuevos = await libres(env, T.t, Date.now(), Date.now() + 5 * 86400e3).then(x => armarHorarios(T.t, x)).catch(() => null);
    return json({ ok: false, error: 'ocupado', agenda: nuevos }, 409);
  }
  await Promise.all([
    T.o && I ? ghl(env, '/opportunities/' + T.o, { method: 'PUT', body: { pipelineId: I.pipeline, pipelineStageId: I.agendado, status: 'open' } }) : null,
    ghl(env, '/contacts/' + T.c + '/notes', { method: 'POST', body: { body: (lineaExtra(etiquetaDe(request)) ? lineaExtra(etiquetaDe(request)) + '\n' : '') + '📆 AGENDÓ DESDE EL FORMULARIO WEB' + (T.sv ? ' (⚠️ revisar: no pasó el anti-robots)' : '') + '\nCon: ' + CAL[cl].nombre + ' (' + T.t + ')\nHora Colombia: ' + horaLocal(ms, 'America/Bogota', 'Colombia') + '\nHora del lead: ' + hora + (conInvitados
      ? '\nInvitados de la cita (quedan en la invitación de Google con el Meet): ' + guests.map(g => g.fullName + ' <' + g.email + '>').join(', ')
      : T.i ? '\nInvitar también a la reunión: ' + limpio(T.i, 300) + ' (agrégalos a la invitación)' : '') } })
  ]);
  if (conInvitados) enFondo(marcarInvitados(env, guests, T, cl, ms));
  return json({ ok: true, ms, consultor: CAL[cl].nombre });
}

/* ---------- entrada ---------- */
export async function onRequest(ctx) {
  const { request, env, params } = ctx;
  // Trabajo que sigue después de responder (Cloudflare lo espera); en las pruebas locales simplemente corre
  const enFondo = p => { const q = Promise.resolve(p).catch(e => console.log('en fondo', e && e.message)); if (ctx.waitUntil) ctx.waitUntil(q); return q; };
  const ruta = (params.ruta || []).join('/');
  if (request.method !== 'POST') return falla(405, 'metodo');
  // Hora local de una cita: la llama un workflow de GHL, que no manda Origin y sí manda sus datos completos (más de 6 KB)
  if (ruta === 'hora-local') {
    if (!env.GHL2_TOKEN) return falla(503, 'config');
    if (demasiados(request.headers.get('CF-Connecting-IP') || '?', 'h', 600, 10 * 60e3)) return falla(429, 'espera');
    const t = await request.text();
    if (t.length > 200000) return falla(413, 'tamano');
    let b;
    try { b = JSON.parse(t); } catch { return falla(400, 'json'); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return falla(400, 'datos');
    try { return await horaLocalDeCita(env, b); } catch (e) { console.log('error hora local', e && e.message); return falla(500, 'interno'); }
  }
  // Solo se aceptan llamadas desde la misma página
  const origin = request.headers.get('Origin');
  const host = new URL(request.url).host;
  let deDonde = '';
  try { deDonde = new URL(origin).host; } catch { }
  if (!HOST_OK.test(host) || deDonde !== host) return falla(403, 'origen');
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return falla(415, 'tipo');
  if (!env.GHL2_TOKEN) return falla(503, 'config');
  const ip = request.headers.get('CF-Connecting-IP') || '?';
  const texto = await request.text();
  if (texto.length > 6000) return falla(413, 'tamano');
  let cuerpo;
  try { cuerpo = JSON.parse(texto); } catch { return falla(400, 'json'); }
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return falla(400, 'datos');
  try {
    if (ruta === 'lead') {
      if (demasiados(ip, 'l', 30, 10 * 60e3)) return falla(429, 'espera');
      return await lead(request, env, cuerpo);
    }
    if (ruta === 'evento') {
      if (demasiados(ip, 'e', 3000, 10 * 60e3)) return falla(429, 'espera');
      return await evento(request, env, cuerpo);
    }
    if (ruta === 'panel') {
      if (demasiados(ip, 'p', 30, 10 * 60e3)) return falla(429, 'espera');
      return await panel(request, env, cuerpo);
    }
    if (ruta === 'agendar') {
      if (demasiados(ip, 'a', 40, 10 * 60e3)) return falla(429, 'espera');
      return await agendar(request, env, cuerpo, enFondo);
    }
    return falla(404, 'ruta');
  } catch (e) {
    console.log('error', e && e.message);
    return falla(500, 'interno');
  }
}
