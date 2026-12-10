import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.join(__dirname, '../data');

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'inspector.db');

let db = null;
let useSqlite = false;

try {
  const { DatabaseSync } = await import('node:sqlite');
  db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      dob TEXT,
      auth_provider TEXT DEFAULT 'local',
      google_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS github_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_key TEXT UNIQUE NOT NULL,
      installation_id TEXT NOT NULL,
      account_login TEXT,
      account_type TEXT,
      account_avatar_url TEXT,
      html_url TEXT,
      repository_selection TEXT DEFAULT 'all',
      repos_json TEXT DEFAULT '[]',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS provider_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_key TEXT NOT NULL,
      provider TEXT NOT NULL,
      installation_id TEXT DEFAULT '',
      account_login TEXT DEFAULT '',
      account_type TEXT DEFAULT 'User',
      account_avatar_url TEXT DEFAULT '',
      html_url TEXT DEFAULT '',
      repository_selection TEXT DEFAULT 'all',
      access_token TEXT DEFAULT '',
      refresh_token TEXT DEFAULT '',
      token_expires_at TEXT DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_key, provider)
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS connected_repositories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_key TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_repo_id TEXT NOT NULL,
      name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      owner TEXT DEFAULT '',
      url TEXT NOT NULL,
      clone_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      is_private INTEGER DEFAULT 0,
      language TEXT DEFAULT 'Unknown',
      default_branch TEXT DEFAULT 'main',
      branches_json TEXT DEFAULT '["main"]',
      selected_branch TEXT DEFAULT 'main',
      root_dir TEXT DEFAULT '/',
      build_command TEXT DEFAULT 'npm install',
      start_command TEXT DEFAULT 'npm start',
      auto_pr_enabled INTEGER DEFAULT 1,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_key, provider, provider_repo_id)
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS repository_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_key TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_repo_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      branch TEXT NOT NULL,
      status TEXT DEFAULT 'completed',
      report_json TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_key, provider, provider_repo_id, branch)
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS pull_request_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_key TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_repo_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      branch TEXT NOT NULL,
      pr_number TEXT NOT NULL,
      pr_title TEXT DEFAULT '',
      status TEXT DEFAULT 'completed',
      report_json TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_key, provider, provider_repo_id, branch, pr_number)
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS review_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_type TEXT NOT NULL,
      user_key TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_repo_id TEXT NOT NULL,
      repo_full_name TEXT NOT NULL,
      branch TEXT NOT NULL,
      pr_number TEXT DEFAULT '',
      summary_metrics_json TEXT NOT NULL,
      effort_json TEXT DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS public_repositories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_key TEXT NOT NULL,
      provider TEXT NOT NULL,
      repo_key TEXT NOT NULL,
      name TEXT NOT NULL,
      full_name TEXT NOT NULL,
      owner TEXT DEFAULT '',
      url TEXT NOT NULL,
      clone_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      language TEXT DEFAULT 'Unknown',
      default_branch TEXT DEFAULT 'main',
      branches_json TEXT DEFAULT '["main"]',
      has_review INTEGER DEFAULT 0,
      last_reviewed_at TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_key, provider, repo_key)
    );
  `);

  // One-time safe migration from legacy github_connections into provider_connections + connected_repositories
  try {
    const legacyRows = db.prepare('SELECT * FROM github_connections').all();
    for (const row of legacyRows) {
      const existingProvider = db
        .prepare('SELECT id FROM provider_connections WHERE user_key = ? AND provider = ?')
        .get(row.user_key, 'github');
      if (!existingProvider) {
        db.prepare(`
          INSERT INTO provider_connections (
            user_key, provider, installation_id, account_login, account_type, account_avatar_url, html_url, repository_selection, updated_at
          ) VALUES (?, 'github', ?, ?, ?, ?, ?, ?, ?)
        `).run(
          row.user_key,
          row.installation_id || '',
          row.account_login || '',
          row.account_type || 'User',
          row.account_avatar_url || '',
          row.html_url || '',
          row.repository_selection || 'all',
          row.updated_at || new Date().toISOString()
        );
        let parsedRepos = [];
        try {
          parsedRepos = JSON.parse(row.repos_json || '[]');
        } catch {
          parsedRepos = [];
        }
        for (const repo of parsedRepos) {
          const defBranch = repo.defaultBranch || 'main';
          db.prepare(`
            INSERT OR IGNORE INTO connected_repositories (
              user_key, provider, provider_repo_id, name, full_name, owner, url, clone_url, description,
              is_private, language, default_branch, branches_json, selected_branch, root_dir, build_command, start_command, auto_pr_enabled, updated_at
            ) VALUES (?, 'github', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            row.user_key,
            String(repo.id || repo.fullName),
            repo.name || '',
            repo.fullName || '',
            repo.owner || '',
            repo.url || '',
            repo.cloneUrl || '',
            repo.description || '',
            repo.isPrivate ? 1 : 0,
            repo.language || 'Unknown',
            defBranch,
            JSON.stringify(repo.branches || [defBranch]),
            repo.selectedBranch || defBranch,
            repo.rootDir || '/',
            repo.buildCommand || 'npm install',
            repo.startCommand || 'npm start',
            repo.autoPrEnabled === false ? 0 : 1,
            new Date().toISOString()
          );
        }
      }
    }
  } catch (migErr) {
    console.warn('[Database] Legacy GitHub migration skipped:', migErr.message);
  }

  // Safe non-destructive column migrations
  try {
    db.exec(`ALTER TABLE users ADD COLUMN auth_provider TEXT DEFAULT 'local'`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE users ADD COLUMN google_id TEXT`);
  } catch {
    // Column already exists
  }

  useSqlite = true;
  console.log('[Database] SQLite database initialized at', dbPath);
} catch (err) {
  console.warn('[Database] node:sqlite unavailable, using persistent JSON storage fallback:', err.message);
  useSqlite = false;
}

// Fallback JSON store file path
const jsonPath = path.join(dataDir, 'users.json');
function loadJsonUsers() {
  if (!fs.existsSync(jsonPath)) return [];
  try {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  } catch {
    return [];
  }
}

function saveJsonUsers(users) {
  fs.writeFileSync(jsonPath, JSON.stringify(users, null, 2), 'utf8');
}

export function findUserByEmail(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (useSqlite && db) {
    const stmt = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?');
    return stmt.get(cleanEmail) || null;
  } else {
    const users = loadJsonUsers();
    return users.find((u) => u.email.toLowerCase() === cleanEmail) || null;
  }
}

export function createUser({ firstName, lastName, email, passwordHash, dob, authProvider = 'local', googleId = null }) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanFirst = (firstName || '').trim();
  const cleanLast = (lastName || '').trim();
  const cleanDob = (dob || '').trim();

  if (useSqlite && db) {
    const insert = db.prepare(`
      INSERT INTO users (first_name, last_name, email, password_hash, dob, auth_provider, google_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const result = insert.run(cleanFirst, cleanLast, cleanEmail, passwordHash, cleanDob, authProvider, googleId);
    return {
      id: Number(result.lastInsertRowid),
      first_name: cleanFirst,
      last_name: cleanLast,
      email: cleanEmail,
      dob: cleanDob,
      auth_provider: authProvider
    };
  } else {
    const users = loadJsonUsers();
    const newUser = {
      id: Date.now(),
      first_name: cleanFirst,
      last_name: cleanLast,
      email: cleanEmail,
      password_hash: passwordHash,
      dob: cleanDob,
      auth_provider: authProvider,
      google_id: googleId,
      created_at: new Date().toISOString()
    };
    users.push(newUser);
    saveJsonUsers(users);
    return {
      id: newUser.id,
      first_name: cleanFirst,
      last_name: cleanLast,
      email: cleanEmail,
      dob: cleanDob,
      auth_provider: authProvider
    };
  }
}

export function findOrCreateGoogleUser({ firstName, lastName, email, googleId }) {
  const existingUser = findUserByEmail(email);

  if (existingUser) {
    // If user already registered with this email, link google_id if not linked
    const isHybrid = existingUser.password_hash && existingUser.password_hash !== 'GOOGLE_OAUTH';
    const resolvedProvider = isHybrid ? 'hybrid' : (existingUser.auth_provider || 'google');

    if (!existingUser.google_id && useSqlite && db) {
      try {
        const update = db.prepare('UPDATE users SET google_id = ?, auth_provider = ? WHERE id = ?');
        update.run(googleId, resolvedProvider, existingUser.id);
      } catch (err) {
        console.error('[DB update error]', err);
      }
    } else if (!existingUser.google_id) {
      const users = loadJsonUsers();
      const idx = users.findIndex((u) => u.email.toLowerCase() === email.toLowerCase());
      if (idx !== -1) {
        users[idx].google_id = googleId;
        users[idx].auth_provider = resolvedProvider;
        saveJsonUsers(users);
      }
    }
    return {
      id: existingUser.id,
      first_name: existingUser.first_name,
      last_name: existingUser.last_name,
      email: existingUser.email,
      dob: existingUser.dob || '',
      auth_provider: resolvedProvider
    };
  }

  // If new user, create their record
  return createUser({
    firstName: firstName || 'Google',
    lastName: lastName || 'User',
    email,
    passwordHash: 'GOOGLE_OAUTH',
    dob: '',
    authProvider: 'google',
    googleId
  });
}

export function updateUserPasswordAndProfile({ id, passwordHash, dob, firstName, lastName, authProvider = 'hybrid' }) {
  const cleanFirst = (firstName || '').trim();
  const cleanLast = (lastName || '').trim();
  const cleanDob = (dob || '').trim();

  if (useSqlite && db) {
    const update = db.prepare(`
      UPDATE users 
      SET password_hash = ?, dob = ?, first_name = ?, last_name = ?, auth_provider = ?
      WHERE id = ?
    `);
    update.run(passwordHash, cleanDob, cleanFirst, cleanLast, authProvider, id);
    const stmt = db.prepare('SELECT id, first_name, last_name, email, dob, auth_provider, created_at FROM users WHERE id = ?');
    return stmt.get(id);
  } else {
    const users = loadJsonUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx !== -1) {
      users[idx].password_hash = passwordHash;
      users[idx].dob = cleanDob;
      users[idx].first_name = cleanFirst;
      users[idx].last_name = cleanLast;
      users[idx].auth_provider = authProvider;
      saveJsonUsers(users);
      return {
        id: users[idx].id,
        first_name: users[idx].first_name,
        last_name: users[idx].last_name,
        email: users[idx].email,
        dob: users[idx].dob,
        auth_provider: users[idx].auth_provider
      };
    }
    return null;
  }
}

