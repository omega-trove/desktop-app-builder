/* Revision H5 / DT-3: app names. From July 2026 the server only ever received
   "Unknown", "[In" and "[في": the helper never ran from inside app.asar, and
   the renderer kept the first word of whatever title it had. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSource, slice } = require('./helpers/load-source');

const MAIN = path.join(__dirname, '..', 'src', 'main', 'main.js');
const mainSource = () => fs.readFileSync(MAIN, 'utf8');

function renderer() {
    const block = slice(readSource(), 'async function activeWindowInfo', 'async function uploadActivity');
    const body = block.slice(0, block.lastIndexOf('async function uploadActivity'));
    return (getActiveWindow) => new Function('window', `${body}; return { activeWindowInfo, appNameFor };`)({ electronAPI: { getActiveWindow } });
}

function main() {
    const src = mainSource();
    const parse = slice(src, 'function parseTrackerLine', '\n}');
    const where = slice(src, 'function windowTrackerPath', '\n}');
    return (dirname, sep) => new Function('__dirname', 'path', `${parse}\n${where}\nreturn { parseTrackerLine, windowTrackerPath };`)(
        dirname, { join: (...p) => p.join(sep), sep });
}

test('the process name is the app, whatever the title says', () => {
    const { appNameFor } = renderer()(async () => '');
    assert.strictEqual(appNameFor('WINWORD', 'Q4 report - Word'), 'WINWORD');
    assert.strictEqual(appNameFor('chrome', '[In Meeting] Standup - Google Meet'), 'chrome');
});

test('without a process name the title is read from its end, never its first word', () => {
    const { appNameFor } = renderer()(async () => '');
    assert.strictEqual(appNameFor('', 'Q4 report - Word'), 'Word');
    assert.strictEqual(appNameFor('', 'Inbox – Outlook'), 'Outlook');
    assert.strictEqual(appNameFor('', 'Unknown Window'), 'Unknown');
    assert.strictEqual(appNameFor('', ''), 'Unknown');
    assert.strictEqual(appNameFor('', 'Report -'), 'Report -', 'a trailing dash is not a separator');
    assert.notStrictEqual(appNameFor('', 'Unknown Window'), 'Unknown Window'.split(' ')[0] + 'x');
});

test('the meeting tag never becomes the app name', async () => {
    const src = readSource();
    const upload = slice(src, 'async function uploadActivity', 'const activities = [{');
    const appAt = upload.indexOf('appNameFor(activeWin.app, activeWin.title)');
    const tagAt = upload.indexOf("__('in_meeting_tag') + activeWindowTitle");
    assert.ok(appAt > 0 && appAt < tagAt, 'the app name is taken before the tag is added');
});

test('both answer shapes from the main process are read', async () => {
    const make = renderer();
    assert.deepStrictEqual(await make(async () => ({ app: 'Code', title: 'main.js' })).activeWindowInfo(), { app: 'Code', title: 'main.js' });
    assert.deepStrictEqual(await make(async () => 'Old helper title').activeWindowInfo(), { app: '', title: 'Old helper title' });
    assert.deepStrictEqual(await make(async () => null).activeWindowInfo(), { app: '', title: 'Unknown Window' });
});

test('helper lines: "<process>\\t<title>", or a bare title from the old helper', () => {
    const { parseTrackerLine } = main()('/x', '/');
    assert.deepStrictEqual(parseTrackerLine('chrome\tInbox - Gmail'), { app: 'chrome', title: 'Inbox - Gmail' });
    assert.deepStrictEqual(parseTrackerLine('Unknown Window'), { app: '', title: 'Unknown Window' });
    assert.deepStrictEqual(parseTrackerLine('explorer\t'), { app: 'explorer', title: 'Unknown Window' });
    assert.deepStrictEqual(parseTrackerLine(''), { app: '', title: 'Unknown Window' });
});

test('the helper is started from app.asar.unpacked, where Windows can run it', () => {
    const { windowTrackerPath } = main()('C:\\Program Files\\Omega Tracker\\resources\\app.asar\\src\\main', '\\');
    assert.strictEqual(windowTrackerPath(), 'C:\\Program Files\\Omega Tracker\\resources\\app.asar.unpacked\\src\\main\\window-tracker.exe');
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.ok((pkg.build.asarUnpack || []).includes('src/main/window-tracker.exe'), 'asarUnpack must ship it unpacked');
});

test('the packed checksum matches the shipped helper', () => {
    const dir = path.join(__dirname, '..', 'src', 'main');
    const expected = fs.readFileSync(path.join(dir, 'window-tracker.sha256'), 'utf8').trim();
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'window-tracker.exe'))).digest('hex');
    assert.strictEqual(actual, expected, 'rebuild the helper with the build script so the two agree');
});

test('a helper that failed to start no longer blocks the PowerShell fallback', () => {
    const start = slice(mainSource(), 'function startWindowTracker', "windowTrackerProcess.on('exit'");
    assert.match(start, /on\('error'[\s\S]*windowTrackerProcess = null/);
});
