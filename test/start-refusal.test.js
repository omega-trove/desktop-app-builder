/* Revision H4: a refused session start must not become an offline session
   that is synced and paid later. Only no answer, or a server failure, is
   "offline". */
const test = require('node:test');
const assert = require('node:assert');
const { readSource, slice } = require('./helpers/load-source');

function load() {
    const block = slice(readSource(), 'function startRefusal(', 'async function startTracking');
    const body = block.slice(0, block.lastIndexOf('async function startTracking'));
    return new Function(`${body}; return { startRefusal, isStartRefusal };`)();
}

test('a deactivated account (403), bad input (422), a rate limit (429) are refusals', () => {
    const { startRefusal, isStartRefusal } = load();
    for (const status of [400, 403, 409, 422, 429]) {
        const err = startRefusal({ status }, { message: 'Your account is inactive.' });
        assert.ok(isStartRefusal(err), `status ${status}`);
        assert.strictEqual(err.status, status);
    }
    assert.strictEqual(startRefusal({ status: 403 }, { message: 'Your account is inactive.' }).message, 'Your account is inactive.');
});

test('a server failure or no answer is offline, not a refusal', () => {
    const { startRefusal, isStartRefusal } = load();
    for (const status of [500, 502, 503, 408]) {
        assert.strictEqual(startRefusal({ status }, {}), null, `status ${status}`);
    }
    assert.strictEqual(startRefusal(null, null), null);
    assert.ok(!isStartRefusal(new TypeError('Failed to fetch')));
    assert.ok(!isStartRefusal(Object.assign(new Error('x'), { name: 'AbortError' })));
});

test('an ended session (401) is a refusal too: the app is going to the login screen', () => {
    const { isStartRefusal } = load();
    assert.ok(isStartRefusal(Object.assign(new Error('Session expired'), { authExpired: true })));
});

test('startTracking rethrows refusals instead of creating a local session', () => {
    const start = slice(readSource(), 'async function startTracking', '// options.skipServerStop');
    const offline = start.indexOf("Offline! creating shadow local session");
    const rethrow = start.indexOf('if (isStartRefusal(netErr)) throw netErr;');
    assert.ok(rethrow > 0 && rethrow < offline, 'the refusal check must come before the offline fallback');
});
