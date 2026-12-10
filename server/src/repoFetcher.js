import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { getProviderConnection, saveProviderConnection, deleteProviderConnection } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure server/.env is loaded if imported standalone
if (!process.env.GITHUB_APP_ID && !process.env.GITLAB_CLIENT_ID && !process.env.BITBUCKET_CLIENT_ID) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
}

const IGNORED_PATH_PARTS = [
  'node_modules/',
  '.git/',
  'dist/',
  'dist-ssr/',
  'build/',
  '.next/',
  '.nuxt/',
  'coverage/',
  '__pycache__/',
  '.venv/',
  'venv/',
  '.idea/',
  '.vscode/',
  'vendor/',
  'target/'
];

const IGNORED_FILENAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'poetry.lock',
  'composer.lock',
  'cargo.lock'
]);

const ALLOWED_EXTENSIONS = new Set(['.py', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const MAX_FILE_BYTES = 100 * 1024; // 100 KB limit per file
const BATCH_SIZE = 5;

function getGitHubPrivateKey() {
  if (process.env.GITHUB_PRIVATE_KEY && !process.env.GITHUB_PRIVATE_KEY.includes('your-github-private-key')) {
    return process.env.GITHUB_PRIVATE_KEY.replace(/\\n/g, '\n');
  }
  if (process.env.GITHUB_PRIVATE_KEY_PATH) {
    const resolved = path.isAbsolute(process.env.GITHUB_PRIVATE_KEY_PATH)
      ? process.env.GITHUB_PRIVATE_KEY_PATH
      : path.resolve(__dirname, '..', process.env.GITHUB_PRIVATE_KEY_PATH);
    if (fs.existsSync(resolved)) {
      return fs.readFileSync(resolved, 'utf8');
    }
  }
  return '';
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input));
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function createGitHubAppJwt() {
  const appId = process.env.GITHUB_APP_ID || '';
  const privateKey = getGitHubPrivateKey();
  if (!appId || !privateKey) {
    throw new Error('GitHub App credentials (GITHUB_APP_ID / private key) are not configured.');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode({ alg: 'RS256', typ: 'JWT' });
  const payload = base64UrlEncode({ iat: now - 60, exp: now + 540, iss: String(appId) });
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${base64UrlEncode(signer.sign(privateKey))}`;
}

async function getGitHubInstallationToken(installationId) {
  const jwt = createGitHubAppJwt();
  const res = await fetch(`https://api.github.com/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AI-Technical-Debt-Inspector',
      'X-GitHub-Api-Version': '2022-11-28'
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    const err = new Error(data.message || `Failed to mint GitHub installation token (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data.token;
}

/**
 * Parse a GitHub, GitLab, or Bitbucket repository URL into provider & coordinates.
 */
export function parseRepoUrl(repoUrl) {
  if (!repoUrl || typeof repoUrl !== 'string') {
    throw new Error('A valid repository URL is required.');
  }

  let parsed;
  try {
    parsed = new URL(repoUrl.trim());
  } catch {
    throw new Error(`Invalid repository URL: ${repoUrl}`);
  }

  const host = parsed.hostname.toLowerCase();
  const gitlabBaseHost = (() => {
    try {
      return new URL(process.env.GITLAB_BASE_URL || 'https://gitlab.com').hostname.toLowerCase();
    } catch {
      return 'gitlab.com';
    }
  })();

  const cleanSegments = parsed.pathname
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '')
    .split('/')
    .filter(Boolean);

  if (host === 'github.com' || host.endsWith('.github.com')) {
    if (cleanSegments.length < 2) {
      throw new Error('GitHub URL must include owner and repository name.');
    }
    const [owner, repoName] = cleanSegments;
    return { provider: 'github', owner, repoName, fullName: `${owner}/${repoName}` };
  }

  if (host === 'gitlab.com' || host === gitlabBaseHost || host.includes('gitlab')) {
    const dashIndex = cleanSegments.indexOf('-');
    const projectSegments = dashIndex !== -1 ? cleanSegments.slice(0, dashIndex) : cleanSegments;
    if (projectSegments.length < 2) {
      throw new Error('GitLab URL must include namespace and project name.');
    }
    const fullName = projectSegments.join('/');
    return {
      provider: 'gitlab',
      owner: projectSegments.slice(0, -1).join('/'),
      repoName: projectSegments[projectSegments.length - 1],
      fullName
    };
  }

  if (host === 'bitbucket.org' || host.includes('bitbucket')) {
    if (cleanSegments.length < 2) {
      throw new Error('Bitbucket URL must include workspace and repository slug.');
    }
    const [owner, repoName] = cleanSegments;
    return { provider: 'bitbucket', owner, repoName, fullName: `${owner}/${repoName}` };
  }

  throw new Error(`Unsupported Git provider host "${host}". Supported hosts: github.com, gitlab.com, bitbucket.org.`);
}

function isSourceCandidate(filePath, sizeBytes = 0) {
  if (!filePath || typeof filePath !== 'string') return false;
  const normalized = filePath.replace(/\\/g, '/');
  const lower = normalized.toLowerCase();

  if (IGNORED_PATH_PARTS.some((part) => lower.startsWith(part) || lower.includes(`/${part}`))) {
    return false;
  }

  const baseName = lower.split('/').pop() || '';
  if (IGNORED_FILENAMES.has(baseName) || baseName.endsWith('.min.js') || baseName.endsWith('.min.css') || baseName.endsWith('.map')) {
    return false;
  }

  const ext = path.extname(baseName);
  if (!ALLOWED_EXTENSIONS.has(ext)) return false;

  if (typeof sizeBytes === 'number' && sizeBytes > MAX_FILE_BYTES) return false;
  return true;
}

function scoreFilePath(filePath) {
  const lower = filePath.toLowerCase();
  let score = 0;

  if (/^(src|server|backend|app|api|routes|controllers|services|models|modules)\//.test(lower) || /\/(src|server|routes|controllers|services|api)\//.test(lower)) {
    score += 30;
  }
  if (lower.endsWith('.py') || lower.endsWith('.js') || lower.endsWith('.ts')) {
    score += 10;
  }
  if (/(auth|db|database|security|payment|user|admin|server|index|main|app)\./.test(lower)) {
    score += 15;
  }
  if (/(test|spec|__tests__|mock|fixture|\.config\.|tailwind\.config|postcss\.config|vite\.config)/.test(lower)) {
    score -= 25;
  }
  return score;
}

function selectTargetFiles(allPaths, { maxFiles = 15, rootDir = '/' } = {}) {
  const cleanedRoot = (rootDir || '/').replace(/^\/+|\/+$/g, '');
  let candidates = allPaths.filter((item) => isSourceCandidate(item.path, item.size));

  if (cleanedRoot) {
    const scoped = candidates.filter((item) => item.path.startsWith(`${cleanedRoot}/`));
    if (scoped.length > 0) {
      candidates = scoped;
    }
  }

  candidates.sort((a, b) => {
    const scoreDiff = scoreFilePath(b.path) - scoreFilePath(a.path);
    if (scoreDiff !== 0) return scoreDiff;
    return (b.size || 0) - (a.size || 0);
  });

  return candidates.slice(0, maxFiles);
}

async function fetchInBatches(items, worker) {
  const results = [];
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const chunk = items.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(chunk.map(worker));
    for (const entry of settled) {
      if (entry.status === 'fulfilled' && entry.value) {
        results.push(entry.value);
      }
    }
  }
  return results;
}

function getGitHubPublicToken() {
  const token = (process.env.GITHUB_PUBLIC_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (!token || token.includes('your-') || token.includes('<your')) return '';
  return token;
}

function buildGitHubHeaders({ token = '', accept = 'application/vnd.github+json' } = {}) {
  return {
    Accept: accept,
    'User-Agent': 'AI-Technical-Debt-Inspector',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

function buildGitHubErrorMessage(res, data = {}, fallback = 'GitHub API request failed.') {
  const msg = String(data?.message || '');
  const remaining = res?.headers?.get?.('x-ratelimit-remaining');
  if (res?.status === 403 && (remaining === '0' || /rate limit exceeded/i.test(msg))) {
    const resetEpoch = Number(res?.headers?.get?.('x-ratelimit-reset') || 0);
    const resetTime = resetEpoch ? new Date(resetEpoch * 1000).toLocaleTimeString() : 'shortly';
    return `GitHub API rate limit reached (resets around ${resetTime}). Add a free read-only GITHUB_PUBLIC_TOKEN in server/.env to raise the limit from 60 to 5,000 requests/hour.`;
  }
  return msg || `${fallback} (${res?.status || 'error'}).`;
}

// Short 45s cache + in-flight deduplication for repo branches & PR lists
const githubListCache = new Map();
const GITHUB_LIST_CACHE_TTL_MS = 45 * 1000;

async function withShortCache(key, loader) {
  const now = Date.now();
  const cached = githubListCache.get(key);
  if (cached?.data && cached.expiresAt > now) {
    return cached.data;
  }
  if (cached?.promise) {
    return cached.promise;
  }
  const promise = (async () => {
    try {
      const data = await loader();
      githubListCache.set(key, { data, expiresAt: Date.now() + GITHUB_LIST_CACHE_TTL_MS });
      return data;
    } catch (err) {
      githubListCache.delete(key);
      throw err;
    }
  })();
  githubListCache.set(key, { promise, expiresAt: now + GITHUB_LIST_CACHE_TTL_MS });
  return promise;
}

function invalidateRepoCache(owner, repoName) {
  const prefix = `${owner}/${repoName}`.toLowerCase();
  for (const key of githubListCache.keys()) {
    if (key.toLowerCase().includes(prefix)) {
      githubListCache.delete(key);
    }
  }
}

function encodeGitPathSegments(filePath) {
  return String(filePath || '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Execute a GitHub REST request, automatically falling back to GITHUB_PUBLIC_TOKEN
 * or unauthenticated public access if an installation token gets 401/403/404 on
 * an external repository outside the installation's grant scope.
 * Returns `{ res, usedPublicFallback }`.
 */
async function fetchWithPublicFallback(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (headers?.Authorization && (res.status === 401 || res.status === 403 || res.status === 404)) {
    const publicToken = getGitHubPublicToken();
    const fallbackHeaders = { ...headers };
    if (publicToken && `Bearer ${publicToken}` !== headers.Authorization) {
      fallbackHeaders.Authorization = `Bearer ${publicToken}`;
    } else {
      delete fallbackHeaders.Authorization;
    }
    const pubRes = await fetch(url, { headers: fallbackHeaders });
    if (pubRes.ok || res.status === 403 || res.status === 404) {
      return { res: pubRes, usedPublicFallback: true };
    }
  }
  return { res, usedPublicFallback: !headers?.Authorization };
}

async function fetchGitHubRawFile({ owner, repoName, ref, filePath }) {
  const encodedBranch = encodeGitPathSegments(ref);
  const encodedPath = encodeGitPathSegments(filePath);
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repoName}/${encodedBranch}/${encodedPath}`;
  const res = await fetch(rawUrl, {
    headers: { 'User-Agent': 'AI-Technical-Debt-Inspector' }
  });
  if (!res.ok) return null;
  const content = await res.text();
  if (!content || content.includes('\u0000')) return null;
  return { path: filePath, content, size: Buffer.byteLength(content, 'utf8') };
}

async function fetchFromGitHub({ owner, repoName, branch, userKey, maxFiles, rootDir }) {
  const conn = getProviderConnection(userKey, 'github', { includeSecrets: true });
  let token = '';
  if (conn?.installationId) {
    try {
      token = await getGitHubInstallationToken(conn.installationId);
    } catch (err) {
      console.warn('[repoFetcher] GitHub App token unavailable, falling back to public access:', err.message);
    }
  }
  if (!token) {
    token = getGitHubPublicToken();
  }

  const headers = buildGitHubHeaders({ token });

  let resolvedBranch = branch || 'main';
  let treeUrl = `https://api.github.com/repos/${owner}/${repoName}/git/trees/${encodeURIComponent(resolvedBranch)}?recursive=1`;
  let { res: treeRes, usedPublicFallback } = await fetchWithPublicFallback(treeUrl, headers);

  if (treeRes.status === 404) {
    const { res: repoRes } = await fetchWithPublicFallback(`https://api.github.com/repos/${owner}/${repoName}`, headers);
    if (repoRes.ok) {
      const repoMeta = await repoRes.json();
      if (repoMeta.default_branch && repoMeta.default_branch !== resolvedBranch) {
        resolvedBranch = repoMeta.default_branch;
        treeUrl = `https://api.github.com/repos/${owner}/${repoName}/git/trees/${encodeURIComponent(resolvedBranch)}?recursive=1`;
        ({ res: treeRes, usedPublicFallback } = await fetchWithPublicFallback(treeUrl, headers));
      }
    }
  }

  const treeJson = await treeRes.json().catch(() => ({}));
  if (!treeRes.ok) {
    throw new Error(buildGitHubErrorMessage(treeRes, treeJson, 'Failed to read GitHub repository tree'));
  }

  const blobs = (treeJson.tree || [])
    .filter((item) => item.type === 'blob')
    .map((item) => ({ path: item.path, size: item.size || 0 }));

  const targets = selectTargetFiles(blobs, { maxFiles, rootDir });
  const rawHeaders = buildGitHubHeaders({ token, accept: 'application/vnd.github.raw+json' });

  const files = await fetchInBatches(targets, async (item) => {
    // Public repos read straight from raw.githubusercontent.com (0 api.github.com quota used)
    if (usedPublicFallback || !conn?.installationId) {
      const rawFile = await fetchGitHubRawFile({ owner, repoName, ref: resolvedBranch, filePath: item.path });
      if (rawFile) return rawFile;
    }

    const encoded = encodeGitPathSegments(item.path);
    const url = `https://api.github.com/repos/${owner}/${repoName}/contents/${encoded}?ref=${encodeURIComponent(resolvedBranch)}`;
    const { res } = await fetchWithPublicFallback(url, rawHeaders);
    if (!res.ok) return null;
    const content = await res.text();
    if (!content || content.includes('\u0000')) return null;
    return { path: item.path, content, size: Buffer.byteLength(content, 'utf8') };
  });

  return {
    provider: 'github',
    fullName: `${owner}/${repoName}`,
    branch: resolvedBranch,
    totalRepoFiles: blobs.length,
    files
  };
}

async function refreshGitLabConnectionToken(userKey, conn) {
  const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
  const clientId = process.env.GITLAB_CLIENT_ID || '';
  const clientSecret = process.env.GITLAB_CLIENT_SECRET || '';
  const callbackUrl = process.env.GITLAB_CALLBACK_URL || `http://localhost:${process.env.PORT || 5001}/api/gitlab/callback`;

  if (!conn?.refreshToken || !clientId || !clientSecret) return '';

  const res = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: conn.refreshToken,
      grant_type: 'refresh_token',
      redirect_uri: callbackUrl
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    if (res.status === 400 || res.status === 401) {
      deleteProviderConnection(userKey, 'gitlab');
    }
    return '';
  }

  saveProviderConnection({
    userKey,
    provider: 'gitlab',
    accountLogin: conn.accountLogin,
    accountType: conn.accountType,
    accountAvatarUrl: conn.accountAvatarUrl,
    htmlUrl: conn.htmlUrl,
    repositorySelection: conn.repositorySelection,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || conn.refreshToken,
    tokenExpiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000).toISOString() : '',
    repos: conn.repos || []
  });
  return data.access_token;
}

async function fetchFromGitLab({ fullName, branch, userKey, maxFiles, rootDir }) {
  const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
  const conn = getProviderConnection(userKey, 'gitlab', { includeSecrets: true });
  let token = conn?.accessToken || '';
  const encodedProject = encodeURIComponent(fullName);

  const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});
  let resolvedBranch = branch || 'main';
  let treeUrl = `${baseUrl}/api/v4/projects/${encodedProject}/repository/tree?ref=${encodeURIComponent(resolvedBranch)}&recursive=true&per_page=100`;
  let treeRes = await fetch(treeUrl, { headers: buildHeaders(token) });

  if (treeRes.status === 401 && conn?.refreshToken) {
    const newToken = await refreshGitLabConnectionToken(userKey, conn);
    if (newToken) {
      token = newToken;
      treeRes = await fetch(treeUrl, { headers: buildHeaders(token) });
    }
  }

  if (treeRes.status === 404) {
    const projRes = await fetch(`${baseUrl}/api/v4/projects/${encodedProject}`, { headers: buildHeaders(token) });
    if (projRes.ok) {
      const projMeta = await projRes.json();
      if (projMeta.default_branch && projMeta.default_branch !== resolvedBranch) {
        resolvedBranch = projMeta.default_branch;
        treeUrl = `${baseUrl}/api/v4/projects/${encodedProject}/repository/tree?ref=${encodeURIComponent(resolvedBranch)}&recursive=true&per_page=100`;
        treeRes = await fetch(treeUrl, { headers: buildHeaders(token) });
      }
    }
  }

  const treeJson = await treeRes.json().catch(() => []);
  if (!treeRes.ok) {
    throw new Error(treeJson.message || `Failed to read GitLab repository tree (${treeRes.status}).`);
  }

  const blobs = (Array.isArray(treeJson) ? treeJson : [])
    .filter((item) => item.type === 'blob')
    .map((item) => ({ path: item.path, size: 0 }));

  const targets = selectTargetFiles(blobs, { maxFiles, rootDir });

  const files = await fetchInBatches(targets, async (item) => {
    const rawUrl = `${baseUrl}/api/v4/projects/${encodedProject}/repository/files/${encodeURIComponent(item.path)}/raw?ref=${encodeURIComponent(resolvedBranch)}`;
    const res = await fetch(rawUrl, { headers: buildHeaders(token) });
    if (!res.ok) return null;
    const content = await res.text();
    if (!content || content.includes('\u0000') || Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) return null;
    return { path: item.path, content, size: Buffer.byteLength(content, 'utf8') };
  });

  return {
    provider: 'gitlab',
    fullName,
    branch: resolvedBranch,
    totalRepoFiles: blobs.length,
    files
  };
}

