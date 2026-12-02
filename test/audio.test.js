/* Revision H9: one AudioContext, reused, instead of a new one per chime. */
const test = require('node:test');
const assert = require('node:assert');
const { readSource, slice } = require('./helpers/load-source');

function load(window) {
    const block = slice(readSource(), 'let audioCtxShared = null;', 'function playReminderChime');
    const body = block.slice(0, block.lastIndexOf('function playReminderChime'));
    return new Function('window', `${body}; return { sharedAudioContext };`)(window);
}

function fakeWindow() {
    const made = [];
    class FakeCtx { constructor() { this.state = 'running'; made.push(this); } resume() { this.state = 'running'; return Promise.resolve(); } }
    return { window: { AudioContext: FakeCtx }, made };
}

test('every chime reuses the same context', () => {
    const { window, made } = fakeWindow();
    const { sharedAudioContext } = load(window);
    for (let i = 0; i < 100; i++) sharedAudioContext();
    assert.strictEqual(made.length, 1);
});

test('a suspended context is resumed, a closed one replaced', () => {
    const { window, made } = fakeWindow();
    const { sharedAudioContext } = load(window);
    const ctx = sharedAudioContext();
    ctx.state = 'suspended';
    assert.strictEqual(sharedAudioContext(), ctx);
    assert.strictEqual(ctx.state, 'running');
    ctx.state = 'closed';
    assert.notStrictEqual(sharedAudioContext(), ctx);
    assert.strictEqual(made.length, 2);
});

test('no sound creates its own context any more', () => {
    const src = readSource();
    const creations = src.match(/new \(window\.AudioContext \|\| window\.webkitAudioContext\)\(\)/g) || [];
    assert.strictEqual(creations.length, 1, 'only sharedAudioContext() may create one');
});
