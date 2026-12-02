const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    // Get configuration from main process (more secure)
    getConfig: () => ipcRenderer.invoke('get-config'),

    // Get only API_BASE
    getApiBase: () => ipcRenderer.invoke('get-api-base'),

    // App version and OS, for the X-Client-* headers
    getClientInfo: () => ipcRenderer.invoke('get-client-info'),

    // Secure Token Storage
    getToken: () => ipcRenderer.invoke('get-token'),
    setToken: (token) => ipcRenderer.send('set-token', token),
    clearToken: () => ipcRenderer.send('clear-token'),

    // Navigation
    navigateTo: (page) => ipcRenderer.send('navigate-to', page),

    // Screenshot Capture
    captureScreen: () => ipcRenderer.invoke('capture-screen'),

    // System & Anti-Cheat
    getIdleTime: () => ipcRenderer.invoke('get-idle-time'),
    requestAttention: () => ipcRenderer.invoke('request-attention'),
    getActiveWindow: () => ipcRenderer.invoke('get-active-window'),
    getNativeLocation: () => ipcRenderer.invoke('get-native-location'),
    minimizeActiveWindow: () => ipcRenderer.invoke('minimize-active-window'),
    closeActiveWindow: () => ipcRenderer.invoke('close-active-window'),
    // { screen, xPercent, yPercent }: a share of the watched screen (revision DT2-8)
    simulateMouseClick: (target) => ipcRenderer.invoke('simulate-mouse-click', target),

    // macOS permission pre-flight (no-ops on Windows/Linux)
    checkMacPermissions: () => ipcRenderer.invoke('check-mac-permissions'),
    guideMacPermissions: () => ipcRenderer.invoke('guide-mac-permissions'),
    openPrivacyPane: (pane) => ipcRenderer.invoke('open-privacy-pane', pane),

    // Optional: Listen for events from main if needed in future
    onUpdateAvailable: (callback) => {
        ipcRenderer.on('update-available', callback);
    },
    onUpdateDownloaded: (callback) => {
        ipcRenderer.on('update-downloaded', callback);
    },
    confirmClose: () => {
        ipcRenderer.send('confirm-close');
    },

    // Mirror the counter (running/stopped) state to the main process so it can
    // decide the close behaviour (hide-and-keep-tracking vs. ask-to-exit).
    setTrackingActive: (active) => ipcRenderer.send('set-tracking-active', active),
    // Live view running or not: drives the on-screen indicator (revision DT-8)
    setScreenViewed: (viewed) => ipcRenderer.send('set-screen-viewed', viewed),

    // Main asks the renderer to flush its offline queue before a full exit.
    onFlushAndQuit: (callback) => ipcRenderer.on('flush-and-quit', callback),

    // Mirror the UI language to the main process so native dialogs are localized.
    setLocale: (locale) => ipcRenderer.send('set-locale', locale),

    getScreenSources: () => ipcRenderer.invoke('get-screen-sources'),
    
    // Reminder Popup Channels
    showReminderPopup: () => ipcRenderer.send('show-reminder-popup'),
    onStopReminding: (callback) => ipcRenderer.on('stop-reminding-event', (_, ...args) => callback(...args)),
    stopRemindingClicked: () => ipcRenderer.send('stop-reminding-clicked'),
    closeReminderWindow: () => ipcRenderer.send('close-reminder-window'),
    setAntiCheatActive: (active) => ipcRenderer.send('set-anti-cheat-active', active),

    // Persistent distraction warning lock (always-on-top focus trap).
    setDistractionLock: (active) => ipcRenderer.send('set-distraction-lock', active),

    setAlwaysOnTop: (active) => ipcRenderer.send('set-always-on-top', active),

    logError: (msg) => ipcRenderer.send('log-error', msg),

    // OS power lifecycle. The renderer re-anchors its clock and reconciles with
    // the server on resume rather than inferring a suspension from a large
    // timer delta.
    onPowerSuspend: (callback) => ipcRenderer.on('power-suspend', (_e, payload) => callback(payload)),
    onPowerResume: (callback) => ipcRenderer.on('power-resume', (_e, payload) => callback(payload)),
    onScreenLock: (callback) => ipcRenderer.on('power-lock', (_e, payload) => callback(payload)),
    onScreenUnlock: (callback) => ipcRenderer.on('power-unlock', (_e, payload) => callback(payload))
});

console.log('✅ Preload script loaded successfully - ElectronAPI exposed');