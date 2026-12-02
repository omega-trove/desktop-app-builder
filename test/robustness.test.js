/* Smaller 2.0.0 fixes that live in glue code (revisions DT2-12, DT2-14,
   DT2-18, DT2-19, DL-8). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { readSource, slice } = require('./helpers/load-source');

const main = () => fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');

test('one live-view poll at a time, released whatever happens', () => {
    const check = slice(readSource(), 'async function checkStreamStatus', '\n}');
    assert.match(check, /if \(!isTracking \|\| streamCheckInFlight\) return;/);
    assert.match(check, /finally \{\s*streamCheckInFlight = false;/);
});

test('stopping switches meeting mode off', () => {
    const stop = slice(readSource(), 'async function stopTrackingNow', 'isTracking = false;') + slice(readSource(), 'isTracking = false;\n    // Meeting mode', 'meetingToggle.checked = false;');
    assert.match(stop, /meetingToggle\.checked = false;/);
});

test('a crashed or hung tracker page is reloaded and the focus trap released', () => {
    const src = main();
    assert.match(src, /'render-process-gone'[\s\S]*distractionLockActive = false[\s\S]*webContents\.reload\(\)/);
    assert.match(src, /'unresponsive'[\s\S]*forcefullyCrashRenderer\(\)/);
});

test('a packaged app without env.json stops with a message instead of using localhost', () => {
    const src = main();
    assert.match(src, /if \(configMissing && app\.isPackaged\) \{[\s\S]*showErrorBox[\s\S]*app\.exit\(1\)/);
});

test('activities and screenshots say when they were captured', () => {
    const src = readSource();
    assert.match(slice(src, 'const activities = [{', '}];'), /captured_at: new Date\(\)\.toISOString\(\)/);
    assert.match(src, /formData\.append\('captured_at', new Date\(item\.timestamp\)\.toISOString\(\)\)/, 'a queued screenshot keeps its capture time');
});