async function refreshBitbucketConnectionToken(userKey, conn) {
  const clientId = process.env.BITBUCKET_CLIENT_ID || '';
  const clientSecret = process.env.BITBUCKET_CLIENT_SECRET || '';
  if (!conn?.refreshToken || !clientId || !clientSecret) return '';

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetch('https://bitbucket.org/site/oauth2/access_token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: conn.refreshToken
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    if (res.status === 400 || res.status === 401) {
      deleteProviderConnection(userKey, 'bitbucket');
    }
    return '';
  }

  saveProviderConnection({
    userKey,
    provider: 'bitbucket',
    accountLogin: conn.accountLogin,
    accountType: conn.accountType,
    accountAvatarUrl: conn.accountAvatarUrl,
    htmlUrl: conn.htmlUrl,
    repositorySelection: conn.repositorySelection,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || conn.refreshToken,
    tokenExpiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000).toISOString() : '',
    repos: conn.repos || []
  });
  return data.access_token;
}

async function fetchFromBitbucket({ owner, repoName, branch, userKey, maxFiles, rootDir }) {
  const conn = getProviderConnection(userKey, 'bitbucket', { includeSecrets: true });
  let token = conn?.accessToken || '';
  const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});

  let resolvedBranch = branch || 'main';
  let treeUrl = `https://api.bitbucket.org/2.0/repositories/${owner}/${repoName}/src/${encodeURIComponent(resolvedBranch)}/?max_depth=5&pagelen=100`;
  let treeRes = await fetch(treeUrl, { headers: buildHeaders(token) });

  if (treeRes.status === 401 && conn?.refreshToken) {
    const newToken = await refreshBitbucketConnectionToken(userKey, conn);
    if (newToken) {
      token = newToken;
      treeRes = await fetch(treeUrl, { headers: buildHeaders(token) });
    }
  }

  if (treeRes.status === 404) {
    const repoRes = await fetch(`https://api.bitbucket.org/2.0/repositories/${owner}/${repoName}`, { headers: buildHeaders(token) });
    if (repoRes.ok) {
      const repoMeta = await repoRes.json();
      const defBranch = repoMeta.mainbranch?.name;
      if (defBranch && defBranch !== resolvedBranch) {
        resolvedBranch = defBranch;
        treeUrl = `https://api.bitbucket.org/2.0/repositories/${owner}/${repoName}/src/${encodeURIComponent(resolvedBranch)}/?max_depth=5&pagelen=100`;
        treeRes = await fetch(treeUrl, { headers: buildHeaders(token) });
      }
    }
  }

  const treeJson = await treeRes.json().catch(() => ({}));
  if (!treeRes.ok) {
    throw new Error(treeJson.error?.message || `Failed to read Bitbucket repository tree (${treeRes.status}).`);
  }

  const blobs = (Array.isArray(treeJson.values) ? treeJson.values : [])
    .filter((item) => item.type === 'commit_file')
    .map((item) => ({ path: item.path, size: item.size || 0 }));

  const targets = selectTargetFiles(blobs, { maxFiles, rootDir });

  const files = await fetchInBatches(targets, async (item) => {
    const encoded = encodeGitPathSegments(item.path);
    const rawUrl = `https://api.bitbucket.org/2.0/repositories/${owner}/${repoName}/src/${encodeURIComponent(resolvedBranch)}/${encoded}`;
    const res = await fetch(rawUrl, { headers: buildHeaders(token) });
    if (!res.ok) return null;
    const content = await res.text();
    if (!content || content.includes('\u0000') || Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) return null;
    return { path: item.path, content, size: Buffer.byteLength(content, 'utf8') };
  });

  return {
    provider: 'bitbucket',
    fullName: `${owner}/${repoName}`,
    branch: resolvedBranch,
    totalRepoFiles: blobs.length,
    files
  };
}

