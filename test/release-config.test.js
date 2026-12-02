/* The release configuration (revisions DT-2, DT-6, DT-7, DT-11, H10). These
   are what a careless edit to package.json would silently undo. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const build = pkg.build;
const major = (v) => parseInt(String(v).replace(/^[^\d]*/, ''), 10);

test('version 2 on Electron 43 or later, updater 6.8.9 or later', () => {
    assert.ok(major(pkg.version) >= 2);
    assert.ok(major(pkg.devDependencies.electron) >= 43, 'Electron 29 is out of support (DT-7)');
    const [, minor, patch] = String(pkg.dependencies['electron-updater']).replace(/^[^\d]*/, '').split('.').map(Number);
    assert.ok(major(pkg.dependencies['electron-updater']) > 6 || minor > 8 || (minor === 8 && patch >= 9), 'electron-updater advisories');
});

test('Windows builds are signed by Omega Trove LLC, from the environment only', () => {
    const azure = build.win.azureSignOptions;
    assert.strictEqual(azure.publisherName, 'Omega Trove LLC', 'updates are only installed with this publisher (DT-2)');
    assert.ok(azure.endpoint && azure.codeSigningAccountName && azure.certificateProfileName);
    assert.strictEqual(build.win.sign, undefined, 'no custom script with machine paths (DT-11)');
    assert.ok(!fs.existsSync(path.join(ROOT, 'build', 'sign.js')));
});

test('no secrets file is used or shipped', () => {
    const text = JSON.stringify(pkg) + fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build.yml'), 'utf8');
    assert.doesNotMatch(text, /secrets\.json/);
    // An explicit allowlist: a platform-level `files` list replaces the global
    // one, which once packed .git, the tests and dist/ into app.asar.
    assert.deepStrictEqual(build.files, ['src/**/*', 'assets/**/*', 'env.json', 'package.json', '!src/main/window-tracker.cs']);
    for (const plat of ['win', 'mac', 'linux']) {
        assert.strictEqual((build[plat] || {}).files, undefined, `${plat} must not override files`);
    }
});

test('the security fuses are set (DT-6)', () => {
    assert.deepStrictEqual(build.electronFuses, {
        runAsNode: false,
        enableCookieEncryption: true,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableEmbeddedAsarIntegrityValidation: true,
        onlyLoadAppFromAsar: true,
    });
});

test('updates come from our own server over https', () => {
    assert.deepStrictEqual(build.publish.map((p) => [p.provider, p.url]),
        [['generic', 'https://hrm.omegatrack.ai/downloads/desktop/']]);
});

test('the shipped env.json points at the https API', () => {
    const env = JSON.parse(fs.readFileSync(path.join(ROOT, 'env.json'), 'utf8'));
    assert.match(env.API_BASE, /^https:\/\//);
});

test('CI runs the tests on Node 22 and builds signed, never publishing by itself', () => {
    const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build.yml'), 'utf8');
    assert.match(ci, /run: npm test/);
    assert.doesNotMatch(ci, /node-version: 20/);
    assert.match(ci, /needs: test/);
    assert.match(ci, /window-tracker\.sha256/, 'the helper checksum is taken in CI, after signing');
    assert.ok(ci.indexOf('Sign the window helper') < ci.indexOf("Record the helper's checksum"));
    assert.doesNotMatch(ci, /--publish always/);
});
