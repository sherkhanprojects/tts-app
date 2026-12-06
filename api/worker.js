// TTS API on Cloudflare (worker 'tts-api'): guards with a password,
// talks to Notion with the app's own key, and gets live routes from Google.
// Secrets (set in Cloudflare, never in this file): APP_PASSWORD, NOTION_KEY, GMAPS_KEY, GAPPS_URL, GAPPS_SECRET
const NV = '2025-09-03';
const nodash = id => String(id || '').replace(/-/g, '');
const nid = u => { const m = String(u || '').replace(/-/g, '').match(/([0-9a-f]{32})(?!.*[0-9a-f]{32})/i); return m ? m[1] : null; };
const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json' } });
const fail = (msg, code = 'tool_error', st = 200) => json({ error: { code, message: msg } }, st);

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-tts-key', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const res = await handle(req, env);
    const h = new Headers(res.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  }
};
async function handle(req, env) {
  if (!env.APP_PASSWORD) return fail('Set APP_PASSWORD in Cloudflare first', 'setup', 503);
  if ((req.headers.get('x-tts-key') || '') !== env.APP_PASSWORD) return fail('Wrong password', 'auth', 401);
  const url = new URL(req.url);
  try {
    if (url.pathname === '/api/mcp' && req.method === 'POST') return await mcp(await req.json(), env);
    if (url.pathname === '/api/route' && req.method === 'POST') return await route(await req.json(), env);
    if (url.pathname === '/api/places' && req.method === 'POST') return await places(await req.json(), env);
  } catch (e) { return fail(String(e && e.message || e)); }
  return new Response('TTS API ok', { status: 200 });
}

// ---------------- Gmail + Calendar (Google Apps Script in google/Code.gs) ----------------
async function gapps(env, tool, input) {
  if (!env.GAPPS_URL || !env.GAPPS_SECRET) throw new Error('Gmail/Calendar not set up yet: add GAPPS_URL and GAPPS_SECRET in Cloudflare');
  const r = await fetch(env.GAPPS_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: env.GAPPS_SECRET, tool, input }), redirect: 'follow' });
  const j = await r.json().catch(() => null);
  if (!j) throw new Error('Google script did not answer (HTTP ' + r.status + '). Check it is deployed with access: Anyone');
  if (j.error) throw new Error('Google: ' + j.error.message);
  return j.result;
}