/**
 * Fetch prioritized source files from a GitHub, GitLab, or Bitbucket repository.
 */
export async function fetchRepoSourceFiles({
  repoUrl,
  branch = 'main',
  userKey = 'default',
  maxFiles = 15,
  rootDir = '/'
}) {
  const parsed = parseRepoUrl(repoUrl);

  if (parsed.provider === 'github') {
    return fetchFromGitHub({ ...parsed, branch, userKey, maxFiles, rootDir });
  }
  if (parsed.provider === 'gitlab') {
    return fetchFromGitLab({ ...parsed, branch, userKey, maxFiles, rootDir });
  }
  if (parsed.provider === 'bitbucket') {
    return fetchFromBitbucket({ ...parsed, branch, userKey, maxFiles, rootDir });
  }

  throw new Error(`Unsupported Git provider: ${parsed.provider}`);
}

/**
 * Validate and fetch live metadata + branch list for any external public repository URL
 * (normal browser URL or .git clone URL) across GitHub, GitLab, or Bitbucket.
 */
export async function fetchPublicRepoMetadata({ repoUrl, userKey = 'default' }) {
  const parsed = parseRepoUrl(repoUrl);

  if (parsed.provider === 'github') {
    const publicToken = getGitHubPublicToken();
    const headers = buildGitHubHeaders({ token: publicToken });
    const metaRes = await fetch(`https://api.github.com/repos/${parsed.owner}/${parsed.repoName}`, { headers });
    const meta = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      if (metaRes.status === 404) {
        throw new Error(
          `Repository "${parsed.fullName}" was not found as a public GitHub repository (if it is private, connect it under the Connect Git Provider tab instead).`
        );
      }
      throw new Error(buildGitHubErrorMessage(metaRes, meta, 'Failed to inspect GitHub repository'));
    }
    if (meta.private) {
      throw new Error(`"${parsed.fullName}" is a private repository. Use the Connect Git Provider tab to grant access.`);
    }

    const defaultBranch = meta.default_branch || 'main';
    let branches = [defaultBranch];
    try {
      branches = await fetchRepoBranches({
        repoUrl: meta.html_url || repoUrl,
        userKey,
        defaultBranch
      });
    } catch {
      branches = [defaultBranch];
    }

    return {
      provider: 'github',
      name: meta.name || parsed.repoName,
      fullName: meta.full_name || parsed.fullName,
      owner: meta.owner?.login || parsed.owner,
      url: meta.html_url || `https://github.com/${parsed.fullName}`,
      cloneUrl: meta.clone_url || `https://github.com/${parsed.fullName}.git`,
      description: meta.description || 'Public GitHub repository.',
      language: meta.language || 'Unknown',
      defaultBranch,
      branches
    };
  }

  if (parsed.provider === 'gitlab') {
    const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
    const encodedProject = encodeURIComponent(parsed.fullName);
    const metaRes = await fetch(`${baseUrl}/api/v4/projects/${encodedProject}`);
    const meta = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      if (metaRes.status === 404 || metaRes.status === 403 || metaRes.status === 401) {
        throw new Error(
          `Repository "${parsed.fullName}" could not be accessed as a public GitLab project (if private, connect GitLab under Connect Git Provider).`
        );
      }
      throw new Error(meta.message || `Failed to inspect GitLab project (${metaRes.status}).`);
    }
    if (meta.visibility && meta.visibility !== 'public') {
      throw new Error(`"${parsed.fullName}" is not a public GitLab repository.`);
    }

    const defaultBranch = meta.default_branch || 'main';
    let branches = [defaultBranch];
    try {
      branches = await fetchRepoBranches({
        repoUrl: meta.web_url || repoUrl,
        userKey,
        defaultBranch
      });
    } catch {
      branches = [defaultBranch];
    }

    return {
      provider: 'gitlab',
      name: meta.path || meta.name || parsed.repoName,
      fullName: meta.path_with_namespace || parsed.fullName,
      owner: meta.namespace?.full_path || parsed.owner,
      url: meta.web_url || `${baseUrl}/${parsed.fullName}`,
      cloneUrl: meta.http_url_to_repo || `${baseUrl}/${parsed.fullName}.git`,
      description: meta.description || 'Public GitLab repository.',
      language: 'Unknown',
      defaultBranch,
      branches
    };
  }

  if (parsed.provider === 'bitbucket') {
    const metaRes = await fetch(`https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}`);
    const meta = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      if (metaRes.status === 404 || metaRes.status === 403 || metaRes.status === 401) {
        throw new Error(
          `Repository "${parsed.fullName}" could not be accessed as a public Bitbucket repository (if private, connect Bitbucket under Connect Git Provider).`
        );
      }
      throw new Error(meta.error?.message || `Failed to inspect Bitbucket repository (${metaRes.status}).`);
    }
    if (meta.is_private) {
      throw new Error(`"${parsed.fullName}" is a private Bitbucket repository.`);
    }

    const defaultBranch = meta.mainbranch?.name || 'main';
    let branches = [defaultBranch];
    try {
      branches = await fetchRepoBranches({
        repoUrl: meta.links?.html?.href || repoUrl,
        userKey,
        defaultBranch
      });
    } catch {
      branches = [defaultBranch];
    }

    return {
      provider: 'bitbucket',
      name: meta.slug || meta.name || parsed.repoName,
      fullName: meta.full_name || parsed.fullName,
      owner: meta.workspace?.slug || parsed.owner,
      url: meta.links?.html?.href || `https://bitbucket.org/${parsed.fullName}`,
      cloneUrl: `https://bitbucket.org/${parsed.fullName}.git`,
      description: meta.description || 'Public Bitbucket repository.',
      language: meta.language || 'Unknown',
      defaultBranch,
      branches
    };
  }

  throw new Error(`Unsupported Git provider: ${parsed.provider}`);
}