export function getAllUsers() {
  if (useSqlite && db) {
    return db.prepare('SELECT id, first_name, last_name, email, dob, auth_provider, created_at FROM users').all();
  }
  return loadJsonUsers().map(({ password_hash, ...rest }) => rest);
}

// ==========================================
// Multi-Provider Connections & Persistent Repo Configs
// (GitHub, GitLab, Bitbucket)
// ==========================================

const providerJsonPath = path.join(dataDir, 'provider_connections.json');
const reposJsonPath = path.join(dataDir, 'connected_repositories.json');
const reviewsJsonPath = path.join(dataDir, 'repository_reviews.json');
const prReviewsJsonPath = path.join(dataDir, 'pull_request_reviews.json');
const reviewHistoryJsonPath = path.join(dataDir, 'review_history.json');
const publicReposJsonPath = path.join(dataDir, 'public_repositories.json');

function loadJsonFile(filePath) {
  if (!fs.existsSync(filePath)) return [];
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return [];
  }
}

function saveJsonFile(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function formatRepoRow(row) {
  if (!row) return null;
  let branches = ['main'];
  try {
    branches = JSON.parse(row.branches_json || '["main"]');
  } catch {
    branches = [row.default_branch || 'main'];
  }
  const defaultBranch = row.default_branch || 'main';
  return {
    id: String(row.provider_repo_id),
    dbId: row.id,
    provider: row.provider,
    name: row.name,
    fullName: row.full_name,
    owner: row.owner || '',
    url: row.url,
    cloneUrl: row.clone_url || '',
    description: row.description || 'No repository description provided.',
    isPrivate: Boolean(row.is_private),
    language: row.language || 'Unknown',
    defaultBranch,
    branches: branches.length ? branches : [defaultBranch],
    selectedBranch: row.selected_branch || defaultBranch,
    rootDir: row.root_dir || '/',
    buildCommand: row.build_command || 'npm install',
    startCommand: row.start_command || 'npm start',
    autoPrEnabled: row.auto_pr_enabled !== 0 && row.auto_pr_enabled !== false,
    isConnected: true,
    grantedInScope: true,
    updatedAt: row.updated_at
  };
}

function formatProviderRow(row, { includeSecrets = false, repos = [] } = {}) {
  if (!row) return null;
  const base = {
    userKey: row.user_key,
    provider: row.provider,
    installationId: row.installation_id || '',
    accountLogin: row.account_login || '',
    accountType: row.account_type || 'User',
    accountAvatarUrl: row.account_avatar_url || '',
    htmlUrl: row.html_url || '',
    repositorySelection: row.repository_selection || 'all',
    repos,
    updatedAt: row.updated_at
  };
  if (includeSecrets) {
    base.accessToken = row.access_token || '';
    base.refreshToken = row.refresh_token || '';
    base.tokenExpiresAt = row.token_expires_at || '';
  }
  return base;
}

export function getProviderRepositories(userKey = 'default', provider = null) {
  const cleanKey = (userKey || 'default').trim();
  if (useSqlite && db) {
    const rows = provider
      ? db
          .prepare('SELECT * FROM connected_repositories WHERE user_key = ? AND provider = ? ORDER BY full_name ASC')
          .all(cleanKey, provider)
      : db
          .prepare('SELECT * FROM connected_repositories WHERE user_key = ? ORDER BY provider ASC, full_name ASC')
          .all(cleanKey);
    return rows.map(formatRepoRow);
  }
  const rows = loadJsonFile(reposJsonPath).filter(
    (r) => r.user_key === cleanKey && (!provider || r.provider === provider)
  );
  return rows.map(formatRepoRow);
}

export function syncProviderRepositories(userKey = 'default', provider, liveRepos = []) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const now = new Date().toISOString();
  const liveIds = new Set(liveRepos.map((r) => String(r.id)));

  if (useSqlite && db) {
    // 1. Delete repositories whose access was revoked on the Git provider
    const existingRows = db
      .prepare('SELECT id, provider_repo_id, selected_branch, root_dir, build_command, start_command, auto_pr_enabled FROM connected_repositories WHERE user_key = ? AND provider = ?')
      .all(cleanKey, cleanProvider);

    const existingMap = new Map();
    for (const row of existingRows) {
      const repoIdStr = String(row.provider_repo_id);
      if (!liveIds.has(repoIdStr)) {
        db.prepare('DELETE FROM connected_repositories WHERE id = ?').run(row.id);
      } else {
        existingMap.set(repoIdStr, row);
      }
    }

    // 2. Upsert granted repositories while preserving saved configuration details
    const upsert = db.prepare(`
      INSERT INTO connected_repositories (
        user_key, provider, provider_repo_id, name, full_name, owner, url, clone_url, description,
        is_private, language, default_branch, branches_json, selected_branch, root_dir, build_command, start_command, auto_pr_enabled, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_key, provider, provider_repo_id) DO UPDATE SET
        name = excluded.name,
        full_name = excluded.full_name,
        owner = excluded.owner,
        url = excluded.url,
        clone_url = excluded.clone_url,
        description = excluded.description,
        is_private = excluded.is_private,
        language = excluded.language,
        default_branch = excluded.default_branch,
        branches_json = excluded.branches_json,
        updated_at = excluded.updated_at
    `);

    for (const repo of liveRepos) {
      const repoIdStr = String(repo.id);
      const prev = existingMap.get(repoIdStr);
      const defBranch = repo.defaultBranch || 'main';
      upsert.run(
        cleanKey,
        cleanProvider,
        repoIdStr,
        repo.name || '',
        repo.fullName || '',
        repo.owner || '',
        repo.url || '',
        repo.cloneUrl || '',
        repo.description || 'No repository description provided.',
        repo.isPrivate ? 1 : 0,
        repo.language || 'Unknown',
        defBranch,
        JSON.stringify(repo.branches && repo.branches.length ? repo.branches : [defBranch]),
        prev?.selected_branch || repo.selectedBranch || defBranch,
        prev?.root_dir || repo.rootDir || '/',
        prev?.build_command || repo.buildCommand || 'npm install',
        prev?.start_command || repo.startCommand || 'npm start',
        prev ? prev.auto_pr_enabled : repo.autoPrEnabled === false ? 0 : 1,
        now
      );
    }

    const synced = getProviderRepositories(cleanKey, cleanProvider);

    // Keep legacy github_connections mirror in sync so revoked repos never remain anywhere
    if (cleanProvider === 'github') {
      try {
        db.prepare('UPDATE github_connections SET repos_json = ?, updated_at = ? WHERE user_key = ?')
          .run(JSON.stringify(synced), now, cleanKey);
      } catch {
        // Ignore if legacy table absent
      }
    }

    return synced;
  }

  // JSON fallback
  const all = loadJsonFile(reposJsonPath);
  const existingMap = new Map(
    all
      .filter((r) => r.user_key === cleanKey && r.provider === cleanProvider)
      .map((r) => [String(r.provider_repo_id), r])
  );
  const others = all.filter((r) => !(r.user_key === cleanKey && r.provider === cleanProvider));

  const nextForProvider = liveRepos.map((repo) => {
    const repoIdStr = String(repo.id);
    const prev = existingMap.get(repoIdStr);
    const defBranch = repo.defaultBranch || 'main';
    return {
      id: prev?.id || Date.now() + Math.floor(Math.random() * 1000),
      user_key: cleanKey,
      provider: cleanProvider,
      provider_repo_id: repoIdStr,
      name: repo.name || '',
      full_name: repo.fullName || '',
      owner: repo.owner || '',
      url: repo.url || '',
      clone_url: repo.cloneUrl || '',
      description: repo.description || 'No repository description provided.',
      is_private: repo.isPrivate ? 1 : 0,
      language: repo.language || 'Unknown',
      default_branch: defBranch,
      branches_json: JSON.stringify(repo.branches && repo.branches.length ? repo.branches : [defBranch]),
      selected_branch: prev?.selected_branch || repo.selectedBranch || defBranch,
      root_dir: prev?.root_dir || repo.rootDir || '/',
      build_command: prev?.build_command || repo.buildCommand || 'npm install',
      start_command: prev?.start_command || repo.startCommand || 'npm start',
      auto_pr_enabled: prev ? prev.auto_pr_enabled : 1,
      updated_at: now
    };
  });

  saveJsonFile(reposJsonPath, [...others, ...nextForProvider]);
  return getProviderRepositories(cleanKey, cleanProvider);
}

