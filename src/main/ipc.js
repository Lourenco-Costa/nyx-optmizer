'use strict';

/**
 * Registo de todos os canais IPC. Um unico ponto onde se decide
 * o que a interface pode pedir e o que exige licenca ou administrador.
 */

const { app, ipcMain, shell, BrowserWindow } = require('electron');

const stats = require('./services/stats');
const cleaner = require('./services/cleaner');
const tweaks = require('./services/tweaks');
const license = require('./services/license');
const auth = require('./services/auth');
const system = require('./services/system');
const network = require('./services/network');
const links = require('./services/links');
const updater = require('./services/updater');

/**
 * Licenca + acesso beta por cargo no Discord.
 * A interface e os guards usam sempre este estado combinado.
 */
function currentStatus() {
  const base = license.status();
  const account = auth.status();
  const grant = links.betaGrant();

  if (!account) {
    return {
      ...base,
      authenticated: false,
      account: null,
      licensed: false,
      plan: null,
      planLabel: null,
      beta: false,
      owner: false,
      canUseBeta: false,
      key: null,
      expiresAt: null,
      perpetual: false,
      singleUse: false,
      daysLeft: null,
      durationDays: null,
      expired: null,
      betaAccess: false,
      betaSource: null,
      discordBeta: grant,
      canUsePremium: false,
      trial: { ...base.trial, active: false },
    };
  }

  if (account.tier === 'owner' || account.tier === 'staff' || account.tier === 'pro') {
    const owner = account.tier === 'owner';
    const staff = account.tier === 'staff';
    return {
      ...base,
      authenticated: true,
      account,
      licensed: true,
      plan: owner ? 'OWNER' : staff ? 'STAFF' : 'PRO',
      planLabel: owner ? 'Owner' : staff ? 'Staff' : 'Pro',
      beta: owner || staff,
      owner,
      canUseBeta: owner || staff,
      key: null,
      expiresAt: null,
      perpetual: true,
      singleUse: false,
      daysLeft: null,
      durationDays: null,
      expired: null,
      betaAccess: owner || staff || grant.active,
      betaSource: owner || staff ? 'account' : grant.active ? 'discord' : null,
      discordBeta: grant,
      canUsePremium: true,
      trial: { ...base.trial, active: false },
    };
  }

  return {
    ...base,
    authenticated: true,
    account,
    licensed: false,
    plan: null,
    planLabel: null,
    beta: false,
    owner: false,
    canUseBeta: false,
    key: null,
    expiresAt: null,
    perpetual: false,
    singleUse: false,
    daysLeft: null,
    durationDays: null,
    expired: null,
    betaAccess: false,
    betaSource: null,
    discordBeta: grant,
    canUsePremium: false,
    trial: { ...base.trial, active: false },
  };
}

let premiumEnforcement = null;
let premiumEnforcementDone = false;

/**
 * Quando o trial termina, os tweaks premium aplicados deixam de ser validos.
 * Os gratuitos ficam intactos. Corre em segundo plano para nao atrasar a UI.
 */
async function enforcePremiumTweaks() {
  const status = currentStatus();
  if (status.canUsePremium) return { reverted: 0, failed: 0 };

  const state = await tweaks.getState();
  const applied = tweaks.list().filter((tweak) => tweak.premium && state[tweak.id]?.applied);
  let reverted = 0;
  let failed = 0;

  for (const tweak of applied) {
    const result = await tweaks.setTweak(tweak.id, 'off');
    if (result.ok) reverted += 1;
    else failed += 1;
  }
  return { reverted, failed };
}

function schedulePremiumEnforcement() {
  if (premiumEnforcement) return premiumEnforcement;
  if (premiumEnforcementDone) return null;
  premiumEnforcementDone = true;
  premiumEnforcement = enforcePremiumTweaks()
    .catch((error) => {
      console.error('[nyx] falha ao desativar tweaks premium:', error.message);
      return { reverted: 0, failed: 0 };
    })
    .finally(() => {
      premiumEnforcement = null;
    });
  return premiumEnforcement;
}

