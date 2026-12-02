/* Revision DT-13: accounts with two-factor authentication can sign in to the
   desktop app; DT-12: the token is never logged. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'js', 'login-renderer.js'), 'utf8');

function load() {
    const start = SRC.indexOf('function loginOutcome');
    const end = SRC.indexOf('async function postJson');
    return new Function('Intl', `${SRC.slice(start, end)}; return { loginOutcome, verifyBody, challengeExpired };`)(
        { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'Africa/Cairo' }) }) });
}

test('a password-only account gets its token', () => {
    const { loginOutcome } = load();
    assert.deepStrictEqual(loginOutcome(true, { data: { token: 't1', user: { full_name: 'Sara' } } }), { kind: 'token', token: 't1', name: 'Sara' });
});

test('a 2FA account gets the code step, not an error', () => {
    const { loginOutcome } = load();
    const out = loginOutcome(true, { success: true, data: { requires_2fa: true, challenge: 'ch-1', expires_in: 300 } });
    assert.deepStrictEqual(out, { kind: 'two_factor', challenge: 'ch-1', expiresIn: 300 });
});

test('the verify body carries the challenge and a code or a recovery code, as a desktop login', () => {
    const { verifyBody } = load();
    assert.deepStrictEqual(verifyBody('ch-1', ' 123 456 ', false), { challenge: 'ch-1', code: '123456', device_type: 'desktop', timezone: 'Africa/Cairo' });
    assert.deepStrictEqual(verifyBody('ch-1', ' abcd-efgh ', true), { challenge: 'ch-1', recovery_code: 'abcd-efgh', device_type: 'desktop', timezone: 'Africa/Cairo' });
});

test('an expired challenge sends the user back to the password, a wrong code does not', () => {
    const { challengeExpired } = load();
    assert.strictEqual(challengeExpired({ errorCode: null }, 0, 300, 60000), false, 'a wrong code inside the window');
    assert.strictEqual(challengeExpired({ errorCode: null }, 0, 300, 299000), true, 'time is up');
    assert.strictEqual(challengeExpired({ errorCode: 'challenge_invalid' }, 0, 300, 1000), true, 'the server says so');
});

test('the sign-in answer, which holds the token, is never logged', () => {
    assert.doesNotMatch(SRC, /console\.log\([^)]*\bdata\b/);
    assert.doesNotMatch(SRC, /Response data/);
});

test('the login page has the second step', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'views', 'login.html'), 'utf8');
    assert.match(html, /id="twoFactorStep" hidden/);
    assert.match(html, /id="twoFactorCode"[^>]*autocomplete="one-time-code"/);
    assert.match(html, /id="useRecoveryBtn"/);
});