export function updateRepositoryConfig({
  userKey = 'default',
  provider = 'github',
  repoId,
  selectedBranch,
  rootDir,
  buildCommand,
  startCommand,
  autoPrEnabled
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId);
  const now = new Date().toISOString();

  if (useSqlite && db) {
    const existing = db
      .prepare('SELECT * FROM connected_repositories WHERE user_key = ? AND provider = ? AND provider_repo_id = ?')
      .get(cleanKey, cleanProvider, cleanRepoId);
    if (!existing) return null;

    db.prepare(`
      UPDATE connected_repositories
      SET selected_branch = ?, root_dir = ?, build_command = ?, start_command = ?, auto_pr_enabled = ?, updated_at = ?
      WHERE id = ?
    `).run(
      (selectedBranch || existing.selected_branch || existing.default_branch || 'main').trim(),
      (rootDir ?? existing.root_dir ?? '/').trim() || '/',
      (buildCommand ?? existing.build_command ?? 'npm install').trim(),
      (startCommand ?? existing.start_command ?? 'npm start').trim(),
      autoPrEnabled === undefined ? existing.auto_pr_enabled : autoPrEnabled ? 1 : 0,
      now,
      existing.id
    );

    const updatedRow = db.prepare('SELECT * FROM connected_repositories WHERE id = ?').get(existing.id);
    return formatRepoRow(updatedRow);
  }

  const all = loadJsonFile(reposJsonPath);
  const idx = all.findIndex(
    (r) => r.user_key === cleanKey && r.provider === cleanProvider && String(r.provider_repo_id) === cleanRepoId
  );
  if (idx === -1) return null;
  all[idx] = {
    ...all[idx],
    selected_branch: (selectedBranch || all[idx].selected_branch || 'main').trim(),
    root_dir: (rootDir ?? all[idx].root_dir ?? '/').trim() || '/',
    build_command: (buildCommand ?? all[idx].build_command ?? 'npm install').trim(),
    start_command: (startCommand ?? all[idx].start_command ?? 'npm start').trim(),
    auto_pr_enabled: autoPrEnabled === undefined ? all[idx].auto_pr_enabled : autoPrEnabled ? 1 : 0,
    updated_at: now
  };
  saveJsonFile(reposJsonPath, all);
  return formatRepoRow(all[idx]);
}

