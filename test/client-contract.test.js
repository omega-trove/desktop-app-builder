/* What every request carries, and what a refusal does (revisions DT2-10,
   DL-5, H1, CT-6). */
const test = require('node:test');
const assert = require('node:assert');
const { readSource, slice } = require('./helpers/load-source');

function loadFetch({ status = 200, info = { version: '2.0.0', platform: 'win32', osRelease: '10.0.22631' } } = {}) {
    const block = slice(readSource(), 'let clientInfo = null;', "        throw expired;\n    }\n    return res;\n}");
    const seen = { calls: [], navigated: null };
    const api = new Function('fetch', 'window', 'seen', 'info', `
        const token = 'tok';
        let isTracking = false;
        const stopTracking = async () => {};
        const localStorage = { removeItem() {} };
        const console = { warn() {}, error() {}, log() {} };
        ${block}
        clientInfo = info;
        return { fetchWithAuth, clientNowEpoch,
                 setStopInProgress(v) { stopInProgress = v; },
                 get loginRedirectAfterStop() { return loginRedirectAfterStop; } };
    `)(
        async (url, opts) => { seen.calls.push({ url, opts }); return { status }; },
        { electronAPI: { clearToken() {}, navigateTo(p) { seen.navigated = p; } } },
        seen, info
    );
    return { api, seen };
}

test('every request says which app version and OS sent it', async () => {
    const { api, seen } = loadFetch();
    await api.fetchWithAuth('https://x/api/tracking/rules');
    const h = seen.calls[0].opts.headers;
    assert.strictEqual(h['X-Client-Version'], '2.0.0');
    assert.strictEqual(h['X-Client-Platform'], 'win32 10.0.22631');
    assert.strictEqual(h.Authorization, 'Bearer tok');
});

test('a 401 is marked as session expired, so the queue does not blame the item', async () => {
    const { api, seen } = loadFetch({ status: 401 });
    await assert.rejects(api.fetchWithAuth('https://x/api/tracking/activity'), (err) => err.authExpired === true);
    assert.strictEqual(seen.navigated, 'login');
});

test('the PC clock is sent in seconds', () => {
    const { api } = loadFetch();
    const now = Math.floor(Date.now() / 1000);
    assert.ok(Math.abs(api.clientNowEpoch() - now) <= 1);
});

test('stops and the offline sync carry the PC clock', () => {
    const src = readSource();
    assert.strictEqual((src.match(/client_now_epoch: clientNowEpoch\(\)/g) || []).length, 4,
        'the live stop, the recovery stop, the queued stop and the session sync');
});

test('a live activity refused by a busy or failing server is kept, not lost', () => {
    const upload = slice(readSource(), 'async function uploadActivity', '// ANTI-CHEAT JIGGLER DETECTION');
    const check = upload.indexOf('response.status >= 500 || response.status === 408 || response.status === 429');
    const json = upload.indexOf('const data = await response.json();');
    assert.ok(check > 0 && check < json, 'the status is checked before the body is used');
    assert.match(upload, /throw new SyncUnavailableError\(\);[\s\S]*catch\(e\) \{[\s\S]*offline_activities/,
        'and the catch buffers it to the queue');
});

test('a 401 during a stop waits for the stop to be queued before going to login (revision CT-8)', async () => {
    const { api, seen } = loadFetch({ status: 401 });
    api.setStopInProgress(true);
    await assert.rejects(api.fetchWithAuth('https://x/api/tracking/session/5/stop'), (err) => err.authExpired === true);
    assert.strictEqual(seen.navigated, null, 'not yet: the stop is still writing its offline copy');
    assert.strictEqual(api.loginRedirectAfterStop, true, 'stopTracking() goes to login when it is done');
});

test('stopTracking always ends by going to login when a 401 asked it to', () => {
    const wrapper = slice(readSource(), 'async function stopTracking(options = {}) {', 'async function stopTrackingNow');
    assert.match(wrapper, /finally \{[\s\S]*loginRedirectAfterStop[\s\S]*goToLogin\(\)/);
});


test('logging out revokes the token on the server, after sending the queue (revision DT-9)', async () => {
    const src = readSource();
    const handler = slice(src, "document.getElementById('logoutBtn').addEventListener", "window.electronAPI.navigateTo('login');\n});");
    const flush = handler.indexOf('flushOfflineQueue()');
    const revoke = handler.indexOf('await revokeToken();');
    const clear = handler.indexOf('window.electronAPI.clearToken();');
    assert.ok(flush > 0 && flush < revoke && revoke < clear, 'queue, then revoke, then forget');

    const fn = slice(src, 'async function revokeToken', '\n}');
    const calls = [];
    const revokeToken = new Function('fetch', 'console', `const API_BASE = 'https://x/api'; const token = 'tok'; ${fn}; return revokeToken;`)(
        async (url, opts) => { calls.push({ url, auth: opts.headers.Authorization, method: opts.method }); return { ok: true }; },
        { warn() {} });
    assert.strictEqual(await revokeToken(), true);
    assert.deepStrictEqual(calls, [{ url: 'https://x/api/auth/logout', auth: 'Bearer tok', method: 'POST' }]);

    const failing = new Function('fetch', 'console', `const API_BASE = 'https://x/api'; const token = 'tok'; ${fn}; return revokeToken;`)(
        async () => { throw new TypeError('Failed to fetch'); }, { warn() {} });
    assert.strictEqual(await failing(), false, 'offline: logout still goes ahead');
});