/**
 * Fetch all branch names for a GitHub, GitLab, or Bitbucket repository.
 */
export async function fetchRepoBranches({ repoUrl, userKey = 'default', defaultBranch = 'main' }) {
  const parsed = parseRepoUrl(repoUrl);
  const branches = [];

  if (parsed.provider === 'github') {
    return withShortCache(`branches:${userKey}:${parsed.fullName}`, async () => {
      const conn = getProviderConnection(userKey, 'github', { includeSecrets: true });
      let token = '';
      if (conn?.installationId) {
        try {
          token = await getGitHubInstallationToken(conn.installationId);
        } catch (err) {
          console.warn('[repoFetcher] GitHub App token unavailable for branches:', err.message);
        }
      }
      if (!token) {
        token = getGitHubPublicToken();
      }
      const headers = buildGitHubHeaders({ token });
      const ghBranches = [];

      for (let page = 1; page <= 5; page += 1) {
        const url = `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/branches?per_page=100&page=${page}`;
        const { res } = await fetchWithPublicFallback(url, headers);
        const data = await res.json().catch(() => ([]));
        if (!res.ok) {
          if (page === 1) throw new Error(buildGitHubErrorMessage(res, data, 'Failed to fetch GitHub branches'));
          break;
        }
        if (!Array.isArray(data) || data.length === 0) break;
        for (const b of data) {
          if (b?.name) ghBranches.push(b.name);
        }
        if (data.length < 100) break;
      }

      const deduped = Array.from(new Set(ghBranches.filter(Boolean)));
      if (defaultBranch && !deduped.includes(defaultBranch)) {
        deduped.unshift(defaultBranch);
      } else if (defaultBranch && deduped.includes(defaultBranch)) {
        return [defaultBranch, ...deduped.filter((b) => b !== defaultBranch)];
      }
      return deduped.length ? deduped : [defaultBranch || 'main'];
    });
  } else if (parsed.provider === 'gitlab') {
    const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
    const conn = getProviderConnection(userKey, 'gitlab', { includeSecrets: true });
    let token = conn?.accessToken || '';
    const encodedProject = encodeURIComponent(parsed.fullName);
    const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});

    for (let page = 1; page <= 5; page += 1) {
      const url = `${baseUrl}/api/v4/projects/${encodedProject}/repository/branches?per_page=100&page=${page}`;
      let res = await fetch(url, { headers: buildHeaders(token) });
      if (res.status === 401 && conn?.refreshToken) {
        const refreshed = await refreshGitLabConnectionToken(userKey, conn);
        if (refreshed) {
          token = refreshed;
          res = await fetch(url, { headers: buildHeaders(token) });
        }
      }
      const data = await res.json().catch(() => ([]));
      if (!res.ok) {
        if (page === 1) throw new Error(data.message || `Failed to fetch GitLab branches (${res.status}).`);
        break;
      }
      if (!Array.isArray(data) || data.length === 0) break;
      for (const b of data) {
        if (b?.name) branches.push(b.name);
      }
      if (data.length < 100) break;
    }
  } else if (parsed.provider === 'bitbucket') {
    const conn = getProviderConnection(userKey, 'bitbucket', { includeSecrets: true });
    let token = conn?.accessToken || '';
    const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});
    let nextUrl = `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/refs/branches?pagelen=100`;
    let pageCount = 0;

    while (nextUrl && pageCount < 5) {
      pageCount += 1;
      let res = await fetch(nextUrl, { headers: buildHeaders(token) });
      if (res.status === 401 && conn?.refreshToken) {
        const refreshed = await refreshBitbucketConnectionToken(userKey, conn);
        if (refreshed) {
          token = refreshed;
          res = await fetch(nextUrl, { headers: buildHeaders(token) });
        }
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (pageCount === 1) throw new Error(data.error?.message || `Failed to fetch Bitbucket branches (${res.status}).`);
        break;
      }
      for (const b of data.values || []) {
        if (b?.name) branches.push(b.name);
      }
      nextUrl = data.next || '';
    }
  }

  const deduped = Array.from(new Set(branches.filter(Boolean)));
  if (defaultBranch && !deduped.includes(defaultBranch)) {
    deduped.unshift(defaultBranch);
  } else if (defaultBranch && deduped.includes(defaultBranch)) {
    return [defaultBranch, ...deduped.filter((b) => b !== defaultBranch)];
  }
  return deduped.length ? deduped : [defaultBranch || 'main'];
}

/**
 * Commit one or more optimized/refactored files atomically in a single commit
 * directly to the connected Git provider repository.
 */