export function saveProviderConnection({
  userKey = 'default',
  provider = 'github',
  installationId = '',
  accountLogin = '',
  accountType = 'User',
  accountAvatarUrl = '',
  htmlUrl = '',
  repositorySelection = 'all',
  accessToken,
  refreshToken,
  tokenExpiresAt,
  repos = []
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const now = new Date().toISOString();

  if (useSqlite && db) {
    const existing = db
      .prepare('SELECT * FROM provider_connections WHERE user_key = ? AND provider = ?')
      .get(cleanKey, cleanProvider);

    const nextAccessToken = accessToken !== undefined ? accessToken : existing?.access_token || '';
    const nextRefreshToken = refreshToken !== undefined ? refreshToken : existing?.refresh_token || '';
    const nextExpiresAt = tokenExpiresAt !== undefined ? tokenExpiresAt : existing?.token_expires_at || '';

    db.prepare(`
      INSERT INTO provider_connections (
        user_key, provider, installation_id, account_login, account_type, account_avatar_url,
        html_url, repository_selection, access_token, refresh_token, token_expires_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_key, provider) DO UPDATE SET
        installation_id = excluded.installation_id,
        account_login = excluded.account_login,
        account_type = excluded.account_type,
        account_avatar_url = excluded.account_avatar_url,
        html_url = excluded.html_url,
        repository_selection = excluded.repository_selection,
        access_token = excluded.access_token,
        refresh_token = excluded.refresh_token,
        token_expires_at = excluded.token_expires_at,
        updated_at = excluded.updated_at
    `).run(
      cleanKey,
      cleanProvider,
      String(installationId || ''),
      accountLogin,
      accountType,
      accountAvatarUrl,
      htmlUrl,
      repositorySelection,
      nextAccessToken,
      nextRefreshToken,
      nextExpiresAt,
      now
    );

    syncProviderRepositories(cleanKey, cleanProvider, repos);
    return getProviderConnection(cleanKey, cleanProvider);
  }

  const rows = loadJsonFile(providerJsonPath);
  const existing = rows.find((r) => r.user_key === cleanKey && r.provider === cleanProvider);
  const record = {
    user_key: cleanKey,
    provider: cleanProvider,
    installation_id: String(installationId || ''),
    account_login: accountLogin,
    account_type: accountType,
    account_avatar_url: accountAvatarUrl,
    html_url: htmlUrl,
    repository_selection: repositorySelection,
    access_token: accessToken !== undefined ? accessToken : existing?.access_token || '',
    refresh_token: refreshToken !== undefined ? refreshToken : existing?.refresh_token || '',
    token_expires_at: tokenExpiresAt !== undefined ? tokenExpiresAt : existing?.token_expires_at || '',
    updated_at: now
  };
  const nextRows = rows.filter((r) => !(r.user_key === cleanKey && r.provider === cleanProvider));
  nextRows.push(record);
  saveJsonFile(providerJsonPath, nextRows);
  syncProviderRepositories(cleanKey, cleanProvider, repos);
  return getProviderConnection(cleanKey, cleanProvider);
}

export function getProviderConnection(userKey = 'default', provider = 'github', { includeSecrets = false } = {}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  let row = null;

  if (useSqlite && db) {
    row = db
      .prepare('SELECT * FROM provider_connections WHERE user_key = ? AND provider = ?')
      .get(cleanKey, cleanProvider);
  } else {
    row = loadJsonFile(providerJsonPath).find(
      (r) => r.user_key === cleanKey && r.provider === cleanProvider
    );
  }
  if (!row) return null;
  const repos = getProviderRepositories(cleanKey, cleanProvider);
  return formatProviderRow(row, { includeSecrets, repos });
}

export function getAllProviderConnections(userKey = 'default') {
  const cleanKey = (userKey || 'default').trim();
  return {
    github: getProviderConnection(cleanKey, 'github'),
    gitlab: getProviderConnection(cleanKey, 'gitlab'),
    bitbucket: getProviderConnection(cleanKey, 'bitbucket')
  };
}

export function deleteProviderConnection(userKey = 'default', provider = 'github') {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();

  if (useSqlite && db) {
    db.prepare('DELETE FROM provider_connections WHERE user_key = ? AND provider = ?').run(cleanKey, cleanProvider);
    db.prepare('DELETE FROM connected_repositories WHERE user_key = ? AND provider = ?').run(cleanKey, cleanProvider);
    if (cleanProvider === 'github') {
      db.prepare('DELETE FROM github_connections WHERE user_key = ?').run(cleanKey);
    }
  } else {
    saveJsonFile(
      providerJsonPath,
      loadJsonFile(providerJsonPath).filter((r) => !(r.user_key === cleanKey && r.provider === cleanProvider))
    );
    saveJsonFile(
      reposJsonPath,
      loadJsonFile(reposJsonPath).filter((r) => !(r.user_key === cleanKey && r.provider === cleanProvider))
    );
  }
  return true;
}

// Legacy compatibility wrappers for GitHub
export function saveGitHubConnection(payload) {
  return saveProviderConnection({ ...payload, provider: 'github' });
}

export function getGitHubConnection(userKey = 'default') {
  return getProviderConnection(userKey, 'github');
}

export function deleteGitHubConnection(userKey = 'default') {
  return deleteProviderConnection(userKey, 'github');
}

export function updateRepositoryBranches({ userKey = 'default', provider = 'github', repoId, branches = [] }) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || '');
  const normalizedBranches = Array.from(
    new Set((Array.isArray(branches) ? branches : []).map((b) => String(b || '').trim()).filter(Boolean))
  );
  if (!cleanRepoId || normalizedBranches.length === 0) return [];
  const now = new Date().toISOString();

  if (useSqlite && db) {
    db.prepare(`
      UPDATE connected_repositories
      SET branches_json = ?, updated_at = ?
      WHERE user_key = ? AND provider = ? AND provider_repo_id = ?
    `).run(JSON.stringify(normalizedBranches), now, cleanKey, cleanProvider, cleanRepoId);
    return normalizedBranches;
  }

  const all = loadJsonFile(reposJsonPath);
  const idx = all.findIndex(
    (r) => r.user_key === cleanKey && r.provider === cleanProvider && String(r.provider_repo_id) === cleanRepoId
  );
  if (idx !== -1) {
    all[idx] = { ...all[idx], branches_json: JSON.stringify(normalizedBranches), updated_at: now };
    saveJsonFile(reposJsonPath, all);
  }
  return normalizedBranches;
}

