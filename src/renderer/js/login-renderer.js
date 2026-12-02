let API_BASE = 'https://hrm.omegatrack.ai/api';

async function initConfig() {
    try {
        const config = await window.electronAPI.getConfig();
        if (config && config.API_BASE) {
            API_BASE = config.API_BASE.startsWith('http')
                ? config.API_BASE.replace(/\/$/, '')
                : 'https://' + config.API_BASE.replace(/\/$/, '');
            console.log('✅ API_BASE loaded:', API_BASE);
        }
    } catch (e) {
        console.error('❌ Failed to load config:', e);
    }
}

/**
 * What a sign-in answer means. The server wraps its payload in `data`; an
 * account with two-factor authentication gets a challenge instead of a token
 * (revision DT-13: such accounts could not use the desktop app at all).
 */
function loginOutcome(ok, data) {
    const payload = (data && data.data) || data || {};
    const token = (data && data.token) || payload.token;
    if (ok && token) {
        const user = (data && data.user) || payload.user;
        return { kind: 'token', token, name: user ? user.full_name : null };
    }
    if (ok && payload.requires_2fa && payload.challenge) {
        return { kind: 'two_factor', challenge: payload.challenge, expiresIn: Number(payload.expires_in) || 300 };
    }
    return { kind: 'error', message: (data && (data.message || data.error)) || null, errorCode: (data && data.error_code) || payload.error_code || null };
}

/**
 * Whether a failed verify means the challenge is gone (time is up, or the
 * server says so) rather than a wrong code. The message can be Arabic, so
 * it is never parsed.
 */
function challengeExpired(outcome, issuedAtMs, expiresInSeconds, nowMs) {
    if (outcome.errorCode === 'challenge_invalid') return true;
    return nowMs - issuedAtMs >= (expiresInSeconds - 5) * 1000;
}

/** The /auth/2fa/verify body: the challenge plus a code or a recovery code. */
function verifyBody(challenge, entry, useRecovery) {
    const value = String(entry || '').trim();
    return {
        challenge,
        ...(useRecovery ? { recovery_code: value } : { code: value.replace(/\s+/g, '') }),
        device_type: 'desktop',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
}

async function postJson(path, body) {
    const response = await fetch(`${API_BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    // Never log `data`: on success it holds the token (revision DT-12).
    console.log(`📥 ${path}: HTTP ${response.status}`);
    return { response, data };
}

document.addEventListener('DOMContentLoaded', async () => {
    await initConfig();

    const loginBtn = document.getElementById('loginBtn');
    const errorMsg = document.getElementById('errorMsg');
    const twoFactorStep = document.getElementById('twoFactorStep');
    const codeInput = document.getElementById('twoFactorCode');
    const codeLabel = document.getElementById('twoFactorLabel');
    const verifyBtn = document.getElementById('verifyBtn');
    const useRecoveryBtn = document.getElementById('useRecoveryBtn');
    let challenge = null;
    let challengeIssuedAt = 0;
    let challengeTtl = 300;
    let useRecovery = false;

    // Auto-login if secure token exists in the OS Keychain/userData file
    const storedToken = await window.electronAPI.getToken();
    if (storedToken) {
        console.log('Found secure stored token, auto-logging in...');
        window.electronAPI.navigateTo('tracker');
        return;
    }

    function showError(message) {
        errorMsg.innerText = message;
        errorMsg.style.display = 'block';
    }

    function finishLogin(outcome) {
        window.electronAPI.setToken(outcome.token);
        if (outcome.name) {
            localStorage.setItem('user_name', outcome.name);
        }
        window.electronAPI.navigateTo('tracker');
    }

    function showStep(twoFactor) {
        twoFactorStep.hidden = !twoFactor;
        loginBtn.hidden = twoFactor;
        document.getElementById('email').disabled = twoFactor;
        document.getElementById('password').disabled = twoFactor;
        if (twoFactor) {
            codeInput.value = '';
            codeInput.focus();
        }
    }

    function setRecoveryMode(on) {
        useRecovery = on;
        codeLabel.innerText = __(on ? 'recovery_prompt' : 'two_factor_prompt');
        useRecoveryBtn.innerText = __(on ? 'use_authenticator_code' : 'use_recovery_code');
        codeInput.value = '';
        codeInput.setAttribute('inputmode', on ? 'text' : 'numeric');
    }

    loginBtn.addEventListener('click', async () => {
        const email = document.getElementById('email').value.trim();
        // Do NOT trim the password. The server (and the web login form) compares the
        // password exactly as stored, so trimming here made a credential with leading
        // or trailing whitespace succeed on the web portal but fail on the desktop
        // with "Invalid credentials" for the *same* password the admin set.
        const password = document.getElementById('password').value;

        if (!email || !password) {
            showError(__('email_password_required'));
            return;
        }

        loginBtn.innerText = __('connecting');
        loginBtn.disabled = true;
        errorMsg.style.display = 'none';

        try {
            const { response, data } = await postJson('/auth/login', {
                email,
                password,
                // Tag this as a desktop login so the backend issues a
                // 'desktop-auth-token' (its own device bucket). Without it the
                // desktop shared the generic 'auth-token' bucket, so any other
                // generic login for the same user silently revoked the desktop
                // session — surfacing later as an unexpected auth failure.
                device_type: 'desktop',
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
            });

            const outcome = loginOutcome(response.ok, data);
            if (outcome.kind === 'token') {
                finishLogin(outcome);
            } else if (outcome.kind === 'two_factor') {
                challenge = outcome.challenge;
                challengeIssuedAt = Date.now();
                challengeTtl = outcome.expiresIn;
                setRecoveryMode(false);
                showStep(true);
            } else {
                throw new Error(outcome.message || __('invalid_credentials'));
            }
        } catch (error) {
            console.error('❌ Login error:', error.message);
            showError(error.message || __('connection_error'));
        } finally {
            loginBtn.innerText = __('login_title');
            loginBtn.disabled = false;
        }
    });

    useRecoveryBtn.addEventListener('click', () => setRecoveryMode(!useRecovery));

    verifyBtn.addEventListener('click', async () => {
        if (!codeInput.value.trim()) return;
        verifyBtn.disabled = true;
        errorMsg.style.display = 'none';
        try {
            const { response, data } = await postJson('/auth/2fa/verify', verifyBody(challenge, codeInput.value, useRecovery));
            const outcome = loginOutcome(response.ok, data);
            if (outcome.kind === 'token') {
                finishLogin(outcome);
                return;
            }
            // The challenge is gone (its 5 minutes passed): back to the password.
            if (challengeExpired(outcome, challengeIssuedAt, challengeTtl, Date.now())) {
                challenge = null;
                showStep(false);
                showError(__('two_factor_expired'));
                return;
            }
            showError(outcome.message || __('invalid_credentials'));
        } catch (error) {
            console.error('❌ 2FA error:', error.message);
            showError(__('connection_error'));
        } finally {
            verifyBtn.disabled = false;
        }
    });

    codeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') verifyBtn.click();
    });
});
