'use strict';
/* Signing in a chat (OAuth 2.1 with PKCE), for clients that cannot be given a fixed token.

   Everything a stranger can reach only exists while at least one board has its direct Buddy connection turned on.
   A person agrees on a page of this server: the boards their browser may open, or one board by a code from the Buddy
   workspace. The result is an ordinary grant of these boards (see boards.js), to be revoked there.

   Clients register themselves (RFC 7591). Nothing is stored for that: the client id is the signed registration.
   Client ID metadata documents are not supported, because the server would have to fetch addresses a stranger names. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CODE_TTL = 5 * 60e3;
const ACCESS_TTL = 3600e3;
const REPLAY = 2 * 60e3; // a client that never got the answer may use the previous refresh token once more
const SCOPES = ['twine:read', 'twine:write'];
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const secret = prefix => prefix + crypto.randomBytes(32).toString('base64url');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const LOOPBACK = ['127.0.0.1', '[::1]', 'localhost'];

function goodRedirect(uri) {
  try {
    const u = new URL(uri);
    return uri.length <= 500 && !u.hash && !u.username && (u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.includes(u.hostname)));
  } catch (e) { return false; }
}
// a program on the same machine listens on whatever port is free
function sameRedirect(registered, uri) {
  if (registered === uri) return true;
  try {
    const a = new URL(registered), b = new URL(uri);
    return a.protocol === 'http:' && b.protocol === 'http:' && LOOPBACK.includes(a.hostname) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
  } catch (e) { return false; }
}

function createOauth({ boards, dataDir, originOf, clientIp, tokenOf, Limiter }) {
  const file = path.join(dataDir, 'oauth.key');
  let key = null;
  const keyOf = () => {
    if (key) return key;
    try { key = fs.readFileSync(file); }
    catch (e) {
      if (e.code !== 'ENOENT') throw e;
      fs.writeFileSync(file, (key = crypto.randomBytes(32)), { mode: 0o600 });
    }
    return key;
  };
  const codes = new Map(), requests = new Limiter(60, 60e3);
  const sign = data => crypto.createHmac('sha256', keyOf()).update(data).digest('base64url');
  const clientOf = id => {
    const [data, mac] = String(id || '').split('.');
    if (!data || !mac || data.length > 6000) return null;
    const good = Buffer.from(sign(data)), given = Buffer.from(mac);
    if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
    return JSON.parse(Buffer.from(data, 'base64url').toString());
  };
  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...headers });
    res.end(JSON.stringify(body));
  };
  const resourceOf = req => originOf(req) + '/mcp';
  const page = (res, status, body, redirect = '') => {
    let to = '';
    try { to = new URL(redirect).origin; } catch (e) {}
    res.writeHead(status, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${to}; frame-ancestors 'none'; base-uri 'none'`
    });
    res.end(`<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Twine Buddy verbinden</title><style>
:root{color-scheme:light}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#cdd9c9;color:#263623;font:16px/1.45 system-ui,sans-serif}
main{box-sizing:border-box;width:min(440px,94vw);margin:16px 0;padding:22px;background:#e4ebe0;border:2px solid #ff952f;border-radius:14px}
h1{font-size:20px;margin:0 0 6px}p{margin:8px 0}small{color:#52644c}label{display:flex;gap:9px;align-items:center;padding:7px 0}
fieldset{border:0;border-top:1px solid #a3b29e;margin:12px 0 0;padding:8px 0 0}legend{padding:0 6px 0 0;font-weight:600}input[type=text]{font:inherit;box-sizing:border-box;width:100%;padding:9px;border:1px solid #a3b29e;border-radius:8px;letter-spacing:.12em;text-transform:uppercase}
.go{display:flex;gap:10px;margin-top:16px}button{font:inherit;font-weight:600;flex:1;padding:10px;border-radius:9px;border:1px solid #a3b29e;background:#fff;cursor:pointer}button[value=yes]{background:#30482d;color:#39ff14;border-color:#ff952f}.bad{color:#a4161a;font-weight:600}</style><main>${body}</main></html>`);
  };

  // checks what a client asks for; returns { problem } (page) or { error } (goes back to the client) or the request
  function readRequest(req, q) {
    let client;
    try { client = clientOf(q.get('client_id')); } catch (e) {}
    const redirect = q.get('redirect_uri') || (client?.r.length === 1 ? client.r[0] : '');
    if (!client || !goodRedirect(redirect) || !client.r.some(r => sameRedirect(r, redirect))) return { problem: 'Diese Anfrage gehört zu keinem angemeldeten Programm.' };
    const out = { client, redirect, state: q.get('state') || '', id: q.get('client_id') };
    if (q.get('response_type') !== 'code') return { ...out, error: 'unsupported_response_type' };
    if (!/^[A-Za-z0-9_-]{43}$/.test(q.get('code_challenge') || '') || q.get('code_challenge_method') !== 'S256') return { ...out, error: 'invalid_request' };
    if (q.get('resource') && q.get('resource').replace(/\/$/, '') !== resourceOf(req)) return { ...out, error: 'invalid_target' };
    const scope = (q.get('scope') || '').split(/\s+/);
    return { ...out, challenge: q.get('code_challenge'), write: !q.get('scope') || scope.includes('twine:write') };
  }
  const back = (req, res, { redirect, state }, params) => {
    const to = new URL(redirect);
    for (const [k, v] of Object.entries({ ...params, ...(state ? { state } : {}), iss: originOf(req) })) to.searchParams.set(k, v);
    res.writeHead(303, { location: to.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
    res.end();
  };
  const form = (req, res, r, q, wrong = '') => {
    const token = tokenOf(req), mine = token ? boards.list(token).filter(b => boards.linkOf(b.id).on) : [];
    const hidden = ['client_id', 'redirect_uri', 'response_type', 'state', 'code_challenge', 'code_challenge_method', 'resource', 'scope']
      .filter(k => q.get(k) !== null).map(k => `<input type="hidden" name="${k}" value="${esc(q.get(k))}">`).join('');
    page(res, wrong ? 403 : 200, `<h1>Twine Buddy verbinden</h1><p><b>${esc(r.client.n || 'Ein Programm')}</b> möchte auf Gespräche in Twine zugreifen.<br><small>Zurück zu ${esc(new URL(r.redirect).host)}</small></p>
${wrong ? `<p class="bad">${wrong}</p>` : ''}<form method="post" action="/oauth/authorize">${hidden}
${mine.length ? `<fieldset><legend>Boards</legend>${mine.map(b => `<label><input type="checkbox" name="board" value="${b.id}">${esc(b.title || 'Board')}</label>`).join('')}</fieldset>` : ''}
<fieldset><legend>${mine.length ? 'Oder mit Code' : 'Code'}</legend><p><small>Den Code zeigt Twine im Buddy-Bereich unter „Verbindung“.</small></p><input type="text" name="code" autocomplete="off" maxlength="12" aria-label="Code"></fieldset>
<fieldset><legend>Rechte</legend><label><input type="checkbox" checked disabled>Karten und Analysen lesen</label>${r.write ? '<label><input type="checkbox" name="write" value="1">Änderungen einreichen</label>' : ''}<p><small>Ob Änderungen erst vorgeschlagen oder direkt übernommen werden, legt ihr in Twine fest. Dort lässt sich der Zugriff auch jederzeit beenden. Gelesene Inhalte gehen an den Anbieter dieses Programms.</small></p></fieldset>
<div class="go"><button name="answer" value="no">Ablehnen</button><button name="answer" value="yes">Verbinden</button></div></form>`, r.redirect);
  };

  function issue(boardIds, client, write) {
    const access = secret('twb_'), refresh = secret('twr_');
    boards.addGrants(boardIds, { name: client.n || 'Chat', kind: 'oauth', client: sha(client.id).slice(0, 16), write, hash: sha(access), exp: Date.now() + ACCESS_TTL, refresh: sha(refresh) });
    return { access, refresh };
  }
  const tokens = ({ access, refresh }, write) => ({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: write ? SCOPES.join(' ') : SCOPES[0] });

  function token(req, res, q) {
    const type = q.get('grant_type');
    if (type === 'authorization_code') {
      const c = codes.get(q.get('code'));
      codes.delete(q.get('code'));
      const verifier = q.get('code_verifier') || '';
      if (!c || c.exp < Date.now() || c.id !== q.get('client_id') || (q.get('redirect_uri') && q.get('redirect_uri') !== c.redirect) ||
          (q.get('resource') && q.get('resource').replace(/\/$/, '') !== resourceOf(req)) ||
          !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || crypto.createHash('sha256').update(verifier).digest('base64url') !== c.challenge)
        return json(res, 400, { error: 'invalid_grant' });
      const open = c.boards.filter(id => boards.linkOf(id).on);
      if (!open.length) return json(res, 400, { error: 'invalid_grant' });
      return json(res, 200, tokens(issue(open, { ...c.client, id: c.id }, c.write), c.write));
    }
    if (type === 'refresh_token') {
      const client = sha(q.get('client_id')).slice(0, 16), given = q.get('refresh_token');
      let found = boards.grantsOf(given, 'refresh');
      if (!found.length) found = boards.grantsOf(given, 'prev').filter(f => f.grant.turned > Date.now() - REPLAY);
      found = found.filter(f => f.grant.client === client);
      if (!found.length) return json(res, 400, { error: 'invalid_grant' });
      const access = secret('twb_'), refresh = secret('twr_');
      boards.changeGrants(found, { hash: sha(access), refresh: sha(refresh), prev: sha(given), turned: Date.now(), exp: Date.now() + ACCESS_TTL });
      return json(res, 200, tokens({ access, refresh }, found[0].grant.write));
    }
    json(res, 400, { error: 'unsupported_grant_type' });
  }

  /* Returns true if the request was for this module. `readBody` gives the body as text. */
  return async function handle(req, res, url, readBody) {
    const p = url.pathname, m = req.method, origin = originOf(req);
    if (!p.startsWith('/oauth/') && !/^\/\.well-known\/(oauth-protected-resource|oauth-authorization-server)(\/mcp)?$/.test(p)) return false;
    if (!boards.anyLink()) { res.writeHead(404); res.end(); return true; }
    if (m === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, mcp-protocol-version', 'access-control-allow-methods': 'GET, POST' }); res.end(); return true; }
    if (requests.full(clientIp(req))) { json(res, 429, { error: 'temporarily_unavailable' }); return true; }
    requests.hit(clientIp(req));
    if (p.startsWith('/.well-known/oauth-protected-resource') && m === 'GET')
      json(res, 200, { resource: resourceOf(req), authorization_servers: [origin], scopes_supported: SCOPES, bearer_methods_supported: ['header'], resource_name: 'Twine' });
    else if (p.startsWith('/.well-known/') && m === 'GET')
      json(res, 200, { issuer: origin, authorization_endpoint: origin + '/oauth/authorize', token_endpoint: origin + '/oauth/token', registration_endpoint: origin + '/oauth/register', revocation_endpoint: origin + '/oauth/revoke',
        response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'], scopes_supported: [...SCOPES, 'offline_access'], authorization_response_iss_parameter_supported: true });
    else if (p === '/oauth/register' && m === 'POST') {
      let b;
      try { b = JSON.parse(await readBody(16e3)); } catch (e) { b = null; }
      const uris = b?.redirect_uris;
      if (!Array.isArray(uris) || !uris.length || uris.length > 8 || !uris.every(u => typeof u === 'string' && goodRedirect(u))) json(res, 400, { error: 'invalid_redirect_uri' });
      else {
        const name = String(b.client_name || '').replace(/[\x00-\x1f]/g, '').slice(0, 60), data = Buffer.from(JSON.stringify({ r: uris, n: name })).toString('base64url');
        json(res, 201, { client_id: data + '.' + sign(data), client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: uris,
          grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' });
      }
    } else if (p === '/oauth/authorize' && (m === 'GET' || m === 'POST')) {
      const q = m === 'GET' ? url.searchParams : new URLSearchParams(await readBody(16e3)), r = readRequest(req, q);
      if (r.problem) page(res, 400, `<h1>Das geht nicht</h1><p>${r.problem}</p>`);
      else if (r.error) back(req, res, r, { error: r.error });
      else if (m === 'GET') form(req, res, r, q);
      // only the page above may send this form
      else if (req.headers.origin !== origin) page(res, 403, '<h1>Das geht nicht</h1><p>Bitte beginne noch einmal im Chat.</p>');
      else if (q.get('answer') !== 'yes') back(req, res, r, { error: 'access_denied' });
      else {
        const cookie = tokenOf(req), chosen = new Set(q.getAll('board').filter(id => cookie && boards.canAccess(id, cookie) && boards.linkOf(id).on));
        const typed = (q.get('code') || '').trim(), paired = typed && boards.usePairing(typed, clientIp(req));
        if (paired) chosen.add(paired);
        if ((typed && !paired) || !chosen.size) form(req, res, r, q, typed ? 'Dieser Code gilt nicht (mehr).' : 'Wähle ein Board oder gib einen Code ein.');
        else {
          for (const [c, x] of codes) if (x.exp < Date.now()) codes.delete(c);
          const code = crypto.randomBytes(32).toString('base64url');
          codes.set(code, { id: r.id, client: r.client, redirect: r.redirect, challenge: r.challenge, boards: [...chosen], write: r.write && q.get('write') === '1', exp: Date.now() + CODE_TTL });
          back(req, res, r, { code });
        }
      }
    } else if (p === '/oauth/token' && m === 'POST') token(req, res, new URLSearchParams(await readBody(16e3)));
    else if (p === '/oauth/revoke' && m === 'POST') {
      const t = new URLSearchParams(await readBody(16e3)).get('token');
      boards.changeGrants([...boards.grantsOf(t), ...boards.grantsOf(t, 'refresh')].filter(f => f.grant.kind === 'oauth'), null);
      json(res, 200, {});
    } else { res.writeHead(405); res.end(); }
    return true;
  };
}

module.exports = { createOauth, goodRedirect, sameRedirect };
