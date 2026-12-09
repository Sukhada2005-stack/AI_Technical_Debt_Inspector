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

function encodeGitPathSegments(filePath) {
  return filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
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

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'AI-Technical-Debt-Inspector',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };

  let resolvedBranch = branch || 'main';
  let treeUrl = `https://api.github.com/repos/${owner}/${repoName}/git/trees/${encodeURIComponent(resolvedBranch)}?recursive=1`;
  let treeRes = await fetch(treeUrl, { headers });

  if (treeRes.status === 404) {
    const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repoName}`, { headers });
    if (repoRes.ok) {
      const repoMeta = await repoRes.json();
      if (repoMeta.default_branch && repoMeta.default_branch !== resolvedBranch) {
        resolvedBranch = repoMeta.default_branch;
        treeUrl = `https://api.github.com/repos/${owner}/${repoName}/git/trees/${encodeURIComponent(resolvedBranch)}?recursive=1`;
        treeRes = await fetch(treeUrl, { headers });
      }
    }
  }

  const treeJson = await treeRes.json().catch(() => ({}));
  if (!treeRes.ok) {
    throw new Error(treeJson.message || `Failed to read GitHub repository tree (${treeRes.status}).`);
  }

  const blobs = (treeJson.tree || [])
    .filter((item) => item.type === 'blob')
    .map((item) => ({ path: item.path, size: item.size || 0 }));

  const targets = selectTargetFiles(blobs, { maxFiles, rootDir });

  const rawHeaders = {
    ...headers,
    Accept: 'application/vnd.github.raw+json'
  };

  const files = await fetchInBatches(targets, async (item) => {
    const encoded = encodeGitPathSegments(item.path);
    const url = `https://api.github.com/repos/${owner}/${repoName}/contents/${encoded}?ref=${encodeURIComponent(resolvedBranch)}`;
    const res = await fetch(url, { headers: rawHeaders });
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