function registerIpc(getWindow) {
  /* ---------------- app ---------------- */
  ipcMain.handle('app:info', async () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    isAdmin: await system.isAdmin(),
    dev: !app.isPackaged,
  }));

  /* ---------------- janela ---------------- */
  ipcMain.handle('window:minimize', () => getWindow()?.minimize());
  ipcMain.handle('window:toggle-maximize', () => {
    const win = getWindow();
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:close', () => getWindow()?.close());

  /* ---------------- estatisticas ---------------- */
  ipcMain.handle('stats:get', async () => {
    const data = await stats.getStats();
    return { ...data, isAdmin: await system.isAdmin() };
  });

  /* ---------------- tweaks ---------------- */
  ipcMain.handle('tweaks:list', async () => {
    const [state, status] = await Promise.all([tweaks.getState(), Promise.resolve(currentStatus())]);
    if (status.canUsePremium) premiumEnforcementDone = false;
    else schedulePremiumEnforcement();
    const list = tweaks.list().map((item) => {
      const premiumLocked = item.premium && !status.canUsePremium;
      return {
        ...item,
        ...(state[item.id] || { applied: false, supported: true }),
        applied: premiumLocked ? false : Boolean(state[item.id]?.applied),
        locked: premiumLocked || (Boolean(item.beta) && !status.betaAccess),
      };
    });
    return {
      categories: tweaks.CATEGORIES,
      tweaks: list,
      premium: status.canUsePremium,
      beta: Boolean(status.betaAccess),
      isAdmin: await system.isAdmin(),
    };
  });

  ipcMain.handle('tweaks:apply', async (_event, id) => {
    const status = currentStatus();
    const tweak = tweaks.list().find((t) => t.id === id);
    if (!tweak) return { ok: false, message: 'Tweak desconhecido.' };
    if (tweak.premium && !status.canUsePremium) {
      return {
        ok: false,
        code: 'LICENSE',
        message: 'Este tweak faz parte do Nyx Pro. Ativa uma licenca para o desbloquear.',
      };
    }
    if (tweak.beta && !status.betaAccess) {
      return {
        ok: false,
        code: 'BETA',
        message: 'Funcao beta. Ativa uma chave STAFF, Owner ou Beta Tester para usar este tweak.',
      };
    }
    if (tweak.admin && !(await system.isAdmin())) {
      return {
        ok: false,
        code: 'ADMIN',
        message: 'Este tweak escreve no sistema. Reinicia a app como administrador.',
      };
    }
    return tweaks.setTweak(id, 'on');
  });

  ipcMain.handle('tweaks:revert', async (_event, id) => {
    const tweak = tweaks.list().find((t) => t.id === id);
    if (!tweak) return { ok: false, message: 'Tweak desconhecido.' };
    if (tweak.admin && !(await system.isAdmin())) {
      return { ok: false, code: 'ADMIN', message: 'Precisas de administrador para reverter este tweak.' };
    }
    return tweaks.setTweak(id, 'off');
  });

  ipcMain.handle('tweaks:restore-defaults', async () => {
    if (!(await system.isAdmin())) {
      return { ok: false, code: 'ADMIN', message: 'A reposicao total precisa de administrador.' };
    }
    const state = await tweaks.getState();
    const applied = Object.entries(state)
      .filter(([, value]) => value.applied)
      .map(([id]) => id);

    const results = [];
    for (const id of applied) {
      results.push(await tweaks.setTweak(id, 'off'));
    }
    return {
      ok: true,
      reverted: applied.length,
      failed: results.filter((r) => !r.ok).length,
      message: `${applied.length} tweaks revertidos para o estado original.`,
    };
  });

  /* ---------------- limpeza ---------------- */
  ipcMain.handle('cleaner:targets', () => cleaner.listTargets());

  ipcMain.handle('cleaner:scan', async (_event, ids) => {
    const status = currentStatus();
    const result = await cleaner.scan(ids);
    return {
      ...result,
      targets: result.targets.map((t) => ({ ...t, locked: t.premium && !status.canUsePremium })),
      canUsePremium: status.canUsePremium,
    };
  });

  ipcMain.handle('cleaner:clean', async (_event, ids) => {
    const status = currentStatus();
    const selected = cleaner.listTargets().filter((t) => !ids || ids.includes(t.id));
    const blocked = selected.filter((t) => t.premium && !status.canUsePremium);
    const allowed = selected.filter((t) => status.canUsePremium || !t.premium).map((t) => t.id);

    if (!allowed.length) {
      return { ok: false, code: 'LICENSE', message: 'Ativa uma licenca para limpar caches avancadas.' };
    }

    const result = await cleaner.clean(allowed);
    return {
      ok: true,
      ...result,
      skipped: blocked.length,
      message:
        blocked.length > 0
          ? 'Limpeza concluida nos itens disponiveis. As caches avancadas precisam de licenca.'
          : 'Limpeza concluida.',
    };
  });

  /* ---------------- conta ---------------- */
  ipcMain.handle('auth:status', () => ({ ok: true, user: auth.status() }));
  ipcMain.handle('auth:login', (_event, identifier, password, remember) => {
    const result = auth.login(identifier, password, remember);
    if (result.ok && result.user.tier !== 'free') premiumEnforcementDone = false;
    return result;
  });
  ipcMain.handle('auth:guest', () => {
    const result = auth.enterFree();
    schedulePremiumEnforcement();
    return result;
  });
  ipcMain.handle('auth:logout', () => {
    auth.logout();
    schedulePremiumEnforcement();
    return { ok: true };
  });

  /* ---------------- licenca ---------------- */
  ipcMain.handle('license:status', () => {
    const status = currentStatus();
    if (status.canUsePremium) premiumEnforcementDone = false;
    else schedulePremiumEnforcement();
    return status;
  });
  ipcMain.handle('license:activate', (_event, key) => {
    const account = auth.status();
    if (!account || account.tier === 'free') {
      return {
        ok: false,
        message: 'O modo Free inclui apenas os recursos gratuitos. Entra com uma conta Pro para usar uma licenca.',
      };
    }
    const result = license.activate(key);
    if (result.ok) result.status = currentStatus();
    return result;
  });
  ipcMain.handle('license:deactivate', () => {
    license.deactivate();
    return currentStatus();
  });

  /* ---------------- ligacoes beta (Google / Discord) ---------------- */
  ipcMain.handle('links:status', () => ({ ok: true, providers: links.status() }));

  ipcMain.handle('links:configure', (_event, provider, payload) => {
    const status = currentStatus();
    if (!status.owner) {
      return { ok: false, code: 'OWNER', message: 'So a chave Owner pode configurar as apps OAuth.' };
    }
    return links.configure(provider, payload);
  });

  ipcMain.handle('links:configure-access', (_event, payload) => {
    if (!currentStatus().owner) {
      return { ok: false, code: 'OWNER', message: 'So a chave Owner pode definir o servidor e o cargo de acesso beta.' };
    }
    return links.configureAccess(payload);
  });

  ipcMain.handle('links:refresh-access', () => links.refreshAccess('discord'));

  ipcMain.handle('links:connect', (_event, provider) => links.connect(provider));

  ipcMain.handle('links:disconnect', (_event, provider) => links.disconnect(provider));

  /* ---------------- atualizacoes ---------------- */
  ipcMain.handle('updater:status', () => updater.status());
  ipcMain.handle('updater:check', () => updater.check());
  ipcMain.handle('updater:install', () => updater.install());

  /* ---------------- sistema ---------------- */
  ipcMain.handle('system:is-admin', () => system.isAdmin());
  ipcMain.handle('system:relaunch-elevated', () => system.relaunchElevated());
  ipcMain.handle('system:restore-point', () => system.createRestorePoint());
  ipcMain.handle('system:flush-dns', () => system.flushDns());
  ipcMain.handle('network:ping', () => network.ping());

  ipcMain.handle('system:open-path', async (_event, target) => {
    const allowed = [app.getPath('userData'), app.getPath('temp')];
    if (typeof target !== 'string') return false;
    if (target === 'logs' || target === 'data') {
      return shell.openPath(app.getPath('userData'));
    }
    if (!allowed.includes(target)) return false;
    return shell.openPath(target);
  });

  ipcMain.handle('system:open-external', async (_event, url) => {
    const allowed = ['https://discord.com/developers/applications', 'https://console.cloud.google.com/apis/credentials', 'https://discord.gg/'];
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
    if (!allowed.some((prefix) => url.startsWith(prefix))) return false;
    await shell.openExternal(url);
    return true;
  });

  /* ---------------- otimizacao em um clique ---------------- */
  ipcMain.handle('system:boost', async (_event, options = {}) => {
    const status = currentStatus();
    if (status.canUsePremium) premiumEnforcementDone = false;
    else schedulePremiumEnforcement();

    const steps = [];
    const cleanIds = ['temp-user', 'thumbnails', 'inetcache', 'd3d', 'crash', 'recycle', 'windows-logs'];
    if (status.canUsePremium) cleanIds.push('browsers', 'gpu-cache', 'chat-cache');

    const cleaned = await cleaner.clean(cleanIds);
    steps.push({ label: 'Limpeza de ficheiros', detail: `${cleaned.removedFiles} ficheiros removidos`, ok: true });

    const state = await tweaks.getState();
    const isAdmin = await system.isAdmin();
    const targets = tweaks
      .list()
      .filter((t) => t.recommended && (!t.premium || status.canUsePremium) && !state[t.id]?.applied)
      .filter((t) => !t.admin || isAdmin);

    let applied = 0;
    for (const tweak of targets) {
      const result = await tweaks.setTweak(tweak.id, 'on');
      if (result.ok) applied += 1;
    }
    steps.push({ label: 'Tweaks recomendados', detail: `${applied} aplicados`, ok: true });

    const dns = await system.flushDns();
    steps.push({ label: 'Cache DNS', detail: dns.ok ? 'limpa' : 'ignorada', ok: dns.ok });

    if (options.recycle !== false) {
      // O caixote ja foi tratado dentro da limpeza.
    }

    return {
      ok: true,
      steps,
      freed: cleaned.freed,
      tweaksApplied: applied,
      message: 'Otimizacao concluida.',
    };
  });

  /* Limpeza ao fechar pedidos pendentes. */
  ipcMain.handle('window:is-maximized', () => Boolean(getWindow()?.isMaximized()));
}

module.exports = { registerIpc };