export async function commitFilesToRepo({
  repoUrl,
  userKey = 'default',
  branch = 'main',
  fileModifications = [],
  commitMessage
}) {
  const cleanMods = (Array.isArray(fileModifications) ? fileModifications : [])
    .filter((m) => m?.filePath && typeof m.content === 'string')
    .map((m) => ({
      filePath: String(m.filePath).replace(/^\/+/, ''),
      content: m.content
    }));

  if (cleanMods.length === 0) {
    throw new Error('At least one file with content is required to commit changes.');
  }

  const parsed = parseRepoUrl(repoUrl);
  const message = (
    commitMessage ||
    (cleanMods.length === 1
      ? `Refactor ${cleanMods[0].filePath} to resolve technical debt`
      : `Refactor ${cleanMods.length} files to resolve technical debt`)
  ).trim();

  if (parsed.provider === 'github') {
    const conn = getProviderConnection(userKey, 'github', { includeSecrets: true });
    if (!conn?.installationId) {
      throw new Error('GitHub App is not connected for this workspace. Connect GitHub in Workspaces before committing.');
    }
    const token = await getGitHubInstallationToken(conn.installationId);
    const headers = buildGitHubHeaders({ token });
    headers['Content-Type'] = 'application/json';

    const encodedBranchRef = encodeGitPathSegments(branch);
    const baseApi = `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}`;

    // 1. Resolve current branch HEAD commit & base tree SHA
    const refRes = await fetch(`${baseApi}/git/ref/heads/${encodedBranchRef}`, { headers });
    const refData = await refRes.json().catch(() => ({}));
    if (!refRes.ok || !refData?.object?.sha) {
      if (refRes.status === 403) {
        throw new Error(
          'GitHub rejected this commit (403): Ensure your GitHub App has Repository permissions -> Contents set to "Read and write", then accept the updated permissions in GitHub App settings.'
        );
      }
      throw new Error(refData.message || `Could not resolve branch "${branch}" on GitHub (${refRes.status}).`);
    }
    const parentCommitSha = refData.object.sha;

    const commitMetaRes = await fetch(`${baseApi}/git/commits/${parentCommitSha}`, { headers });
    const commitMeta = await commitMetaRes.json().catch(() => ({}));
    if (!commitMetaRes.ok || !commitMeta?.tree?.sha) {
      throw new Error(commitMeta.message || `Failed to inspect base commit tree (${commitMetaRes.status}).`);
    }
    const baseTreeSha = commitMeta.tree.sha;

    // 2. Create Git blobs for each modified file in parallel
    const treeEntries = await Promise.all(
      cleanMods.map(async (mod) => {
        const blobRes = await fetch(`${baseApi}/git/blobs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            content: Buffer.from(mod.content, 'utf8').toString('base64'),
            encoding: 'base64'
          })
        });
        const blobData = await blobRes.json().catch(() => ({}));
        if (!blobRes.ok || !blobData?.sha) {
          if (blobRes.status === 403 || /resource not accessible/i.test(blobData.message || '')) {
            throw new Error(
              'GitHub rejected this commit (403): Ensure your GitHub App has Repository permissions -> Contents set to "Read and write", then accept the updated permissions in GitHub App settings.'
            );
          }
          throw new Error(blobData.message || `Failed to stage blob for ${mod.filePath} (${blobRes.status}).`);
        }
        return {
          path: mod.filePath,
          mode: '100644',
          type: 'blob',
          sha: blobData.sha
        };
      })
    );

    // 3. Create new tree, commit, and fast-forward branch ref
    const treeRes = await fetch(`${baseApi}/git/trees`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries })
    });
    const treeData = await treeRes.json().catch(() => ({}));
    if (!treeRes.ok || !treeData?.sha) {
      throw new Error(treeData.message || `Failed to create commit tree on GitHub (${treeRes.status}).`);
    }

    const newCommitRes = await fetch(`${baseApi}/git/commits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message,
        tree: treeData.sha,
        parents: [parentCommitSha]
      })
    });
    const newCommitData = await newCommitRes.json().catch(() => ({}));
    if (!newCommitRes.ok || !newCommitData?.sha) {
      throw new Error(newCommitData.message || `Failed to create commit object on GitHub (${newCommitRes.status}).`);
    }

    const updateRefRes = await fetch(`${baseApi}/git/refs/heads/${encodedBranchRef}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ sha: newCommitData.sha })
    });
    const updateRefData = await updateRefRes.json().catch(() => ({}));
    if (!updateRefRes.ok) {
      throw new Error(updateRefData.message || `Failed to update branch "${branch}" on GitHub (${updateRefRes.status}).`);
    }

    invalidateRepoCache(parsed.owner, parsed.repoName);
    return {
      provider: 'github',
      branch,
      filePath: cleanMods[0].filePath,
      committedFiles: cleanMods.map((m) => m.filePath),
      fileCount: cleanMods.length,
      commitSha: newCommitData.sha,
      commitUrl: newCommitData.html_url || `${repoUrl.replace(/\.git$/i, '')}/commit/${newCommitData.sha}`
    };
  }

  if (parsed.provider === 'gitlab') {
    const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
    const conn = getProviderConnection(userKey, 'gitlab', { includeSecrets: true });
    let token = conn?.accessToken || '';
    if (!token) {
      throw new Error('GitLab OAuth token is unavailable. Reconnect GitLab in Workspaces before committing.');
    }
    const encodedProject = encodeURIComponent(parsed.fullName);
    const commitUrl = `${baseUrl}/api/v4/projects/${encodedProject}/repository/commits`;

    const doCommit = async (tok, action = 'update') =>
      fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tok}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          branch,
          commit_message: message,
          actions: cleanMods.map((m) => ({
            action,
            file_path: m.filePath,
            content: m.content
          }))
        })
      });

    let res = await doCommit(token, 'update');
    if (res.status === 401 && conn?.refreshToken) {
      const refreshed = await refreshGitLabConnectionToken(userKey, conn);
      if (refreshed) {
        token = refreshed;
        res = await doCommit(token, 'update');
      }
    }
    if (res.status === 400) {
      const errJson = await res.json().catch(() => ({}));
      if (/doesn't exist/i.test(errJson.message || '')) {
        res = await doCommit(token, 'create');
      } else {
        throw new Error(errJson.message || 'GitLab rejected the commit (ensure write_repository scope is granted if needed).');
      }
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || `Failed to commit to GitLab (${res.status}).`);
    }
    return {
      provider: 'gitlab',
      branch,
      filePath: cleanMods[0].filePath,
      committedFiles: cleanMods.map((m) => m.filePath),
      fileCount: cleanMods.length,
      commitSha: data.id || '',
      commitUrl: data.web_url || `${repoUrl}/-/commit/${data.id || ''}`
    };
  }

  if (parsed.provider === 'bitbucket') {
    const conn = getProviderConnection(userKey, 'bitbucket', { includeSecrets: true });
    let token = conn?.accessToken || '';
    if (!token) {
      throw new Error('Bitbucket OAuth token is unavailable. Reconnect Bitbucket in Workspaces before committing.');
    }
    const srcUrl = `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/src`;
    const sendCommit = async (tok) => {
      const form = new FormData();
      form.append('branch', branch);
      form.append('message', message);
      for (const mod of cleanMods) {
        form.append(mod.filePath, new Blob([mod.content], { type: 'text/plain' }), path.basename(mod.filePath));
      }
      return fetch(srcUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` },
        body: form
      });
    };

    let res = await sendCommit(token);
    if (res.status === 401 && conn?.refreshToken) {
      const refreshed = await refreshBitbucketConnectionToken(userKey, conn);
      if (refreshed) {
        token = refreshed;
        res = await sendCommit(token);
      }
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Failed to commit to Bitbucket (${res.status}).`);
    }
    return {
      provider: 'bitbucket',
      branch,
      filePath: cleanMods[0].filePath,
      committedFiles: cleanMods.map((m) => m.filePath),
      fileCount: cleanMods.length,
      commitSha: '',
      commitUrl: `${repoUrl}/commits/branch/${encodeURIComponent(branch)}`
    };
  }

  throw new Error(`Unsupported Git provider: ${parsed.provider}`);
}

/**
 * Commit a single optimized/refactored file to the connected Git provider repository.
 */
export async function commitFileToRepo({
  repoUrl,
  userKey = 'default',
  branch = 'main',
  filePath,
  content,
  commitMessage
}) {
  return commitFilesToRepo({
    repoUrl,
    userKey,
    branch,
    fileModifications: [{ filePath, content }],
    commitMessage
  });
}

function summarizePrDescription(rawBody = '') {
  const cleaned = String(rawBody || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!cleaned) return 'No description provided in pull request.';
  const firstLine = cleaned
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .find(Boolean);
  const text = firstLine || cleaned;
  return text.length > 180 ? `${text.slice(0, 177)}...` : text;
}

/**
 * Fetch pull requests / merge requests associated with a branch on GitHub, GitLab, or Bitbucket.
 */
export async function fetchRepoPullRequests({ repoUrl, userKey = 'default', branch = '' }) {
  const parsed = parseRepoUrl(repoUrl);
  const targetBranch = String(branch || '').trim();
  const pullRequests = [];

  if (parsed.provider === 'github') {
    const allRepoPrs = await withShortCache(`prs:${userKey}:${parsed.fullName}`, async () => {
      const conn = getProviderConnection(userKey, 'github', { includeSecrets: true });
      let token = '';
      if (conn?.installationId) {
        try {
          token = await getGitHubInstallationToken(conn.installationId);
        } catch (err) {
          console.warn('[repoFetcher] GitHub App token unavailable for PRs:', err.message);
        }
      }
      if (!token) {
        token = getGitHubPublicToken();
      }
      const headers = buildGitHubHeaders({ token });

      const { res } = await fetchWithPublicFallback(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/pulls?state=all&per_page=100`,
        headers
      );
      const data = await res.json().catch(() => ([]));
      if (!res.ok) {
        throw new Error(buildGitHubErrorMessage(res, data, 'Failed to fetch GitHub pull requests'));
      }
      return Array.isArray(data) ? data : [];
    });

    for (const pr of allRepoPrs) {
      const baseRef = pr.base?.ref || '';
      const headRef = pr.head?.ref || '';
      if (targetBranch && baseRef !== targetBranch && headRef !== targetBranch) continue;
      pullRequests.push({
        number: String(pr.number),
        title: pr.title || `Pull Request #${pr.number}`,
        shortDescription: summarizePrDescription(pr.body),
        fullDescription: pr.body || '',
        state: pr.merged_at ? 'merged' : pr.state || 'open',
        author: pr.user?.login || 'unknown',
        headBranch: headRef,
        baseBranch: baseRef,
        htmlUrl: pr.html_url || '',
        updatedAt: pr.updated_at || pr.created_at || ''
      });
    }
  } else if (parsed.provider === 'gitlab') {
    const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
    const conn = getProviderConnection(userKey, 'gitlab', { includeSecrets: true });
    let token = conn?.accessToken || '';
    const encodedProject = encodeURIComponent(parsed.fullName);
    const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});
    const url = `${baseUrl}/api/v4/projects/${encodedProject}/merge_requests?state=all&per_page=100`;

    let res = await fetch(url, { headers: buildHeaders(token) });
    if (res.status === 401 && conn?.refreshToken) {
      const refreshed = await refreshGitLabConnectionToken(userKey, conn);
      if (refreshed) {
        token = refreshed;
        res = await fetch(url, { headers: buildHeaders(token) });
      }
    }
    const data = await res.json().catch(() => ([]));
    if (!res.ok) {
      throw new Error(data.message || `Failed to fetch GitLab merge requests (${res.status}).`);
    }
    for (const mr of Array.isArray(data) ? data : []) {
      const baseRef = mr.target_branch || '';
      const headRef = mr.source_branch || '';
      if (targetBranch && baseRef !== targetBranch && headRef !== targetBranch) continue;
      pullRequests.push({
        number: String(mr.iid),
        title: mr.title || `Merge Request !${mr.iid}`,
        shortDescription: summarizePrDescription(mr.description),
        fullDescription: mr.description || '',
        state: mr.state === 'opened' ? 'open' : mr.state || 'open',
        author: mr.author?.username || mr.author?.name || 'unknown',
        headBranch: headRef,
        baseBranch: baseRef,
        htmlUrl: mr.web_url || '',
        updatedAt: mr.updated_at || mr.created_at || ''
      });
    }
  } else if (parsed.provider === 'bitbucket') {
    const conn = getProviderConnection(userKey, 'bitbucket', { includeSecrets: true });
    let token = conn?.accessToken || '';
    const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});
    const url = `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/pullrequests?state=OPEN&state=MERGED&state=DECLINED&pagelen=50`;

    let res = await fetch(url, { headers: buildHeaders(token) });
    if (res.status === 401 && conn?.refreshToken) {
      const refreshed = await refreshBitbucketConnectionToken(userKey, conn);
      if (refreshed) {
        token = refreshed;
        res = await fetch(url, { headers: buildHeaders(token) });
      }
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || `Failed to fetch Bitbucket pull requests (${res.status}).`);
    }
    for (const pr of Array.isArray(data.values) ? data.values : []) {
      const baseRef = pr.destination?.branch?.name || '';
      const headRef = pr.source?.branch?.name || '';
      if (targetBranch && baseRef !== targetBranch && headRef !== targetBranch) continue;
      pullRequests.push({
        number: String(pr.id),
        title: pr.title || `Pull Request #${pr.id}`,
        shortDescription: summarizePrDescription(pr.description),
        fullDescription: pr.description || '',
        state: String(pr.state || 'OPEN').toLowerCase(),
        author: pr.author?.nickname || pr.author?.display_name || 'unknown',
        headBranch: headRef,
        baseBranch: baseRef,
        htmlUrl: pr.links?.html?.href || '',
        updatedAt: pr.updated_on || pr.created_on || ''
      });
    }
  }

  return pullRequests;
}