function recordReviewSnapshot({
  reviewType,
  userKey,
  provider,
  repoId,
  repoFullName,
  branch,
  prNumber = '',
  summaryMetrics,
  effortEstimate
}) {
  if (!summaryMetrics?.current) return null;
  const now = new Date().toISOString();
  const metricsStr = JSON.stringify(summaryMetrics.current);
  const effortStr = JSON.stringify(effortEstimate || {});

  if (useSqlite && db) {
    const prevRow = db
      .prepare(
        'SELECT summary_metrics_json, created_at FROM review_history WHERE review_type = ? AND user_key = ? AND provider = ? AND provider_repo_id = ? AND branch = ? AND pr_number = ? ORDER BY id DESC LIMIT 1'
      )
      .get(reviewType, userKey, provider, repoId, branch, String(prNumber || ''));

    db.prepare(`
      INSERT INTO review_history (
        review_type, user_key, provider, provider_repo_id, repo_full_name, branch, pr_number, summary_metrics_json, effort_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(reviewType, userKey, provider, repoId, repoFullName, branch, String(prNumber || ''), metricsStr, effortStr, now);

    if (prevRow?.summary_metrics_json) {
      try {
        return JSON.parse(prevRow.summary_metrics_json);
      } catch {
        return null;
      }
    }
    return null;
  }

  const all = loadJsonFile(reviewHistoryJsonPath);
  const matching = all.filter(
    (h) =>
      h.review_type === reviewType &&
      h.user_key === userKey &&
      h.provider === provider &&
      String(h.provider_repo_id) === repoId &&
      h.branch === branch &&
      String(h.pr_number || '') === String(prNumber || '')
  );
  const prev = matching.length ? matching[matching.length - 1] : null;
  all.push({
    id: Date.now(),
    review_type: reviewType,
    user_key: userKey,
    provider,
    provider_repo_id: repoId,
    repo_full_name: repoFullName,
    branch,
    pr_number: String(prNumber || ''),
    summary_metrics_json: metricsStr,
    effort_json: effortStr,
    created_at: now
  });
  saveJsonFile(reviewHistoryJsonPath, all);
  if (prev?.summary_metrics_json) {
    try {
      return JSON.parse(prev.summary_metrics_json);
    } catch {
      return null;
    }
  }
  return null;
}

export function getReviewHistory({
  reviewType = 'branch',
  userKey = 'default',
  provider = 'github',
  repoId = '',
  branch = 'main',
  prNumber = ''
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || '');
  const cleanBranch = String(branch || 'main').trim() || 'main';
  const cleanPr = String(prNumber || '');

  if (useSqlite && db) {
    const rows = db
      .prepare(
        'SELECT * FROM review_history WHERE review_type = ? AND user_key = ? AND provider = ? AND provider_repo_id = ? AND branch = ? AND pr_number = ? ORDER BY id DESC LIMIT 20'
      )
      .all(reviewType, cleanKey, cleanProvider, cleanRepoId, cleanBranch, cleanPr);
    return rows.map((r) => ({
      id: r.id,
      branch: r.branch,
      prNumber: r.pr_number,
      metrics: JSON.parse(r.summary_metrics_json || '{}'),
      effort: JSON.parse(r.effort_json || '{}'),
      createdAt: r.created_at
    }));
  }

  return loadJsonFile(reviewHistoryJsonPath)
    .filter(
      (h) =>
        h.review_type === reviewType &&
        h.user_key === cleanKey &&
        h.provider === cleanProvider &&
        String(h.provider_repo_id) === cleanRepoId &&
        h.branch === cleanBranch &&
        String(h.pr_number || '') === cleanPr
    )
    .reverse()
    .slice(0, 20)
    .map((r) => ({
      id: r.id,
      branch: r.branch,
      prNumber: r.pr_number,
      metrics: JSON.parse(r.summary_metrics_json || '{}'),
      effort: JSON.parse(r.effort_json || '{}'),
      createdAt: r.created_at
    }));
}

export function saveRepositoryReview({
  userKey = 'default',
  provider = 'github',
  repoId,
  repoFullName = '',
  branch = 'main',
  status = 'completed',
  report,
  recordHistory = true
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || repoFullName || 'unknown');
  const cleanBranch = String(branch || 'main').trim() || 'main';
  const now = new Date().toISOString();

  let nextReport = report || {};
  if (recordHistory && nextReport?.summaryMetrics?.current) {
    const prevSnapshot = recordReviewSnapshot({
      reviewType: 'branch',
      userKey: cleanKey,
      provider: cleanProvider,
      repoId: cleanRepoId,
      repoFullName,
      branch: cleanBranch,
      summaryMetrics: nextReport.summaryMetrics,
      effortEstimate: nextReport.effortEstimate
    });
    if (prevSnapshot) {
      nextReport = {
        ...nextReport,
        summaryMetrics: {
          ...nextReport.summaryMetrics,
          previous: prevSnapshot,
          hasHistoricalRun: true
        }
      };
    }
  }
  const serialized = JSON.stringify(nextReport);

  if (useSqlite && db) {
    db.prepare(`
      INSERT INTO repository_reviews (
        user_key, provider, provider_repo_id, repo_full_name, branch, status, report_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_key, provider, provider_repo_id, branch) DO UPDATE SET
        repo_full_name = excluded.repo_full_name,
        status = excluded.status,
        report_json = excluded.report_json,
        updated_at = excluded.updated_at
    `).run(cleanKey, cleanProvider, cleanRepoId, repoFullName, cleanBranch, status, serialized, now, now);

    markPublicRepositoryReviewed({
      userKey: cleanKey,
      provider: cleanProvider,
      repoId: cleanRepoId,
      repoFullName,
      reviewedAt: now
    });

    return getRepositoryReview({ userKey: cleanKey, provider: cleanProvider, repoId: cleanRepoId, branch: cleanBranch });
  }

  const rows = loadJsonFile(reviewsJsonPath);
  const filtered = rows.filter(
    (r) => !(r.user_key === cleanKey && r.provider === cleanProvider && String(r.provider_repo_id) === cleanRepoId && r.branch === cleanBranch)
  );
  const record = {
    id: Date.now(),
    user_key: cleanKey,
    provider: cleanProvider,
    provider_repo_id: cleanRepoId,
    repo_full_name: repoFullName,
    branch: cleanBranch,
    status,
    report_json: serialized,
    created_at: now,
    updated_at: now
  };
  filtered.push(record);
  saveJsonFile(reviewsJsonPath, filtered);
  markPublicRepositoryReviewed({
    userKey: cleanKey,
    provider: cleanProvider,
    repoId: cleanRepoId,
    repoFullName,
    reviewedAt: now
  });
  return {
    id: record.id,
    userKey: cleanKey,
    provider: cleanProvider,
    repoId: cleanRepoId,
    repoFullName,
    branch: cleanBranch,
    status,
    report: report || {},
    updatedAt: now
  };
}

export function getRepositoryReview({ userKey = 'default', provider = 'github', repoId, repoFullName = '', branch = 'main' }) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || repoFullName || 'unknown');
  const cleanBranch = String(branch || 'main').trim() || 'main';

  let row = null;
  if (useSqlite && db) {
    row = db
      .prepare('SELECT * FROM repository_reviews WHERE user_key = ? AND provider = ? AND provider_repo_id = ? AND branch = ?')
      .get(cleanKey, cleanProvider, cleanRepoId, cleanBranch);
    if (!row && repoFullName) {
      row = db
        .prepare('SELECT * FROM repository_reviews WHERE user_key = ? AND provider = ? AND repo_full_name = ? AND branch = ?')
        .get(cleanKey, cleanProvider, repoFullName, cleanBranch);
    }
  } else {
    const rows = loadJsonFile(reviewsJsonPath);
    row = rows.find(
      (r) =>
        r.user_key === cleanKey &&
        r.provider === cleanProvider &&
        (String(r.provider_repo_id) === cleanRepoId || (repoFullName && r.repo_full_name === repoFullName)) &&
        r.branch === cleanBranch
    );
  }

  if (!row) return null;
  let parsedReport = null;
  try {
    parsedReport = JSON.parse(row.report_json || '{}');
  } catch {
    parsedReport = null;
  }
  return {
    id: row.id,
    userKey: row.user_key,
    provider: row.provider,
    repoId: String(row.provider_repo_id),
    repoFullName: row.repo_full_name,
    branch: row.branch,
    status: row.status,
    report: parsedReport,
    updatedAt: row.updated_at
  };
}

export function savePullRequestReview({
  userKey = 'default',
  provider = 'github',
  repoId,
  repoFullName = '',
  branch = 'main',
  prNumber,
  prTitle = '',
  status = 'completed',
  report,
  recordHistory = true
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || repoFullName || 'unknown');
  const cleanBranch = String(branch || 'main').trim() || 'main';
  const cleanPr = String(prNumber || '');
  const now = new Date().toISOString();

  let nextReport = report || {};
  if (recordHistory && nextReport?.summaryMetrics?.current) {
    const prevSnapshot = recordReviewSnapshot({
      reviewType: 'pr',
      userKey: cleanKey,
      provider: cleanProvider,
      repoId: cleanRepoId,
      repoFullName,
      branch: cleanBranch,
      prNumber: cleanPr,
      summaryMetrics: nextReport.summaryMetrics,
      effortEstimate: nextReport.effortEstimate
    });
    if (prevSnapshot) {
      nextReport = {
        ...nextReport,
        summaryMetrics: {
          ...nextReport.summaryMetrics,
          previous: prevSnapshot,
          hasHistoricalRun: true
        }
      };
    }
  }
  const serialized = JSON.stringify(nextReport);

  if (useSqlite && db) {
    db.prepare(`
      INSERT INTO pull_request_reviews (
        user_key, provider, provider_repo_id, repo_full_name, branch, pr_number, pr_title, status, report_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_key, provider, provider_repo_id, branch, pr_number) DO UPDATE SET
        repo_full_name = excluded.repo_full_name,
        pr_title = excluded.pr_title,
        status = excluded.status,
        report_json = excluded.report_json,
        updated_at = excluded.updated_at
    `).run(cleanKey, cleanProvider, cleanRepoId, repoFullName, cleanBranch, cleanPr, prTitle, status, serialized, now, now);

    markPublicRepositoryReviewed({
      userKey: cleanKey,
      provider: cleanProvider,
      repoId: cleanRepoId,
      repoFullName,
      reviewedAt: now
    });

    return getPullRequestReview({ userKey: cleanKey, provider: cleanProvider, repoId: cleanRepoId, branch: cleanBranch, prNumber: cleanPr });
  }

  const rows = loadJsonFile(prReviewsJsonPath);
  const filtered = rows.filter(
    (r) =>
      !(
        r.user_key === cleanKey &&
        r.provider === cleanProvider &&
        String(r.provider_repo_id) === cleanRepoId &&
        r.branch === cleanBranch &&
        String(r.pr_number) === cleanPr
      )
  );
  const record = {
    id: Date.now(),
    user_key: cleanKey,
    provider: cleanProvider,
    provider_repo_id: cleanRepoId,
    repo_full_name: repoFullName,
    branch: cleanBranch,
    pr_number: cleanPr,
    pr_title: prTitle,
    status,
    report_json: serialized,
    created_at: now,
    updated_at: now
  };
  filtered.push(record);
  saveJsonFile(prReviewsJsonPath, filtered);
  markPublicRepositoryReviewed({
    userKey: cleanKey,
    provider: cleanProvider,
    repoId: cleanRepoId,
    repoFullName,
    reviewedAt: now
  });
  return {
    id: record.id,
    userKey: cleanKey,
    provider: cleanProvider,
    repoId: cleanRepoId,
    repoFullName,
    branch: cleanBranch,
    prNumber: cleanPr,
    prTitle,
    status,
    report: report || {},
    updatedAt: now
  };
}

export function getPullRequestReview({
  userKey = 'default',
  provider = 'github',
  repoId,
  repoFullName = '',
  branch = 'main',
  prNumber
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || repoFullName || 'unknown');
  const cleanBranch = String(branch || 'main').trim() || 'main';
  const cleanPr = String(prNumber || '');

  let row = null;
  if (useSqlite && db) {
    row = db
      .prepare(
        'SELECT * FROM pull_request_reviews WHERE user_key = ? AND provider = ? AND provider_repo_id = ? AND branch = ? AND pr_number = ?'
      )
      .get(cleanKey, cleanProvider, cleanRepoId, cleanBranch, cleanPr);
    if (!row && repoFullName) {
      row = db
        .prepare(
          'SELECT * FROM pull_request_reviews WHERE user_key = ? AND provider = ? AND repo_full_name = ? AND branch = ? AND pr_number = ?'
        )
        .get(cleanKey, cleanProvider, repoFullName, cleanBranch, cleanPr);
    }
  } else {
    const rows = loadJsonFile(prReviewsJsonPath);
    row = rows.find(
      (r) =>
        r.user_key === cleanKey &&
        r.provider === cleanProvider &&
        (String(r.provider_repo_id) === cleanRepoId || (repoFullName && r.repo_full_name === repoFullName)) &&
        r.branch === cleanBranch &&
        String(r.pr_number) === cleanPr
    );
  }

  if (!row) return null;
  let parsedReport = null;
  try {
    parsedReport = JSON.parse(row.report_json || '{}');
  } catch {
    parsedReport = null;
  }
  return {
    id: row.id,
    userKey: row.user_key,
    provider: row.provider,
    repoId: String(row.provider_repo_id),
    repoFullName: row.repo_full_name,
    branch: row.branch,
    prNumber: String(row.pr_number),
    prTitle: row.pr_title,
    status: row.status,
    report: parsedReport,
    updatedAt: row.updated_at
  };
}

export function getRepositoryReviewsForRepo({ userKey = 'default', provider = 'github', repoId = '', repoFullName = '' }) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || '');

  let rows = [];
  if (useSqlite && db) {
    rows = db
      .prepare(
        "SELECT * FROM repository_reviews WHERE user_key = ? AND provider = ? AND (provider_repo_id = ? OR (? != '' AND repo_full_name = ?)) ORDER BY updated_at DESC"
      )
      .all(cleanKey, cleanProvider, cleanRepoId, repoFullName, repoFullName);
  } else {
    rows = loadJsonFile(reviewsJsonPath).filter(
      (r) =>
        r.user_key === cleanKey &&
        r.provider === cleanProvider &&
        (String(r.provider_repo_id) === cleanRepoId || (repoFullName && r.repo_full_name === repoFullName))
    );
  }

  return rows.map((row) => {
    let parsedReport = null;
    try {
      parsedReport = JSON.parse(row.report_json || '{}');
    } catch {
      parsedReport = null;
    }
    return {
      id: row.id,
      branch: row.branch,
      status: row.status,
      report: parsedReport,
      updatedAt: row.updated_at
    };
  });
}

export function getPullRequestReviewsForRepo({ userKey = 'default', provider = 'github', repoId = '', repoFullName = '' }) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || '');

  let rows = [];
  if (useSqlite && db) {
    rows = db
      .prepare(
        "SELECT * FROM pull_request_reviews WHERE user_key = ? AND provider = ? AND (provider_repo_id = ? OR (? != '' AND repo_full_name = ?)) ORDER BY updated_at DESC"
      )
      .all(cleanKey, cleanProvider, cleanRepoId, repoFullName, repoFullName);
  } else {
    rows = loadJsonFile(prReviewsJsonPath).filter(
      (r) =>
        r.user_key === cleanKey &&
        r.provider === cleanProvider &&
        (String(r.provider_repo_id) === cleanRepoId || (repoFullName && r.repo_full_name === repoFullName))
    );
  }

  return rows.map((row) => {
    let parsedReport = null;
    try {
      parsedReport = JSON.parse(row.report_json || '{}');
    } catch {
      parsedReport = null;
    }
    return {
      id: row.id,
      branch: row.branch,
      prNumber: String(row.pr_number),
      prTitle: row.pr_title,
      status: row.status,
      report: parsedReport,
      updatedAt: row.updated_at
    };
  });
}

// ==========================================
// External Public Repositories & Review Archives
// ==========================================

export function buildPublicRepoKey(provider = 'github', fullName = '') {
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const hash = crypto
    .createHash('sha1')
    .update(`${cleanProvider}:${String(fullName || '').trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 12);
  return `pub_${cleanProvider}_${hash}`;
}

function formatPublicRepoRow(row, reviewStats = null) {
  if (!row) return null;
  let branches = ['main'];
  try {
    branches = JSON.parse(row.branches_json || '["main"]');
  } catch {
    branches = [row.default_branch || 'main'];
  }
  const defaultBranch = row.default_branch || 'main';
  return {
    id: String(row.repo_key),
    repoKey: String(row.repo_key),
    dbId: row.id,
    provider: row.provider,
    name: row.name,
    fullName: row.full_name,
    owner: row.owner || '',
    url: row.url,
    cloneUrl: row.clone_url || '',
    description: row.description || 'No repository description provided.',
    isPrivate: false,
    isPublicArchive: true,
    language: row.language || 'Unknown',
    defaultBranch,
    branches: branches.length ? branches : [defaultBranch],
    selectedBranch: reviewStats?.latestBranch || defaultBranch,
    hasReview: Boolean(row.has_review || reviewStats?.totalReviews > 0),
    lastReviewedAt: row.last_reviewed_at || reviewStats?.latestUpdatedAt || row.updated_at || '',
    branchReviewsCount: reviewStats?.branchReviewsCount ?? 0,
    prReviewsCount: reviewStats?.prReviewsCount ?? 0,
    latestHealthScore: reviewStats?.latestHealthScore ?? null,
    latestTotalIssues: reviewStats?.latestTotalIssues ?? null,
    latestBranch: reviewStats?.latestBranch || defaultBranch,
    updatedAt: row.updated_at
  };
}

export function markPublicRepositoryReviewed({
  userKey = 'default',
  provider = 'github',
  repoId = '',
  repoFullName = '',
  reviewedAt = new Date().toISOString()
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || '').trim();
  const cleanFullName = String(repoFullName || '').trim();

  if (useSqlite && db) {
    db.prepare(`
      UPDATE public_repositories
      SET has_review = 1, last_reviewed_at = ?, updated_at = ?
      WHERE user_key = ? AND provider = ? AND (repo_key = ? OR (? != '' AND LOWER(full_name) = LOWER(?)))
    `).run(reviewedAt, reviewedAt, cleanKey, cleanProvider, cleanRepoId, cleanFullName, cleanFullName);
    return;
  }

  const rows = loadJsonFile(publicReposJsonPath);
  let changed = false;
  const next = rows.map((r) => {
    if (
      r.user_key === cleanKey &&
      r.provider === cleanProvider &&
      (String(r.repo_key) === cleanRepoId ||
        (cleanFullName && String(r.full_name || '').toLowerCase() === cleanFullName.toLowerCase()))
    ) {
      changed = true;
      return { ...r, has_review: 1, last_reviewed_at: reviewedAt, updated_at: reviewedAt };
    }
    return r;
  });
  if (changed) saveJsonFile(publicReposJsonPath, next);
}

export function savePublicRepository({
  userKey = 'default',
  provider = 'github',
  name,
  fullName,
  owner = '',
  url,
  cloneUrl = '',
  description = '',
  language = 'Unknown',
  defaultBranch = 'main',
  branches = ['main']
}) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const repoKey = buildPublicRepoKey(cleanProvider, fullName);
  const now = new Date().toISOString();
  const normalizedBranches = Array.from(
    new Set((Array.isArray(branches) && branches.length ? branches : [defaultBranch || 'main']).filter(Boolean))
  );

  if (useSqlite && db) {
    db.prepare(`
      INSERT INTO public_repositories (
        user_key, provider, repo_key, name, full_name, owner, url, clone_url, description,
        language, default_branch, branches_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_key, provider, repo_key) DO UPDATE SET
        name = excluded.name,
        full_name = excluded.full_name,
        owner = excluded.owner,
        url = excluded.url,
        clone_url = excluded.clone_url,
        description = excluded.description,
        language = excluded.language,
        default_branch = excluded.default_branch,
        branches_json = excluded.branches_json,
        updated_at = excluded.updated_at
    `).run(
      cleanKey,
      cleanProvider,
      repoKey,
      name || fullName || '',
      fullName || '',
      owner || '',
      url || '',
      cloneUrl || '',
      description || 'No repository description provided.',
      language || 'Unknown',
      defaultBranch || 'main',
      JSON.stringify(normalizedBranches),
      now,
      now
    );

    const savedRow = db
      .prepare('SELECT * FROM public_repositories WHERE user_key = ? AND provider = ? AND repo_key = ?')
      .get(cleanKey, cleanProvider, repoKey);
    return formatPublicRepoRow(savedRow);
  }

  const all = loadJsonFile(publicReposJsonPath);
  const existing = all.find(
    (r) => r.user_key === cleanKey && r.provider === cleanProvider && String(r.repo_key) === repoKey
  );
  const record = {
    id: existing?.id || Date.now(),
    user_key: cleanKey,
    provider: cleanProvider,
    repo_key: repoKey,
    name: name || fullName || '',
    full_name: fullName || '',
    owner: owner || '',
    url: url || '',
    clone_url: cloneUrl || '',
    description: description || 'No repository description provided.',
    language: language || 'Unknown',
    default_branch: defaultBranch || 'main',
    branches_json: JSON.stringify(normalizedBranches),
    has_review: existing?.has_review || 0,
    last_reviewed_at: existing?.last_reviewed_at || '',
    created_at: existing?.created_at || now,
    updated_at: now
  };
  const next = all.filter(
    (r) => !(r.user_key === cleanKey && r.provider === cleanProvider && String(r.repo_key) === repoKey)
  );
  next.push(record);
  saveJsonFile(publicReposJsonPath, next);
  return formatPublicRepoRow(record);
}

export function getPublicRepositoryByKey(userKey = 'default', repoKey = '') {
  const cleanKey = (userKey || 'default').trim();
  const cleanRepoKey = String(repoKey || '').trim();
  if (!cleanRepoKey) return null;

  if (useSqlite && db) {
    const row = db
      .prepare('SELECT * FROM public_repositories WHERE user_key = ? AND repo_key = ?')
      .get(cleanKey, cleanRepoKey);
    return formatPublicRepoRow(row);
  }

  const row = loadJsonFile(publicReposJsonPath).find(
    (r) => r.user_key === cleanKey && String(r.repo_key) === cleanRepoKey
  );
  return formatPublicRepoRow(row);
}

export function updatePublicRepositoryBranches({ userKey = 'default', provider = 'github', repoId, branches = [] }) {
  const cleanKey = (userKey || 'default').trim();
  const cleanProvider = (provider || 'github').trim().toLowerCase();
  const cleanRepoId = String(repoId || '').trim();
  const normalizedBranches = Array.from(
    new Set((Array.isArray(branches) ? branches : []).map((b) => String(b || '').trim()).filter(Boolean))
  );
  if (!cleanRepoId || normalizedBranches.length === 0) return [];
  const now = new Date().toISOString();

  if (useSqlite && db) {
    db.prepare(`
      UPDATE public_repositories
      SET branches_json = ?, updated_at = ?
      WHERE user_key = ? AND provider = ? AND repo_key = ?
    `).run(JSON.stringify(normalizedBranches), now, cleanKey, cleanProvider, cleanRepoId);
    return normalizedBranches;
  }

  const all = loadJsonFile(publicReposJsonPath);
  const idx = all.findIndex(
    (r) => r.user_key === cleanKey && r.provider === cleanProvider && String(r.repo_key) === cleanRepoId
  );
  if (idx !== -1) {
    all[idx] = { ...all[idx], branches_json: JSON.stringify(normalizedBranches), updated_at: now };
    saveJsonFile(publicReposJsonPath, all);
  }
  return normalizedBranches;
}

export function getArchivedPublicRepositories(userKey = 'default') {
  const cleanKey = (userKey || 'default').trim();
  let publicRows = [];
  let branchReviewRows = [];
  let prReviewRows = [];

  if (useSqlite && db) {
    publicRows = db
      .prepare('SELECT * FROM public_repositories WHERE user_key = ? ORDER BY COALESCE(NULLIF(last_reviewed_at, \'\'), updated_at) DESC')
      .all(cleanKey);
    branchReviewRows = db
      .prepare('SELECT provider, provider_repo_id, repo_full_name, branch, report_json, updated_at FROM repository_reviews WHERE user_key = ?')
      .all(cleanKey);
    prReviewRows = db
      .prepare('SELECT provider, provider_repo_id, repo_full_name, branch, pr_number, report_json, updated_at FROM pull_request_reviews WHERE user_key = ?')
      .all(cleanKey);
  } else {
    publicRows = loadJsonFile(publicReposJsonPath)
      .filter((r) => r.user_key === cleanKey)
      .sort((a, b) => String(b.last_reviewed_at || b.updated_at || '').localeCompare(String(a.last_reviewed_at || a.updated_at || '')));
    branchReviewRows = loadJsonFile(reviewsJsonPath).filter((r) => r.user_key === cleanKey);
    prReviewRows = loadJsonFile(prReviewsJsonPath).filter((r) => r.user_key === cleanKey);
  }

  const archived = [];
  for (const row of publicRows) {
    const matchReview = (rev) =>
      rev.provider === row.provider &&
      (String(rev.provider_repo_id) === String(row.repo_key) ||
        (row.full_name && String(rev.repo_full_name || '').toLowerCase() === row.full_name.toLowerCase()));

    const matchingBranchReviews = branchReviewRows.filter(matchReview);
    const matchingPrReviews = prReviewRows.filter(matchReview);
    const totalReviews = matchingBranchReviews.length + matchingPrReviews.length;

    // Show only public repositories that have at least one saved review (or marked reviewed)
    if (!row.has_review && totalReviews === 0) continue;

    const allCombined = [...matchingBranchReviews, ...matchingPrReviews].sort((a, b) =>
      String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
    );
    const latestRev = allCombined[0] || null;
    let parsedReport = null;
    if (latestRev?.report_json) {
      try {
        parsedReport = JSON.parse(latestRev.report_json);
      } catch {
        parsedReport = null;
      }
    }

    archived.push(
      formatPublicRepoRow(row, {
        totalReviews,
        branchReviewsCount: matchingBranchReviews.length,
        prReviewsCount: matchingPrReviews.length,
        latestBranch: latestRev?.branch || row.default_branch || 'main',
        latestUpdatedAt: latestRev?.updated_at || row.last_reviewed_at || row.updated_at,
        latestHealthScore: parsedReport?.effortEstimate?.healthScore ?? null,
        latestTotalIssues: parsedReport?.effortEstimate?.totalIssues ?? null
      })
    );
  }

  return archived;
}

export function deletePublicRepositoryAndReviews({ userKey = 'default', repoId = '' }) {
  const cleanKey = (userKey || 'default').trim();
  const cleanRepoId = String(repoId || '').trim();
  if (!cleanRepoId) return false;

  if (useSqlite && db) {
    const row = db
      .prepare('SELECT * FROM public_repositories WHERE user_key = ? AND repo_key = ?')
      .get(cleanKey, cleanRepoId);

    const provider = row?.provider || '';
    const fullName = row?.full_name || '';

    db.prepare('DELETE FROM public_repositories WHERE user_key = ? AND repo_key = ?').run(cleanKey, cleanRepoId);
    db.prepare(
      "DELETE FROM repository_reviews WHERE user_key = ? AND (provider_repo_id = ? OR (? != '' AND provider = ? AND LOWER(repo_full_name) = LOWER(?)))"
    ).run(cleanKey, cleanRepoId, fullName, provider, fullName);
    db.prepare(
      "DELETE FROM pull_request_reviews WHERE user_key = ? AND (provider_repo_id = ? OR (? != '' AND provider = ? AND LOWER(repo_full_name) = LOWER(?)))"
    ).run(cleanKey, cleanRepoId, fullName, provider, fullName);
    db.prepare(
      "DELETE FROM review_history WHERE user_key = ? AND (provider_repo_id = ? OR (? != '' AND provider = ? AND LOWER(repo_full_name) = LOWER(?)))"
    ).run(cleanKey, cleanRepoId, fullName, provider, fullName);

    return Boolean(row);
  }

  const allPublic = loadJsonFile(publicReposJsonPath);
  const target = allPublic.find((r) => r.user_key === cleanKey && String(r.repo_key) === cleanRepoId);
  const fullNameLower = String(target?.full_name || '').toLowerCase();
  const targetProvider = target?.provider || '';

  const isTargetReview = (rev) =>
    rev.user_key === cleanKey &&
    (String(rev.provider_repo_id) === cleanRepoId ||
      (fullNameLower && rev.provider === targetProvider && String(rev.repo_full_name || '').toLowerCase() === fullNameLower));

  saveJsonFile(
    publicReposJsonPath,
    allPublic.filter((r) => !(r.user_key === cleanKey && String(r.repo_key) === cleanRepoId))
  );
  saveJsonFile(reviewsJsonPath, loadJsonFile(reviewsJsonPath).filter((r) => !isTargetReview(r)));
  saveJsonFile(prReviewsJsonPath, loadJsonFile(prReviewsJsonPath).filter((r) => !isTargetReview(r)));
  saveJsonFile(reviewHistoryJsonPath, loadJsonFile(reviewHistoryJsonPath).filter((r) => !isTargetReview(r)));

  return Boolean(target);
}
