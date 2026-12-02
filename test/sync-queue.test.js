/* The offline drain must not lose data, must not stall on one bad item, and
   must not quarantine a healthy queue when the server is simply down. */
const test = require('node:test');
const assert = require('node:assert');
const { readSource, slice } = require('./helpers/load-source');
const { createFakeDb } = require('./helpers/fake-idb');

function loadQueue(db) {
    const src = readSource();
    const block = slice(src, 'const MAX_SYNC_ATTEMPTS = 5;', 'async function flushOfflineQueue');
    const body = block.slice(0, block.lastIndexOf('async function flushOfflineQueue'));

    const factory = new Function(
        'offlineDb',
        'console',
        `
        ${body}
        return { drainQueue, recordItemFailure, assertItemLevelFailure, SyncUnavailableError,
                 SkipItemError, isTransportFailure, readAll, removeFrom, putInto, MAX_SYNC_ATTEMPTS };
        `
    );
    return factory(db, { error() {}, warn() {}, log() {} });
}

test('a synced item is purged from the queue', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 1 }, { id: 2 }] });
    const q = loadQueue(db);

    await q.drainQueue('offline_activities', 'id', async () => {});
    assert.deepStrictEqual(db.stores.offline_activities, []);
});

test('one rejected item does not block the rest of the queue', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    const q = loadQueue(db);

    const sent = [];
    await q.drainQueue('offline_activities', 'id', async (item) => {
        sent.push(item.id);
        if (item.id === 2) throw new Error('undecryptable'); // item-level failure
    });

    // The old implementation broke out of the loop here and never reached 3.
    assert.deepStrictEqual(sent, [1, 2, 3]);
    assert.deepStrictEqual(db.stores.offline_activities.map((r) => r.id), [2]);
    assert.strictEqual(db.stores.offline_activities[0].sync_attempts, 1);
});

test('a persistently rejected item leaves the queue for dead_letter, never deleted', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 7 }] });
    const q = loadQueue(db);

    for (let i = 0; i < q.MAX_SYNC_ATTEMPTS; i++) {
        await q.drainQueue('offline_activities', 'id', async () => { throw new Error('rejected'); });
    }
    assert.deepStrictEqual(db.stores.offline_activities, [], 'poison item should be quarantined');
    assert.strictEqual(db.stores.dead_letter.length, 1, 'kept in dead_letter (revision H1)');
    assert.strictEqual(db.stores.dead_letter[0].store, 'offline_activities');
    assert.strictEqual(db.stores.dead_letter[0].item.id, 7);
    assert.strictEqual(db.stores.dead_letter[0].reason, 'rejected');
});

test('a server outage does not consume retries or drop anything', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    const q = loadQueue(db);

    for (let i = 0; i < q.MAX_SYNC_ATTEMPTS + 3; i++) {
        await q.drainQueue('offline_activities', 'id', async () => {
            throw new q.SyncUnavailableError();
        });
    }

    assert.strictEqual(db.stores.offline_activities.length, 3, 'nothing may be dropped while the server is down');
    for (const row of db.stores.offline_activities) {
        assert.strictEqual(row.sync_attempts, undefined, 'an outage is not the item\'s fault');
    }
});

test('an outage abandons the cycle rather than hammering every item', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    const q = loadQueue(db);

    let attempts = 0;
    await q.drainQueue('offline_activities', 'id', async () => {
        attempts++;
        throw new q.SyncUnavailableError();
    });
    assert.strictEqual(attempts, 1, 'should stop at the first transport failure');
});

function response(status, body) {
    return { status, clone() { return { json: async () => { if (body === undefined) throw new Error('no body'); return body; } }; } };
}

test('assertItemLevelFailure: 5xx, 408, 429 and a full quota are transport; other 4xx are the item', async () => {
    const q = loadQueue(createFakeDb());
    for (const status of [500, 503, 408, 429]) {
        await assert.rejects(q.assertItemLevelFailure(response(status)), q.SyncUnavailableError, `status ${status}`);
    }
    await assert.rejects(q.assertItemLevelFailure(null), q.SyncUnavailableError);
    await assert.rejects(q.assertItemLevelFailure(response(422, { storage_full: true, message: 'full' })), q.SyncUnavailableError,
        'a full storage quota must keep screenshots queued (revision H6)');
    await assert.doesNotReject(q.assertItemLevelFailure(response(422, { message: 'bad field' })));
    await assert.doesNotReject(q.assertItemLevelFailure(response(422)));
    await assert.doesNotReject(q.assertItemLevelFailure(response(404)));
});

// ---- revision H1: an unreachable server must never cost data -------------

for (const [label, make] of [
    ['a fetch TypeError (no network path to the server)', () => Object.assign(new TypeError('Failed to fetch'))],
    ['an AbortError (our timeout)', () => Object.assign(new Error('aborted'), { name: 'AbortError' })],
    ['a 401 (session ended)', () => Object.assign(new Error('Session expired'), { authExpired: true })],
]) {
    test(`${label} keeps every item and counts nothing, however long it lasts`, async () => {
        const db = createFakeDb({ offline_stops: [{ time_log_id: 1 }], offline_activities: [{ id: 1 }, { id: 2 }] });
        const q = loadQueue(db);

        for (let i = 0; i < q.MAX_SYNC_ATTEMPTS * 3; i++) {
            await q.drainQueue('offline_stops', 'time_log_id', async () => { throw make(); });
            await q.drainQueue('offline_activities', 'id', async () => { throw make(); });
        }

        assert.strictEqual(db.stores.offline_stops.length, 1, 'a queued stop must survive the outage');
        assert.strictEqual(db.stores.offline_activities.length, 2);
        for (const row of [...db.stores.offline_stops, ...db.stores.offline_activities]) {
            assert.strictEqual(row.sync_attempts, undefined);
        }
        assert.strictEqual((db.stores.dead_letter || []).length, 0);
    });
}

test('an item not sendable yet is skipped, and the items after it still go (revision H3)', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 1, time_log_id: 'local_x' }, { id: 2, time_log_id: 9 }] });
    const q = loadQueue(db);

    const sent = [];
    await q.drainQueue('offline_activities', 'id', async (item) => {
        if (String(item.time_log_id).startsWith('local_')) throw new q.SkipItemError();
        sent.push(item.id);
    });

    assert.deepStrictEqual(sent, [2]);
    assert.deepStrictEqual(db.stores.offline_activities.map((r) => r.id), [1], 'the waiting item stays');
    assert.strictEqual(db.stores.offline_activities[0].sync_attempts, undefined, 'and is not blamed');
});

test('a failed IndexedDB read settles instead of hanging', async () => {
    const db = createFakeDb({ offline_activities: [{ id: 1 }] });
    db.failures.read.add('offline_activities');
    const q = loadQueue(db);

    // The old code awaited a promise with no reject path and no onerror, so this
    // never returned and every later flush piled up behind it.
    await assert.doesNotReject(
        Promise.race([
            q.drainQueue('offline_activities', 'id', async () => {}),
            new Promise((_, rej) => setTimeout(() => rej(new Error('drain hung')), 1000)),
        ])
    );
});

test('one flush cycle sends at most MAX_ITEMS_PER_CYCLE items (revision CT-3)', async () => {
    const rows = Array.from({ length: 150 }, (_, i) => ({ id: i + 1 }));
    const db = createFakeDb({ offline_activities: rows });
    const q = loadQueue(db);
    let sent = 0;
    await q.drainQueue('offline_activities', 'id', async () => { sent++; });
    assert.strictEqual(sent, 60);
    assert.strictEqual(db.stores.offline_activities.length, 90, 'the rest wait for the next cycles');
});