/**
 * Fetch metadata, changed file paths/patches, and source files for a specific Pull Request
 * alongside sibling repo files so Stage 2 caller contracts remain complete.
 */
export async function fetchPullRequestDetailsAndFiles({
  repoUrl,
  userKey = 'default',
  prNumber,
  branch = 'main',
  rootDir = '/'
}) {
  const parsed = parseRepoUrl(repoUrl);
  let prMeta = {
    number: String(prNumber),
    title: `Pull Request #${prNumber}`,
    fullDescription: '',
    headBranch: branch,
    baseBranch: branch,
    author: 'unknown',
    htmlUrl: ''
  };
  const changedPaths = [];
  const allChangedRawPaths = [];
  const patchByPath = new Map();
  const prFiles = [];
  let commitMessages = [];

  if (parsed.provider === 'github') {
    const conn = getProviderConnection(userKey, 'github', { includeSecrets: true });
    let token = '';
    if (conn?.installationId) {
      try {
        token = await getGitHubInstallationToken(conn.installationId);
      } catch (err) {
        console.warn('[repoFetcher] GitHub App token unavailable for PR details:', err.message);
      }
    }
    if (!token) {
      token = getGitHubPublicToken();
    }
    const headers = buildGitHubHeaders({ token });

    const [metaResult, filesResult, commitsResult] = await Promise.all([
      fetchWithPublicFallback(`https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/pulls/${prNumber}`, headers),
      fetchWithPublicFallback(`https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/pulls/${prNumber}/files?per_page=100`, headers),
      fetchWithPublicFallback(`https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/pulls/${prNumber}/commits?per_page=15`, headers)
    ]);
    const metaRes = metaResult.res;
    const filesRes = filesResult.res;
    const commitsRes = commitsResult.res;
    const usedPublicFallback = metaResult.usedPublicFallback || filesResult.usedPublicFallback;

    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      throw new Error(buildGitHubErrorMessage(metaRes, metaJson, `Failed to read GitHub PR #${prNumber}`));
    }
    const commitsJson = commitsRes.ok ? await commitsRes.json().catch(() => ([])) : [];
    if (Array.isArray(commitsJson)) {
      commitMessages = commitsJson
        .map((c) => String(c?.commit?.message || '').split('\n')[0].trim())
        .filter(Boolean)
        .slice(0, 10);
    }
    prMeta = {
      number: String(metaJson.number || prNumber),
      title: metaJson.title || prMeta.title,
      fullDescription: metaJson.body || '',
      headBranch: metaJson.head?.ref || branch,
      baseBranch: metaJson.base?.ref || branch,
      headSha: metaJson.head?.sha || '',
      author: metaJson.user?.login || 'unknown',
      htmlUrl: metaJson.html_url || '',
      commitMessages
    };

    const filesJson = await filesRes.json().catch(() => ([]));
    const rawHeaders = buildGitHubHeaders({ token, accept: 'application/vnd.github.raw+json' });
    const refForFiles = prMeta.headSha || prMeta.headBranch || branch;

    for (const item of Array.isArray(filesJson) ? filesJson : []) {
      if (item?.filename) {
        allChangedRawPaths.push({ path: item.filename, status: item.status || 'modified' });
      }
    }

    const candidateEntries = (Array.isArray(filesJson) ? filesJson : [])
      .filter((f) => f.status !== 'removed' && isSourceCandidate(f.filename, 0))
      .slice(0, 20);

    for (const f of candidateEntries) {
      changedPaths.push(f.filename);
      if (f.patch) patchByPath.set(f.filename, f.patch);
    }

    const loadedPrFiles = await fetchInBatches(candidateEntries, async (item) => {
      if (usedPublicFallback || !conn?.installationId) {
        const rawFile = await fetchGitHubRawFile({
          owner: parsed.owner,
          repoName: parsed.repoName,
          ref: refForFiles,
          filePath: item.filename
        });
        if (rawFile) return { ...rawFile, isPrChanged: true };
      }

      const encoded = encodeGitPathSegments(item.filename);
      let { res: fileRes } = await fetchWithPublicFallback(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/contents/${encoded}?ref=${encodeURIComponent(refForFiles)}`,
        rawHeaders
      );
      if (!fileRes.ok && prMeta.baseBranch && refForFiles !== prMeta.baseBranch) {
        ({ res: fileRes } = await fetchWithPublicFallback(
          `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/contents/${encoded}?ref=${encodeURIComponent(prMeta.baseBranch)}`,
          rawHeaders
        ));
      }
      if (!fileRes.ok) return null;
      const content = await fileRes.text();
      if (!content || content.includes('\u0000') || Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) return null;
      return { path: item.filename, content, size: Buffer.byteLength(content, 'utf8'), isPrChanged: true };
    });
    prFiles.push(...loadedPrFiles);
  } else if (parsed.provider === 'gitlab') {
    const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
    const conn = getProviderConnection(userKey, 'gitlab', { includeSecrets: true });
    let token = conn?.accessToken || '';
    const encodedProject = encodeURIComponent(parsed.fullName);
    const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});
    const changesUrl = `${baseUrl}/api/v4/projects/${encodedProject}/merge_requests/${prNumber}/changes`;

    let res = await fetch(changesUrl, { headers: buildHeaders(token) });
    if (res.status === 401 && conn?.refreshToken) {
      const refreshed = await refreshGitLabConnectionToken(userKey, conn);
      if (refreshed) {
        token = refreshed;
        res = await fetch(changesUrl, { headers: buildHeaders(token) });
      }
    }
    const mrJson = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(mrJson.message || `Failed to read GitLab MR !${prNumber} (${res.status}).`);
    }
    prMeta = {
      number: String(mrJson.iid || prNumber),
      title: mrJson.title || prMeta.title,
      fullDescription: mrJson.description || '',
      headBranch: mrJson.source_branch || branch,
      baseBranch: mrJson.target_branch || branch,
      author: mrJson.author?.username || 'unknown',
      htmlUrl: mrJson.web_url || ''
    };
    for (const item of Array.isArray(mrJson.changes) ? mrJson.changes : []) {
      const p = item?.new_path || item?.old_path;
      if (p) {
        allChangedRawPaths.push({
          path: p,
          status: item.deleted_file ? 'removed' : item.new_file ? 'added' : 'modified'
        });
      }
    }
    const changes = (Array.isArray(mrJson.changes) ? mrJson.changes : [])
      .filter((c) => !c.deleted_file && isSourceCandidate(c.new_path, 0))
      .slice(0, 20);
    for (const c of changes) {
      changedPaths.push(c.new_path);
      if (c.diff) patchByPath.set(c.new_path, c.diff);
    }
    const refForFiles = prMeta.headBranch || prMeta.baseBranch || branch;
    const loadedPrFiles = await fetchInBatches(changes, async (c) => {
      const rawUrl = `${baseUrl}/api/v4/projects/${encodedProject}/repository/files/${encodeURIComponent(c.new_path)}/raw?ref=${encodeURIComponent(refForFiles)}`;
      const fileRes = await fetch(rawUrl, { headers: buildHeaders(token) });
      if (!fileRes.ok) return null;
      const content = await fileRes.text();
      if (!content || content.includes('\u0000') || Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) return null;
      return { path: c.new_path, content, size: Buffer.byteLength(content, 'utf8'), isPrChanged: true };
    });
    prFiles.push(...loadedPrFiles);
  } else if (parsed.provider === 'bitbucket') {
    const conn = getProviderConnection(userKey, 'bitbucket', { includeSecrets: true });
    let token = conn?.accessToken || '';
    const buildHeaders = (tok) => (tok ? { Authorization: `Bearer ${tok}` } : {});
    const metaUrl = `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/pullrequests/${prNumber}`;
    let metaRes = await fetch(metaUrl, { headers: buildHeaders(token) });
    if (metaRes.status === 401 && conn?.refreshToken) {
      const refreshed = await refreshBitbucketConnectionToken(userKey, conn);
      if (refreshed) {
        token = refreshed;
        metaRes = await fetch(metaUrl, { headers: buildHeaders(token) });
      }
    }
    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      throw new Error(metaJson.error?.message || `Failed to read Bitbucket PR #${prNumber} (${metaRes.status}).`);
    }
    prMeta = {
      number: String(metaJson.id || prNumber),
      title: metaJson.title || prMeta.title,
      fullDescription: metaJson.description || '',
      headBranch: metaJson.source?.branch?.name || branch,
      baseBranch: metaJson.destination?.branch?.name || branch,
      author: metaJson.author?.nickname || metaJson.author?.display_name || 'unknown',
      htmlUrl: metaJson.links?.html?.href || ''
    };
    const statUrl = `${metaUrl}/diffstat`;
    const statRes = await fetch(statUrl, { headers: buildHeaders(token) });
    const statJson = await statRes.json().catch(() => ({}));
    for (const item of Array.isArray(statJson.values) ? statJson.values : []) {
      const p = item?.new?.path || item?.old?.path;
      if (p) allChangedRawPaths.push({ path: p, status: item.status || 'modified' });
    }
    const diffItems = (Array.isArray(statJson.values) ? statJson.values : [])
      .filter((v) => v.status !== 'removed' && isSourceCandidate(v.new?.path, 0))
      .slice(0, 20);
    for (const v of diffItems) {
      if (v.new?.path) changedPaths.push(v.new.path);
    }
    const refForFiles = prMeta.headBranch || prMeta.baseBranch || branch;
    const loadedPrFiles = await fetchInBatches(diffItems, async (v) => {
      const fp = v.new?.path;
      if (!fp) return null;
      const encoded = encodeGitPathSegments(fp);
      const rawUrl = `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/src/${encodeURIComponent(refForFiles)}/${encoded}`;
      const fileRes = await fetch(rawUrl, { headers: buildHeaders(token) });
      if (!fileRes.ok) return null;
      const content = await fileRes.text();
      if (!content || content.includes('\u0000') || Buffer.byteLength(content, 'utf8') > MAX_FILE_BYTES) return null;
      return { path: fp, content, size: Buffer.byteLength(content, 'utf8'), isPrChanged: true };
    });
    prFiles.push(...loadedPrFiles);
  }

  // Fetch sibling repo files strictly as read-only contract context (Stage 2 caller mapping)
  let repoFetched = { fullName: parsed.fullName, branch: branch || prMeta.baseBranch || 'main', files: [] };
  try {
    repoFetched = await fetchRepoSourceFiles({
      repoUrl,
      branch: prMeta.headBranch || branch || prMeta.baseBranch || 'main',
      userKey,
      maxFiles: 35,
      rootDir
    });
  } catch {
    try {
      repoFetched = await fetchRepoSourceFiles({
        repoUrl,
        branch: prMeta.baseBranch || branch || 'main',
        userKey,
        maxFiles: 35,
        rootDir
      });
    } catch {
      // Proceed with PR files alone if sibling context fetch is unavailable (e.g. cross-fork PR)
    }
  }

  const contextByPath = new Map();
  for (const rf of repoFetched.files || []) {
    contextByPath.set(rf.path, { ...rf, isPrChanged: changedPaths.includes(rf.path) });
  }
  const prFilesOnly = [];
  for (const pf of prFiles) {
    if (!pf?.path) continue;
    const prEntry = { ...pf, isPrChanged: true };
    contextByPath.set(pf.path, prEntry);
    prFilesOnly.push(prEntry);
  }

  return {
    pr: {
      ...prMeta,
      allChangedRawPaths,
      changedFilesTotalCount: allChangedRawPaths.length
    },
    changedFilePaths: changedPaths,
    patchByPath,
    fetched: {
      ...repoFetched,
      files: prFilesOnly,
      contextFiles: Array.from(contextByPath.values())
    }
  };
}

/**
 * Create a live Pull Request / Merge Request on GitHub, GitLab, or Bitbucket,
 * creating a clean branch and committing any applied refactored files first.
 */
export async function createRepoPullRequest({
  repoUrl,
  userKey = 'default',
  targetBranch = 'main',
  sourceBranch = '',
  title,
  description = '',
  fileModifications = []
}) {
  const parsed = parseRepoUrl(repoUrl);
  const prTitle = (title || `RefactorPilot: Technical Debt Fixes`).trim();
  const prBody = (description || 'Created from RefactorPilot Pull Request Debt Review.').trim();
  const hasModifications = Array.isArray(fileModifications) && fileModifications.length > 0;

  if (!hasModifications && (!sourceBranch || sourceBranch === targetBranch)) {
    throw new Error(
      `No optimized changes were applied and source branch equals target branch "${targetBranch}". Click "Apply changes" on at least one diff (or select a PR with an unmerged source branch) before making a Pull Request.`
    );
  }

  if (parsed.provider === 'github') {
    const conn = getProviderConnection(userKey, 'github', { includeSecrets: true });
    if (!conn?.installationId) {
      throw new Error('GitHub App is not connected for this workspace. Connect GitHub in Workspaces first.');
    }
    const token = await getGitHubInstallationToken(conn.installationId);
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'AI-Technical-Debt-Inspector',
      'X-GitHub-Api-Version': '2022-11-28'
    };

    let headBranch = sourceBranch;
    let commitCount = 0;

    if (hasModifications) {
      const refRes = await fetch(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
        { headers }
      );
      const refJson = await refRes.json().catch(() => ({}));
      const baseSha = refJson?.object?.sha;
      if (!refRes.ok || !baseSha) {
        throw new Error(refJson.message || `Could not resolve target branch "${targetBranch}" SHA on GitHub.`);
      }

      headBranch = `refactor-pilot/fix-${Date.now()}`;
      const createBranchRes = await fetch(
        `https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/git/refs`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ ref: `refs/heads/${headBranch}`, sha: baseSha })
        }
      );
      const branchErr = await createBranchRes.json().catch(() => ({}));
      if (!createBranchRes.ok) {
        if (createBranchRes.status === 403) {
          throw new Error(
            'GitHub rejected branch creation (403): Ensure GitHub App Repository permissions have Contents: "Read and write" and Pull requests: "Read and write", then accept updated permissions on GitHub.'
          );
        }
        throw new Error(branchErr.message || `Failed to create PR branch on GitHub (${createBranchRes.status}).`);
      }

      for (const mod of fileModifications) {
        const cleanPath = String(mod.filePath || '').replace(/^\/+/, '');
        if (!cleanPath || typeof mod.content !== 'string') continue;
        await commitFileToRepo({
          repoUrl,
          userKey,
          branch: headBranch,
          filePath: cleanPath,
          content: mod.content,
          commitMessage: `${prTitle} (${cleanPath})`
        });
        commitCount += 1;
      }
    }

    const prRes = await fetch(`https://api.github.com/repos/${parsed.owner}/${parsed.repoName}/pulls`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: prTitle,
        body: prBody,
        head: headBranch,
        base: targetBranch
      })
    });
    const prData = await prRes.json().catch(() => ({}));
    if (!prRes.ok) {
      if (prRes.status === 403) {
        throw new Error(
          'GitHub rejected Pull Request creation (403): Ensure your GitHub App has Repository permissions -> Pull requests: "Read and write" enabled.'
        );
      }
      throw new Error(prData.errors?.[0]?.message || prData.message || `Failed to create Pull Request on GitHub (${prRes.status}).`);
    }

    invalidateRepoCache(parsed.owner, parsed.repoName);
    return {
      provider: 'github',
      prNumber: String(prData.number || ''),
      prUrl: prData.html_url || '',
      headBranch,
      baseBranch: targetBranch,
      commitCount
    };
  }

  if (parsed.provider === 'gitlab') {
    const baseUrl = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
    const conn = getProviderConnection(userKey, 'gitlab', { includeSecrets: true });
    let token = conn?.accessToken || '';
    if (!token) throw new Error('GitLab OAuth token is unavailable.');
    const encodedProject = encodeURIComponent(parsed.fullName);

    let headBranch = sourceBranch;
    let commitCount = 0;

    if (hasModifications) {
      headBranch = `refactor-pilot/fix-${Date.now()}`;
      const actions = fileModifications
        .filter((m) => m.filePath && typeof m.content === 'string')
        .map((m) => ({
          action: 'update',
          file_path: String(m.filePath).replace(/^\/+/, ''),
          content: m.content
        }));

      let cRes = await fetch(`${baseUrl}/api/v4/projects/${encodedProject}/repository/commits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch: headBranch, start_branch: targetBranch, commit_message: prTitle, actions })
      });
      if (cRes.status === 401 && conn?.refreshToken) {
        const refreshed = await refreshGitLabConnectionToken(userKey, conn);
        if (refreshed) {
          token = refreshed;
          cRes = await fetch(`${baseUrl}/api/v4/projects/${encodedProject}/repository/commits`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ branch: headBranch, start_branch: targetBranch, commit_message: prTitle, actions })
          });
        }
      }
      const cJson = await cRes.json().catch(() => ({}));
      if (!cRes.ok) {
        throw new Error(cJson.message || `Failed to commit branch on GitLab (${cRes.status}).`);
      }
      commitCount = actions.length;
    }

    const mrRes = await fetch(`${baseUrl}/api/v4/projects/${encodedProject}/merge_requests`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_branch: headBranch,
        target_branch: targetBranch,
        title: prTitle,
        description: prBody
      })
    });
    const mrData = await mrRes.json().catch(() => ({}));
    if (!mrRes.ok) {
      throw new Error(mrData.message?.[0] || mrData.message || `Failed to create Merge Request on GitLab (${mrRes.status}).`);
    }

    return {
      provider: 'gitlab',
      prNumber: String(mrData.iid || ''),
      prUrl: mrData.web_url || '',
      headBranch,
      baseBranch: targetBranch,
      commitCount
    };
  }

  if (parsed.provider === 'bitbucket') {
    const conn = getProviderConnection(userKey, 'bitbucket', { includeSecrets: true });
    let token = conn?.accessToken || '';
    if (!token) throw new Error('Bitbucket OAuth token is unavailable.');

    let headBranch = sourceBranch;
    let commitCount = 0;

    if (hasModifications) {
      // Bitbucket branch creation via refs/branches from targetBranch hash
      const targetBranchRes = await fetch(
        `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/refs/branches/${encodeURIComponent(targetBranch)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (targetBranchRes.status === 401 && conn?.refreshToken) {
        const refreshed = await refreshBitbucketConnectionToken(userKey, conn);
        if (refreshed) token = refreshed;
      }
      const tbJson = await targetBranchRes.json().catch(() => ({}));
      const targetHash = tbJson?.target?.hash;
      if (!targetHash) {
        throw new Error(`Could not resolve target branch "${targetBranch}" commit hash on Bitbucket.`);
      }

      headBranch = `refactor-pilot-fix-${Date.now()}`;
      const createBrRes = await fetch(
        `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/refs/branches`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: headBranch, target: { hash: targetHash } })
        }
      );
      if (!createBrRes.ok) {
        const brErr = await createBrRes.json().catch(() => ({}));
        throw new Error(brErr.error?.message || `Failed to create PR branch on Bitbucket (${createBrRes.status}).`);
      }

      for (const mod of fileModifications) {
        const cleanPath = String(mod.filePath || '').replace(/^\/+/, '');
        if (!cleanPath || typeof mod.content !== 'string') continue;
        await commitFileToRepo({
          repoUrl,
          userKey,
          branch: headBranch,
          filePath: cleanPath,
          content: mod.content,
          commitMessage: `${prTitle} (${cleanPath})`
        });
        commitCount += 1;
      }
    }

    const prRes = await fetch(
      `https://api.bitbucket.org/2.0/repositories/${parsed.owner}/${parsed.repoName}/pullrequests`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: prTitle,
          description: prBody,
          source: { branch: { name: headBranch } },
          destination: { branch: { name: targetBranch } }
        })
      }
    );
    const prData = await prRes.json().catch(() => ({}));
    if (!prRes.ok) {
      throw new Error(prData.error?.message || `Failed to create Pull Request on Bitbucket (${prRes.status}).`);
    }

    return {
      provider: 'bitbucket',
      prNumber: String(prData.id || ''),
      prUrl: prData.links?.html?.href || '',
      headBranch,
      baseBranch: targetBranch,
      commitCount
    };
  }

  throw new Error(`Unsupported Git provider: ${parsed.provider}`);
}