// ---------------- Notion ----------------
async function N(env, path, method = 'GET', body) {
  if (!env.NOTION_KEY) throw new Error('NOTION_KEY not set in Cloudflare');
  const r = await fetch('https://api.notion.com/v1/' + path, {
    method, headers: { Authorization: 'Bearer ' + env.NOTION_KEY, 'Notion-Version': NV, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Notion: ' + (j.message || r.status));
  return j;
}

async function mcp(b, env) {
  const { server, tool, input = {} } = b;
  if (server === 'Gmail' || server === 'Google Calendar') return json({ result: await gapps(env, tool, input) });
  if (server !== 'Notion') return fail(server + ' is not connected to the TTS app.');
  if (tool === 'notion-query-data-sources') return json({ result: await qds(env, input) });
  if (tool === 'notion-fetch') return json({ result: await fetchPage(env, input.id) });
  if (tool === 'notion-update-page') return json({ result: await updatePage(env, input) });
  if (tool === 'notion-create-pages') return json({ result: await createPages(env, input) });
  if (tool === 'notion-delete-pages') return json({ result: await trashQuotes(env, input) });
  return fail('Unknown tool ' + tool);
}

const JOBS_DS = 'b6deee5b-2efb-4431-8453-f54c1a06eb9c';
async function qds(env, input) {
  const d = input.data || {};
  const ds = d.data_source_id || JOBS_DS;
  const body = { page_size: Math.min(d.page_size || 100, 100) };
  if (d.start_cursor) body.start_cursor = d.start_cursor;
  const j = await N(env, 'data_sources/' + ds + '/query', 'POST', body);
  return { results: j.results.map(p => ({ url: 'https://www.notion.so/' + nodash(p.id), createdTime: p.created_time, ...flat(p.properties) })), has_more: j.has_more, next_cursor: j.next_cursor };
}

const plain = rt => (rt || []).map(t => t.plain_text).join('');
function flat(props) {
  const o = {};
  for (const [k, p] of Object.entries(props || {})) {
    const t = p.type, v = p[t];
    if (t === 'title' || t === 'rich_text') o[k] = plain(v);
    else if (t === 'select' || t === 'status') o[k] = v ? v.name : null;
    else if (t === 'multi_select') o[k] = JSON.stringify(v.map(x => x.name));
    else if (t === 'number' || t === 'email' || t === 'phone_number' || t === 'url') o[k] = v;
    else if (t === 'checkbox') o[k] = v ? '__YES__' : '__NO__';
    else if (t === 'date') { if (v) { o['date:' + k + ':start'] = v.start; o['date:' + k + ':end'] = v.end; o['date:' + k + ':is_datetime'] = /T/.test(v.start) ? 1 : 0; } }
    else if (t === 'relation') o[k] = JSON.stringify(v.map(x => 'https://www.notion.so/' + nodash(x.id)));
  }
  return o;
}

async function children(env, id, depth = 0) {
  let out = [], cur;
  do {
    const j = await N(env, 'blocks/' + id + '/children?page_size=100' + (cur ? '&start_cursor=' + cur : ''));
    for (const b of j.results) { if (b.has_children && depth < 4 && b.type !== 'child_page' && b.type !== 'child_database') b._kids = await children(env, b.id, depth + 1); out.push(b); }
    cur = j.has_more ? j.next_cursor : null;
  } while (cur);
  return out;
}

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function rt2md(rt) {
  return (rt || []).map(t => {
    if (t.type === 'mention' && t.mention.type === 'page') return '<mention url="https://app.notion.com/p/' + nodash(t.mention.page.id) + '" />';
    let s = t.plain_text.replace(/\n/g, '<br />');
    const a = t.annotations || {};
    if (a.bold) s = '<b>' + s + '</b>';
    if (a.italic) s = '<i>' + s + '</i>';
    if (a.strikethrough) s = '<s>' + s + '</s>';
    if (t.href) s = '[' + s + '](' + t.href + ')';
    return s;
  }).join('');
}
const C = c => (c && c !== 'default') ? ' color="' + c.replace('_background', '_bg') + '"' : '';
function b2md(bs) {
  return bs.map(b => {
    const t = b.type, v = b[t] || {}, kids = b._kids ? b2md(b._kids) : '';
    const R = rt2md(v.rich_text);
    switch (t) {
      case 'paragraph': return R + (kids ? '\n' + kids : '');
      case 'heading_1': return '# ' + R;
      case 'heading_2': return '## ' + R;
      case 'heading_3': return '### ' + R;
      case 'bulleted_list_item': return '- ' + R + (kids ? '\n' + kids : '');
      case 'numbered_list_item': return '1. ' + R + (kids ? '\n' + kids : '');
      case 'to_do': return '- [' + (v.checked ? 'x' : ' ') + '] ' + R;
      case 'quote': return '> ' + R;
      case 'divider': return '---';
      case 'code': return '```' + (v.language === 'plain text' ? 'plain' : v.language) + '\n' + plain(v.rich_text) + '\n```';
      case 'callout': return '<callout icon="' + ((v.icon && v.icon.emoji) || '') + '"' + C(v.color) + '>\n' + R + (kids ? '\n\n' + kids : '') + '\n</callout>';
      case 'toggle': return '<toggle' + C(v.color) + '>\n' + R + (kids ? '\n\n' + kids : '') + '\n</toggle>';
      case 'table': return (b._kids || []).map(r => '| ' + r.table_row.cells.map(c => rt2md(c)).join(' | ') + ' |').join('\n');
      case 'child_page': return '<page url="https://www.notion.so/' + nodash(b.id) + '">' + esc(v.title || '') + '</page>';
      default: return '';
    }
  }).filter(x => x !== '').join('\n\n');
}

async function fetchPage(env, id) {
  const pid = nid(id);
  const p = await N(env, 'pages/' + pid);
  const kids = await children(env, pid);
  const props = { ...flat(p.properties), url: 'https://www.notion.so/' + pid };
  return { text: '<page url="https://www.notion.so/' + pid + '">\n<properties>\n' + JSON.stringify(props) + '\n</properties>\n<content>\n' + b2md(kids) + '\n</content>\n</page>' };
}

// ---- markdown/html-ish -> Notion blocks ----
function chunks(s) { const a = []; for (let i = 0; i < s.length; i += 1900) a.push(s.slice(i, i + 1900)); return a.length ? a : ['']; }
function inline(s) {
  s = String(s).replace(/<br\s*\/?>/g, '\n');
  const out = [];
  const re = /<mention url="[^"]*?([0-9a-f]{32})[^"]*"\s*\/>|<b>([\s\S]*?)<\/b>|\*\*([\s\S]+?)\*\*|<i>([\s\S]*?)<\/i>|<s>([\s\S]*?)<\/s>|\[([^\]]+)\]\((https?:[^)]+)\)/g;
  let last = 0, m;
  const push = (txt, ann = {}, href) => { if (!txt) return; chunks(txt.replace(/<[^>]+>/g, '')).forEach(c => out.push({ type: 'text', text: { content: c, link: href ? { url: href } : null }, annotations: ann })); };
  while ((m = re.exec(s))) {
    push(s.slice(last, m.index));
    if (m[1]) out.push({ type: 'mention', mention: { page: { id: m[1] } } });
    else if (m[2] != null || m[3] != null) push(m[2] != null ? m[2] : m[3], { bold: true });
    else if (m[4] != null) push(m[4], { italic: true });
    else if (m[5] != null) push(m[5], { strikethrough: true });
    else if (m[6]) push(m[6], {}, m[7]);
    last = re.lastIndex;
  }
  push(s.slice(last));
  return out.length ? out : [{ type: 'text', text: { content: '' } }];
}
const LANG = l => ({ '': 'plain text', plain: 'plain text', text: 'plain text', json: 'json', js: 'javascript' }[l] || l || 'plain text');
function md2blocks(md) {
  const L = String(md || '').replace(/\r/g, '').split('\n'), out = [];
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^```/.test(l)) {
      const lang = l.slice(3).trim(), body = [];
      for (i++; i < L.length && !/^```\s*$/.test(L[i]); i++) body.push(L[i]);
      out.push({ type: 'code', code: { language: LANG(lang), rich_text: chunks(body.join('\n')).map(c => ({ type: 'text', text: { content: c } })) } });
      continue;
    }
    let m = l.match(/^<(callout|toggle)\b([^>]*)>\s*$/);
    if (m) {
      const tag = m[1], attrs = m[2], body = []; let d = 1;
      for (i++; i < L.length; i++) { if (new RegExp('^<' + tag + '\\b').test(L[i])) d++; if (new RegExp('^</' + tag + '>').test(L[i])) { d--; if (!d) break; } body.push(L[i]); }
      const first = body.findIndex(x => x.trim()), head = first >= 0 ? body[first] : '', rest = first >= 0 ? body.slice(first + 1).join('\n') : '';
      const col = (attrs.match(/color="([^"]+)"/) || [])[1];
      const blk = { rich_text: inline(head) };
      if (col) blk.color = col.replace(/_bg$/, '_background');
      if (tag === 'callout') { const ic = (attrs.match(/icon="([^"]+)"/) || [])[1]; if (ic) blk.icon = { type: 'emoji', emoji: ic }; }
      const kids = md2blocks(rest); if (kids.length) blk.children = kids.slice(0, 100);
      out.push({ type: tag, [tag]: blk });
      continue;
    }
    if (!l.trim()) continue;
    if ((m = l.match(/^(#{1,3}) (.*)/))) { const t = 'heading_' + m[1].length; out.push({ type: t, [t]: { rich_text: inline(m[2]) } }); continue; }
    if ((m = l.match(/^- \[( |x)\] (.*)/))) { out.push({ type: 'to_do', to_do: { checked: m[1] === 'x', rich_text: inline(m[2]) } }); continue; }
    if ((m = l.match(/^- (.*)/))) { out.push({ type: 'bulleted_list_item', bulleted_list_item: { rich_text: inline(m[1]) } }); continue; }
    if ((m = l.match(/^\d+\. (.*)/))) { out.push({ type: 'numbered_list_item', numbered_list_item: { rich_text: inline(m[1]) } }); continue; }
    if (/^---+$/.test(l.trim())) { out.push({ type: 'divider', divider: {} }); continue; }
    if (/^\|/.test(l)) {
      const rows = []; for (; i < L.length && /^\|/.test(L[i]); i++) { if (/^\|[\s\-:|]+\|$/.test(L[i].trim())) continue; rows.push(L[i].trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())); } i--;
      const w = Math.max(...rows.map(r => r.length));
      out.push({ type: 'table', table: { table_width: w, has_column_header: true, has_row_header: false, children: rows.map(r => ({ type: 'table_row', table_row: { cells: Array.from({ length: w }, (_, k) => inline(r[k] || '')) } })) } });
      continue;
    }
    out.push({ type: 'paragraph', paragraph: { rich_text: inline(l) } });
  }
  return out;
}
async function append(env, id, blocks) { for (let i = 0; i < blocks.length; i += 100) await N(env, 'blocks/' + id + '/children', 'PATCH', { children: blocks.slice(i, i + 100) }); }

async function schemaOf(env, ds) { const j = await N(env, 'data_sources/' + ds); return j.properties; }
function toProps(schema, props) {
  const o = {}, dates = {};
  for (const [k, v] of Object.entries(props || {})) {
    const dm = k.match(/^date:(.+):(start|end|is_datetime)$/);
    if (dm) { (dates[dm[1]] = dates[dm[1]] || {})[dm[2]] = v; continue; }
    const s = schema[k]; if (!s) continue;
    const t = s.type;
    if (t === 'title') o[k] = { title: inline(v == null ? '' : String(v)) };
    else if (t === 'rich_text') o[k] = { rich_text: v ? inline(String(v)) : [] };
    else if (t === 'select') o[k] = { select: v ? { name: String(v) } : null };
    else if (t === 'status') o[k] = { status: v ? { name: String(v) } : null };
    else if (t === 'number') o[k] = { number: v == null || v === '' ? null : Number(v) };
    else if (t === 'checkbox') o[k] = { checkbox: v === '__YES__' || v === true };
    else if (t === 'email' || t === 'phone_number' || t === 'url') o[k] = { [t]: v || null };
    else if (t === 'multi_select') o[k] = { multi_select: (Array.isArray(v) ? v : JSON.parse(v || '[]')).map(n => ({ name: n })) };
    else if (t === 'relation') o[k] = { relation: (Array.isArray(v) ? v : JSON.parse(v || '[]')).map(u => ({ id: nid(u) })) };
  }
  for (const [k, d] of Object.entries(dates)) if (schema[k]) o[k] = { date: d.start ? { start: d.start, end: d.end || null } : null };
  return o;
}

async function updatePage(env, inp) {
  const pid = nid(inp.page_id);
  if (inp.command === 'update_properties') {
    const p = await N(env, 'pages/' + pid);
    const ds = p.parent && p.parent.data_source_id;
    const sc = ds ? await schemaOf(env, ds) : {};
    await N(env, 'pages/' + pid, 'PATCH', { properties: toProps(sc, inp.properties) });
    return { page_id: pid };
  }
  if (inp.command === 'insert_content') { await append(env, pid, md2blocks(inp.content)); return { page_id: pid }; }
  if (inp.command === 'replace_content') {
    const kids = await N(env, 'blocks/' + pid + '/children?page_size=100');
    for (const b of kids.results) await N(env, 'blocks/' + b.id, 'DELETE');
    await append(env, pid, md2blocks(inp.new_str));
    return { page_id: pid };
  }
  if (inp.command === 'update_content') {
    const all = []; const walk = bs => bs.forEach(b => { all.push(b); if (b._kids) walk(b._kids); });
    walk(await children(env, pid));
    for (const u of inp.content_updates || []) {
      const hit = all.find(b => { const v = b[b.type]; return v && v.rich_text && plain(v.rich_text).includes(u.old_str); });
      if (!hit) throw new Error('Text to replace not found on the page');
      const v = hit[hit.type], nt = plain(v.rich_text).replace(u.old_str, u.new_str);
      const body = { [hit.type]: hit.type === 'code' ? { rich_text: chunks(nt).map(c => ({ type: 'text', text: { content: c } })), language: v.language } : { rich_text: inline(nt) } };
      await N(env, 'blocks/' + hit.id, 'PATCH', body);
    }
    return { page_id: pid };
  }
  throw new Error('Unsupported command ' + inp.command);
}

async function createPages(env, inp) {
  const ds = inp.parent && (inp.parent.data_source_id || inp.parent.database_id);
  const sc = await schemaOf(env, ds);
  const out = [];
  for (const pg of inp.pages || []) {
    const blocks = md2blocks(pg.content || '');
    const p = await N(env, 'pages', 'POST', { parent: { type: 'data_source_id', data_source_id: ds }, properties: toProps(sc, pg.properties), children: blocks.slice(0, 100) });
    if (blocks.length > 100) await append(env, p.id, blocks.slice(100));
    out.push({ id: p.id, url: 'https://www.notion.so/' + nodash(p.id) });
  }
  return { pages: out };
}

// Delete = move to Notion trash. Only TTS QUOTES rows can be trashed from the app.
const QUOTES_DS = '3a34ba6b-d4a7-80f7-938d-000be0b6098e';
async function trashQuotes(env, inp) {
  const out = [];
  for (const id of (inp.page_ids || []).slice(0, 20)) {
    const pid = nid(id); if (!pid) continue;
    const p = await N(env, 'pages/' + pid);
    if (nodash(p.parent && p.parent.data_source_id) !== nodash(QUOTES_DS)) throw new Error('Only TTS QUOTES pages can be deleted from the app');
    await N(env, 'pages/' + pid, 'PATCH', { in_trash: true });
    out.push(pid);
  }
  return { trashed: out };
}

// ---------------- Google Routes (live traffic) ----------------
function decode(str) {
  let i = 0, lat = 0, lng = 0; const c = [];
  while (i < str.length) {
    for (const k of [0, 1]) { let r = 0, s = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lng += d; else lat += d; }
    c.push([lng / 1e5, lat / 1e5]);
  }
  return c;
}
async function route(b, env) {
  if (!env.GMAPS_KEY) return json({ error: 'GMAPS_KEY not set' }, 503);
  const pts = (b.pts || []).map(p => ({ location: { latLng: { latitude: p[0], longitude: p[1] } } }));
  if (pts.length < 2) return json({ error: 'need 2 points' }, 400);
  const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': env.GMAPS_KEY, 'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.duration,routes.legs.distanceMeters' },
    body: JSON.stringify({ origin: pts[0], destination: pts[pts.length - 1], intermediates: pts.slice(1, -1), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE' })
  });
  const j = await r.json();
  const rt = j.routes && j.routes[0];
  if (!rt) return json({ error: (j.error && j.error.message) || 'no route' }, 502);
  const sec = d => parseInt(String(d || '0'), 10);
  return json({ routes: [{ duration: sec(rt.duration), distance: rt.distanceMeters, legs: (rt.legs || []).map(l => ({ duration: sec(l.duration), distance: l.distanceMeters })), geometry: { coordinates: decode(rt.polyline.encodedPolyline) } }] });
}

// ---------------- Google Places: real local businesses for Trade prospects ----------------
async function places(b, env) {
  if (!env.GMAPS_KEY) return json({ error: 'GMAPS_KEY not set' }, 503);
  const q = String(b.q || '').slice(0, 120).trim();
  if (!q) return json({ error: 'need q' }, 400);
  const body = { textQuery: q, regionCode: 'GB', pageSize: 20 };
  const R = b.rect;
  if (Array.isArray(R) && R.length === 4 && R.every(x => isFinite(+x))) body.locationRestriction = { rectangle: { low: { latitude: +R[0], longitude: +R[1] }, high: { latitude: +R[2], longitude: +R[3] } } };
  else if (Array.isArray(b.ll) && b.ll.length === 2) body.locationBias = { circle: { center: { latitude: +b.ll[0], longitude: +b.ll[1] }, radius: 15000 } };
  const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': env.GMAPS_KEY, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.location,places.businessStatus,places.googleMapsUri,places.primaryTypeDisplayName' },
    body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = (j.error && j.error.message) || ('HTTP ' + r.status);
    return json({ error: /not been used|disabled|PERMISSION_DENIED|not authorized/i.test(m) ? 'Turn on "Places API (New)" for your Google key in Google Cloud.' : 'Google: ' + m }, 502);
  }
  return json({ places: (j.places || []).filter(p => p.businessStatus !== 'CLOSED_PERMANENTLY').map(p => ({
    id: p.id, name: p.displayName && p.displayName.text || '', addr: p.formattedAddress || '', phone: p.nationalPhoneNumber || '',
    web: p.websiteUri || '', rating: p.rating || null, reviews: p.userRatingCount || 0,
    ll: p.location ? [p.location.latitude, p.location.longitude] : null, maps: p.googleMapsUri || '',
    type: p.primaryTypeDisplayName && p.primaryTypeDisplayName.text || ''
  })) });
}
