import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcryptjs from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import {
  findUserByEmail,
  createUser,
  findOrCreateGoogleUser,
  updateUserPasswordAndProfile,
  getAllUsers,
  saveGitHubConnection,
  getGitHubConnection,
  deleteGitHubConnection,
  saveProviderConnection,
  getProviderConnection,
  getAllProviderConnections,
  deleteProviderConnection,
  getProviderRepositories,
  updateRepositoryConfig,
  updateRepositoryBranches,
  saveRepositoryReview,
  getRepositoryReview,
  savePullRequestReview,
  getPullRequestReview,
  getRepositoryReviewsForRepo,
  getPullRequestReviewsForRepo,
  getReviewHistory,
  savePublicRepository,
  getPublicRepositoryByKey,
  updatePublicRepositoryBranches,
  getArchivedPublicRepositories,
  deletePublicRepositoryAndReviews
} from './db.js';
import * as scanner from './scanner.js';
import * as agent from './agent.js';
import {
  fetchRepoSourceFiles,
  fetchRepoBranches,
  fetchPublicRepoMetadata,
  commitFileToRepo,
  commitFilesToRepo,
  fetchRepoPullRequests,
  fetchPullRequestDetailsAndFiles,
  createRepoPullRequest
} from './repoFetcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env reliably regardless of the current working directory
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const PORT = process.env.PORT || 5001;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:3000';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || `http://localhost:${PORT}/auth/google/callback`;
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);

const GITHUB_APP_SLUG = process.env.GITHUB_APP_SLUG || '';
const GITHUB_APP_ID = process.env.GITHUB_APP_ID || '';
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const GITHUB_CALLBACK_URL = process.env.GITHUB_CALLBACK_URL || `http://localhost:${PORT}/api/github/callback`;

const GITLAB_BASE_URL = (process.env.GITLAB_BASE_URL || 'https://gitlab.com').replace(/\/+$/, '');
const GITLAB_CLIENT_ID = process.env.GITLAB_CLIENT_ID || '';
const GITLAB_CLIENT_SECRET = process.env.GITLAB_CLIENT_SECRET || '';
const GITLAB_CALLBACK_URL = process.env.GITLAB_CALLBACK_URL || `http://localhost:${PORT}/api/gitlab/callback`;

const BITBUCKET_CLIENT_ID = process.env.BITBUCKET_CLIENT_ID || '';
const BITBUCKET_CLIENT_SECRET = process.env.BITBUCKET_CLIENT_SECRET || '';
const BITBUCKET_CALLBACK_URL = process.env.BITBUCKET_CALLBACK_URL || `http://localhost:${PORT}/api/bitbucket/callback`;

function isGitLabConfigured() {
  return Boolean(
    GITLAB_CLIENT_ID &&
    GITLAB_CLIENT_SECRET &&
    !GITLAB_CLIENT_ID.includes('your-gitlab-client-id') &&
    !GITLAB_CLIENT_SECRET.includes('your-gitlab-client-secret')
  );
}

function isBitbucketConfigured() {
  return Boolean(
    BITBUCKET_CLIENT_ID &&
    BITBUCKET_CLIENT_SECRET &&
    !BITBUCKET_CLIENT_ID.includes('your-bitbucket-client-id') &&
    !BITBUCKET_CLIENT_SECRET.includes('your-bitbucket-client-secret')
  );
}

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

function isGitHubAppConfigured() {
  return Boolean(
    GITHUB_APP_SLUG &&
    GITHUB_APP_ID &&
    !GITHUB_APP_SLUG.includes('your-github-app-slug') &&
    !GITHUB_APP_ID.includes('your-github-app-id') &&
    getGitHubPrivateKey()
  );
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input));
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function createGitHubAppJwt() {
  const privateKey = getGitHubPrivateKey();
  if (!privateKey || !GITHUB_APP_ID) {
    throw new Error('GitHub App credentials (GITHUB_APP_ID / GITHUB_PRIVATE_KEY) are missing.');
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode({ alg: 'RS256', typ: 'JWT' });
  const payload = base64UrlEncode({ iat: now - 60, exp: now + 540, iss: String(GITHUB_APP_ID) });
  const unsigned = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  return `${unsigned}.${signature}`;
}

async function githubApiRequest(endpoint, { method = 'GET', token, body } = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AI-Technical-Debt-Inspector',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `GitHub API error (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function fetchInstallationSnapshot(installationId) {
  const appJwt = createGitHubAppJwt();
  const [installation, tokenData] = await Promise.all([
    githubApiRequest(`/app/installations/${installationId}`, {
      token: appJwt
    }),
    githubApiRequest(`/app/installations/${installationId}/access_tokens`, {
      method: 'POST',
      token: appJwt
    })
  ]);

  const allRepos = [];
  let repositorySelection = installation.repository_selection || 'all';
  for (let page = 1; page <= 5; page += 1) {
    const pageData = await githubApiRequest(`/installation/repositories?per_page=100&page=${page}`, {
      token: tokenData.token
    });
    if (pageData.repository_selection) {
      repositorySelection = pageData.repository_selection;
    }
    const items = Array.isArray(pageData.repositories) ? pageData.repositories : [];
    allRepos.push(...items);
    if (items.length < 100) break;
  }

  const mappedRepos = allRepos.map((r) => ({
    id: String(r.id),
    name: r.name,
    fullName: r.full_name,
    owner: r.owner?.login || '',
    url: r.html_url,
    cloneUrl: r.clone_url,
    description: r.description || 'No repository description provided.',
    isPrivate: Boolean(r.private),
    language: r.language || 'Unknown',
    defaultBranch: r.default_branch || 'main',
    branches: [r.default_branch || 'main'],
    updatedAt: r.updated_at || '',
    isConnected: true,
    grantedInScope: true
  }));

  return {
    installationId: String(installation.id || installationId),
    accountLogin: installation.account?.login || '',
    accountType: installation.account?.type || 'User',
    accountAvatarUrl: installation.account?.avatar_url || '',
    htmlUrl: installation.html_url || `https://github.com/settings/installations/${installationId}`,
    repositorySelection,
    repos: mappedRepos
  };
}

function isGoogleOAuthConfigured() {
  return Boolean(
    GOOGLE_CLIENT_ID &&
    GOOGLE_CLIENT_SECRET &&
    !GOOGLE_CLIENT_ID.includes('your-client-id') &&
    !GOOGLE_CLIENT_SECRET.includes('your-client-secret')
  );
}

function formatUserResponse(user) {
  return {
    id: user.id,
    firstName: user.first_name,
    lastName: user.last_name,
    email: user.email,
    dob: user.dob || '',
    authProvider: user.auth_provider || 'local'
  };
}

app.use(cors({
  origin: ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:5173'],
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// In-memory scans store
const scans = new Map();

// Sample benchmark projects for immediate testing
const DEMO_PROJECTS = [
  {
    id: 'demo-monolith-auth',
    name: 'Legacy Express & Postgres Auth Monolith',
    repoUrl: 'https://github.com/acube-ai/legacy-auth-service',
    description: '500-line routes.js with embedded SQL queries, duplicate DB clients, and hardcoded JWT secrets.',
    branch: 'main',
    sampleCode: `// routes/auth.js (Original Legacy Debt Code)
const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// Duplicate pool initialization (Debt: DRY violation)
const pool = new Pool({
  host: 'localhost',
  user: 'postgres',
  password: 'super_secret_db_password_123', // Hardcoded secret! (Debt: Security Guard)
  database: 'production_users'
});

// God Route: Registration, Profile, Token creation & Alert all in 1 function!
router.post('/register', async (req, res) => {
  const { username, email, password, role } = req.body;
  
  if (!username || !email || !password) {
    return res.status(400).json({ error: 'Missing credentials' });
  }

  // SQL Injection vulnerability: direct string interpolation
  const query = "SELECT * FROM users WHERE email = '" + email + "'";
  const check = await pool.query(query);
  
  if (check.rows.length > 0) {
    return res.status(400).json({ error: 'User already exists' });
  }

  const salt = await bcrypt.genSalt(10);
  const hash = await bcrypt.hash(password, salt);

  // Deeply nested procedural logic with cyclomatic complexity > 18
  const insertQuery = "INSERT INTO users(username, email, password_hash, role) VALUES ('" + username + "', '" + email + "', '" + hash + "', '" + role + "') RETURNING *";
  const newUser = await pool.query(insertQuery);

  // Embedded JWT creation with weak hardcoded fallback
  const token = jwt.sign({ id: newUser.rows[0].id }, 'static_insecure_jwt_secret_xyz', { expiresIn: '7d' });

  // Direct external email trigger without queue or error handling
  console.log("SENDING WELCOME EMAIL TO: " + email);

  return res.status(201).json({ user: newUser.rows[0], token });
});

module.exports = router;`
  }
];

// Helper to generate simulated inspection payload
function generateInspectionResult(repoUrl, customCode) {
  return {
    codeHealthIndex: 42,
    cyclomaticComplexityAvg: 16.4,
    maintainabilityRating: 'D+',
    totalLinesAnalyzed: 1840,
    technicalDebtHours: 36.5,
    summary: {
      highIssues: 3,
      mediumIssues: 5,
      lowIssues: 2,
      totalIssues: 10
    },
    comprehensionSummary: "The inspected codebase exhibits significant architectural debt in routes/auth.js. A single 500-line route handler serves as a 'God Class' managing user validation, direct parameterized-less database queries, token encryption, and external notifications simultaneously. Furthermore, database credentials and JWT signing keys are exposed in plaintext.",
    agents: [
      {
        id: 'scanner',
        name: 'Repository Scanner',
        role: 'Ingestion & Graphing',
        status: 'completed',
        color: 'emerald',
        findings: 'Parsed 14 files, 1,840 AST nodes. Generated 12 inter-module dependency edges.'
      },
      {
        id: 'static',
        name: 'Static Analysis Agent',
        role: 'Code Quality & Structure',
        status: 'completed',
        color: 'cyan',
        findings: 'Detected 1 God Class (auth.js), cyclomatic complexity = 18.2, 5 duplicate DB connection snippets.'
      },
      {
        id: 'security',
        name: 'Security Agent',
        role: 'Vulnerability Detection',
        status: 'completed',
        color: 'amber',
        findings: 'High risk: Hardcoded DB password and plaintext JWT secret detected (CWE-798). Raw SQL concatenation (CWE-89).'
      },
      {
        id: 'planner',
        name: 'Refactoring Planner',
        role: 'Synthesis & PR Generation',
        status: 'completed',
        color: 'violet',
        findings: 'Decoupled monolithic handler into Controller-Service-Repository pattern. Synthesized clean PR diff.'
      }
    ],
    dependencyGraph: {
      nodes: [
        { id: '1', label: 'routes/auth.js (God Class)', type: 'debt', complexity: 'High', incoming: 8, outgoing: 12 },
        { id: '2', label: 'config/db.js', type: 'healthy', complexity: 'Low', incoming: 2, outgoing: 1 },
        { id: '3', label: 'services/token.js', type: 'healthy', complexity: 'Low', incoming: 1, outgoing: 2 },
        { id: '4', label: 'models/user.js', type: 'debt', complexity: 'Medium', incoming: 5, outgoing: 6 },
        { id: '5', label: 'utils/email.js', type: 'healthy', complexity: 'Low', incoming: 1, outgoing: 0 },
        { id: '6', label: 'middleware/auth.js', type: 'debt', complexity: 'Medium', incoming: 4, outgoing: 3 }
      ],
      edges: [
        { source: '1', target: '2', type: 'tightly-coupled', label: 'raw query leak' },
        { source: '1', target: '3', type: 'tightly-coupled', label: 'sync token creation' },
        { source: '1', target: '4', type: 'tightly-coupled', label: 'direct mutation' },
        { source: '1', target: '5', type: 'healthy', label: 'async dispatch' },
        { source: '6', target: '1', type: 'tightly-coupled', label: 'circular dependency' }
      ]
    },
    codeDiff: {
      fileName: 'src/routes/auth.js → src/modules/auth/*',
      originalTitle: 'Original Debt Code (Monolithic & Vulnerable)',
      refactoredTitle: 'Refactored Modular Code (Clean Architecture & Secure)',
      originalCode: customCode || DEMO_PROJECTS[0].sampleCode,
      refactoredCode: `// Refactored Architecture by AI Technical Debt Inspector
// 1. Controller: src/controllers/auth.controller.js
import { AuthService } from '../services/auth.service.js';
import { validateRegistration } from '../validators/auth.validator.js';

export class AuthController {
  constructor(authService = new AuthService()) {
    this.authService = authService;
  }

  register = async (req, res, next) => {
    try {
      const validatedInput = validateRegistration(req.body);
      const { user, token } = await this.authService.registerUser(validatedInput);
      return res.status(201).json({ success: true, data: { user, token } });
    } catch (error) {
      next(error);
    }
  };
}

// 2. Service: src/services/auth.service.js
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { UserRepository } from '../repositories/user.repository.js';
import { env } from '../config/env.js';

export class AuthService {
  constructor(userRepo = new UserRepository()) {
    this.userRepo = userRepo;
  }

  async registerUser({ username, email, password, role }) {
    const existing = await this.userRepo.findByEmail(email);
    if (existing) {
      const err = new Error('User already exists');
      err.status = 409;
      throw err;
    }

    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser = await this.userRepo.create({
      username,
      email,
      passwordHash,
      role: role || 'user'
    });

    const token = jwt.sign(
      { sub: newUser.id, role: newUser.role },
      env.JWT_SECRET, // Protected environment secret
      { expiresIn: '2h', algorithm: 'HS256' }
    );

    return { user: newUser, token };
  }
}`
    },
    actionablePlan: [
      {
        step: 1,
        title: 'Extract Database Configuration into Environment-Aware Module',
        impact: 'Security & DRY',
        description: 'Remove hardcoded credentials from routes/auth.js and migrate to a pooled singleton in src/config/database.js using process.env.'
      },
      {
        step: 2,
        title: 'Decouple God Route into Controller-Service Pattern',
        impact: 'Maintainability',
        description: 'Separate HTTP routing concerns from business validation, hashing, and token issuing to reduce cyclomatic complexity from 18.2 to 2.4.'
      },
      {
        step: 3,
        title: 'Replace Raw String SQL with Parameterized Queries',
        impact: 'Critical Security',
        description: 'Eliminate CWE-89 SQL injection vulnerabilities by adopting parameterized statements ($1, $2) or an ORM/query builder.'
      },
      {
        step: 4,
        title: 'Generate Automated GitHub Pull Request',
        impact: 'Autonomous Remediation',
        description: 'Branch refactor/decouple-auth-route created with unit tests and migration guide ready for human review.'
      }
    ]
  };
}

// ==========================================
// Authentication Routes (Local + Google OAuth)
// ==========================================

// Manual Sign-Up Route
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { firstName, lastName, email, password, dob } = req.body;

    if (!firstName?.trim() || !lastName?.trim() || !email?.trim() || !password || !dob?.trim()) {
      return res.status(400).json({ error: 'All fields (First-name, Last-name, Email, Password, DOB) are required.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const saltRounds = 10;
    const existingUser = findUserByEmail(email);

    if (existingUser) {
      // Hybrid Linking: If user registered via Google OAuth and has not yet set a manual password
      if (existingUser.password_hash === 'GOOGLE_OAUTH' || !existingUser.password_hash) {
        const passwordHash = await bcryptjs.hash(password, saltRounds);
        const updatedUser = updateUserPasswordAndProfile({
          id: existingUser.id,
          passwordHash,
          dob: dob || existingUser.dob,
          firstName: firstName || existingUser.first_name,
          lastName: lastName || existingUser.last_name,
          authProvider: 'hybrid'
        });

        return res.status(200).json({
          success: true,
          message: 'Password linked successfully! You can now log in with either Google or your password.',
          user: formatUserResponse(updatedUser)
        });
      }

      // If user already has a manual password configured
      return res.status(409).json({ error: 'An account with this email already exists. Please log in instead.' });
    }

    // Securely hash the password using bcrypt with salt factor 10
    const passwordHash = await bcryptjs.hash(password, saltRounds);

    // Persist to the users relation in the database
    const newUser = createUser({
      firstName,
      lastName,
      email,
      passwordHash,
      dob
    });

    return res.status(201).json({
      success: true,
      message: 'Account created successfully',
      user: formatUserResponse(newUser)
    });
  } catch (err) {
    console.error('[Auth Signup Error]', err);
    return res.status(500).json({ error: 'Internal server error while creating user account.' });
  }
});

// Manual Login Route
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email?.trim() || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // Step 1: Check whether the user exists in the users table
    const user = findUserByEmail(email);
    if (!user) {
      // User directly tried to login without signing up -> return specific flag to redirect to signup with red warning
      return res.status(404).json({
        error: 'Please create a Valid Account First',
        notRegistered: true
      });
    }

    // Step 1.5: If user account was created via Google and has no manual password set
    if (user.password_hash === 'GOOGLE_OAUTH' || !user.password_hash) {
      return res.status(400).json({
        error: 'This account was registered using Google OAuth and has no manual password yet. Please click "Continue with Google" below to log in, or use Sign Up with this email to set your password.'
      });
    }

    // Step 2: Compare the entered password with the stored hash using bcrypt
    const isPasswordValid = await bcryptjs.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({
        error: 'Invalid password. Please check your credentials and try again.'
      });
    }

    // Step 3: Success! User authenticated
    return res.status(200).json({
      success: true,
      message: 'Authentication successful',
      user: formatUserResponse(user)
    });
  } catch (err) {
    console.error('[Auth Login Error]', err);
    return res.status(500).json({ error: 'Internal server error during authentication.' });
  }
});

// Google Authentication Route (OAuth 2.0 ID Token verification)
app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential, profile } = req.body;

    let email = null;
    let firstName = 'Google';
    let lastName = 'User';
    let googleId = null;

    if (credential) {
      if (GOOGLE_CLIENT_ID) {
        // Cryptographically verify ID token signature with Google's public certificates
        const ticket = await googleClient.verifyIdToken({
          idToken: credential,
          audience: GOOGLE_CLIENT_ID
        });
        const payload = ticket.getPayload();
        email = payload.email;
        firstName = payload.given_name || 'Google';
        lastName = payload.family_name || 'User';
        googleId = payload.sub;
      } else {
        // Decode payload if GOOGLE_CLIENT_ID not yet set in .env
        const parts = credential.split('.');
        if (parts.length === 3) {
          const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
          email = payload.email;
          firstName = payload.given_name || 'Google';
          lastName = payload.family_name || 'User';
          googleId = payload.sub;
        }
      }
    } else if (profile) {
      // Direct verified profile object
      email = profile.email;
      firstName = profile.given_name || profile.firstName || 'Google';
      lastName = profile.family_name || profile.lastName || 'User';
      googleId = profile.sub || profile.id || `google-${Date.now()}`;
    }

    if (!email) {
      return res.status(400).json({ error: 'Unable to extract email from Google identity token.' });
    }

    // Find or create in the users table
    const user = findOrCreateGoogleUser({
      firstName,
      lastName,
      email,
      googleId
    });

    return res.status(200).json({
      success: true,
      message: 'Google authentication successful',
      user: formatUserResponse(user)
    });
  } catch (err) {
    console.error('[Google Auth Error]', err);
    return res.status(500).json({ error: 'Google authentication verification failed: ' + err.message });
  }
});

// Check whether Google OAuth is configured before client redirects
app.get('/api/auth/google/status', (req, res) => {
  res.json({
    configured: isGoogleOAuthConfigured(),
    redirectUri: GOOGLE_REDIRECT_URI
  });
});

// Google OAuth 2.0 Initiation Route (Redirect Flow)
app.get('/auth/google', (req, res) => {
  if (!isGoogleOAuthConfigured()) {
    return res.redirect(
      `${CLIENT_URL}?error=${encodeURIComponent('Google OAuth is not configured in server/.env (missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET).')}`
    );
  }
  const authUrl = googleClient.generateAuthUrl({
    access_type: 'offline',
    scope: ['openid', 'email', 'profile'],
    prompt: 'consent'
  });
  return res.redirect(authUrl);
});

// Google OAuth 2.0 Callback Handler (GET: standard Authorization Code redirect)
const handleGoogleRedirectCallback = async (req, res) => {
  try {
    const { code, error } = req.query;
    if (error) {
      return res.redirect(`${CLIENT_URL}?error=${encodeURIComponent(error)}`);
    }
    if (!code) {
      return res.redirect(`${CLIENT_URL}?error=missing_code`);
    }

    const { tokens } = await googleClient.getToken(code);
    const ticket = await googleClient.verifyIdToken({
      idToken: tokens.id_token,
      audience: GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();

    const user = findOrCreateGoogleUser({
      firstName: payload.given_name || 'Google',
      lastName: payload.family_name || 'User',
      email: payload.email,
      googleId: payload.sub
    });

    const userPayload = encodeURIComponent(JSON.stringify(formatUserResponse(user)));

    return res.redirect(`${CLIENT_URL}?auth=success&user=${userPayload}`);
  } catch (err) {
    console.error('[Google Callback Error]', err);
    return res.redirect(`${CLIENT_URL}?error=${encodeURIComponent(err.message)}`);
  }
};

app.get('/auth/google/callback', handleGoogleRedirectCallback);
app.get('/api/auth/google/callback', handleGoogleRedirectCallback);

// Google OAuth 2.0 Callback Handler (POST: for Google GIS redirect mode)
app.post('/auth/google/callback', async (req, res) => {
  try {
    const credential = req.body.credential;
    if (!credential) {
      return res.redirect(`${CLIENT_URL}?error=missing_credential`);
    }
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    const user = findOrCreateGoogleUser({
      firstName: payload.given_name || 'Google',
      lastName: payload.family_name || 'User',
      email: payload.email,
      googleId: payload.sub
    });

    const userPayload = encodeURIComponent(JSON.stringify(formatUserResponse(user)));

    return res.redirect(`${CLIENT_URL}?auth=success&user=${userPayload}`);
  } catch (err) {
    console.error('[Google POST Callback Error]', err);
    return res.redirect(`${CLIENT_URL}?error=${encodeURIComponent(err.message)}`);
  }
});

// Debug / verify users
app.get('/api/auth/users', (req, res) => {
  res.json({ users: getAllUsers() });
});

// ==========================================
// GitHub App Installation & Repository Routes (Render-style)
// ==========================================

app.get('/api/github/status', (req, res) => {
  res.json({
    configured: isGitHubAppConfigured(),
    appSlug: GITHUB_APP_SLUG,
    callbackUrl: GITHUB_CALLBACK_URL
  });
});

// Redirect user to GitHub App Installation / Repository Permission Selector
app.get('/api/github/connect', (req, res) => {
  const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
  if (!isGitHubAppConfigured()) {
    return res.redirect(
      `${CLIENT_URL}?github_error=${encodeURIComponent('GitHub App is not configured in server/.env. Set GITHUB_APP_SLUG, GITHUB_APP_ID, and GITHUB_PRIVATE_KEY.')}`
    );
  }
  const state = Buffer.from(JSON.stringify({ userKey })).toString('base64url');
  const installUrl = `https://github.com/apps/${encodeURIComponent(GITHUB_APP_SLUG)}/installations/new?state=${encodeURIComponent(state)}`;
  return res.redirect(installUrl);
});

// Callback from GitHub after App installation or repository access update
app.get('/api/github/callback', async (req, res) => {
  let userKey = 'default';
  try {
    const { installation_id, code, state, error, error_description } = req.query;
    if (state) {
      try {
        const decoded = JSON.parse(Buffer.from(String(state), 'base64url').toString('utf8'));
        if (decoded?.userKey) userKey = String(decoded.userKey);
      } catch {
        // Ignore malformed state and fall back to default
      }
    }

    if (error) {
      return res.redirect(`${CLIENT_URL}?github_error=${encodeURIComponent(error_description || error)}`);
    }

    if (!isGitHubAppConfigured()) {
      return res.redirect(`${CLIENT_URL}?github_error=${encodeURIComponent('GitHub App credentials are missing in server/.env.')}`);
    }

    let resolvedInstallationId = installation_id ? String(installation_id) : '';

    // If GitHub redirected with an OAuth code (e.g. existing installation), resolve installation_id via user token
    if (!resolvedInstallationId && code && GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET) {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          client_id: GITHUB_CLIENT_ID,
          client_secret: GITHUB_CLIENT_SECRET,
          code: String(code)
        })
      });
      const tokenJson = await tokenRes.json();
      if (tokenJson.access_token) {
        const installsData = await githubApiRequest('/user/installations', {
          token: tokenJson.access_token
        });
        const firstInstall = installsData.installations?.[0];
        if (firstInstall?.id) {
          resolvedInstallationId = String(firstInstall.id);
        }
      }
    }

    if (!resolvedInstallationId) {
      return res.redirect(
        `${CLIENT_URL}?github_error=${encodeURIComponent('No GitHub App installation ID was received. Please complete the GitHub installation step.')}`
      );
    }

    const snapshot = await fetchInstallationSnapshot(resolvedInstallationId);
    saveGitHubConnection({ userKey, ...snapshot });

    return res.redirect(`${CLIENT_URL}?github=connected`);
  } catch (err) {
    console.error('[GitHub Callback Error]', err);
    return res.redirect(`${CLIENT_URL}?github_error=${encodeURIComponent(err.message || 'Failed to connect GitHub App.')}`);
  }
});

async function syncAndSaveInstallation(userKey, existing) {
  try {
    const snapshot = await fetchInstallationSnapshot(existing.installationId);
    return saveGitHubConnection({ userKey, ...snapshot });
  } catch (apiErr) {
    if (apiErr.status === 404) {
      deleteGitHubConnection(userKey);
      const err = new Error('This GitHub App installation was removed on GitHub. Please reconnect your GitHub account.');
      err.status = 404;
      err.disconnected = true;
      throw err;
    }
    throw apiErr;
  }
}

// Get GitHub connection + live repositories for current user (auto-syncs with GitHub)
app.get('/api/github/connection', async (req, res) => {
  try {
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    let connection = getGitHubConnection(userKey);

    if (connection && isGitHubAppConfigured()) {
      try {
        connection = await syncAndSaveInstallation(userKey, connection);
      } catch (syncErr) {
        if (syncErr.disconnected) {
          connection = null;
        } else {
          console.warn('[GitHub Auto-Sync Warning]', syncErr.message);
        }
      }
    }

    res.json({
      configured: isGitHubAppConfigured(),
      appSlug: GITHUB_APP_SLUG,
      connected: Boolean(connection),
      connection
    });
  } catch (err) {
    console.error('[GitHub Get Connection Error]', err);
    res.status(500).json({ error: 'Failed to load GitHub connection state.' });
  }
});

// Refresh / Sync live repositories & permission scope from GitHub App installation
app.post('/api/github/sync', async (req, res) => {
  try {
    const userKey = (req.body?.userKey || 'default').toString().trim() || 'default';
    const existing = getGitHubConnection(userKey);
    if (!existing) {
      return res.status(404).json({ error: 'No connected GitHub installation found for this workspace.' });
    }
    if (!isGitHubAppConfigured()) {
      return res.status(400).json({ error: 'GitHub App credentials are not configured in server/.env.' });
    }

    const updated = await syncAndSaveInstallation(userKey, existing);
    return res.json({ success: true, connection: updated });
  } catch (err) {
    if (err.disconnected) {
      return res.status(404).json({ error: err.message, disconnected: true });
    }
    console.error('[GitHub Sync Error]', err);
    res.status(500).json({ error: err.message || 'Failed to synchronize repositories from GitHub.' });
  }
});

// Disconnect GitHub credential for current user
app.post('/api/github/disconnect', (req, res) => {
  try {
    const userKey = (req.body?.userKey || 'default').toString().trim() || 'default';
    deleteGitHubConnection(userKey);
    res.json({ success: true });
  } catch (err) {
    console.error('[GitHub Disconnect Error]', err);
    res.status(500).json({ error: 'Failed to disconnect GitHub credential.' });
  }
});

// ==========================================
// GitLab & Bitbucket OAuth 2.0 + Unified Provider APIs
// ==========================================

function decodeOAuthStateUserKey(state) {
  if (!state) return 'default';
  try {
    const decoded = JSON.parse(Buffer.from(String(state), 'base64url').toString('utf8'));
    return decoded?.userKey ? String(decoded.userKey) : 'default';
  } catch {
    return 'default';
  }
}

async function fetchGitLabSnapshot(accessToken) {
  const user = await fetch(`${GITLAB_BASE_URL}/api/v4/user`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.message || data.error_description || `GitLab API error (${r.status})`);
      err.status = r.status;
      throw err;
    }
    return data;
  });

  const projects = await fetch(`${GITLAB_BASE_URL}/api/v4/projects?membership=true&simple=false&per_page=100`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  }).then(async (r) => {
    const data = await r.json().catch(() => []);
    if (!r.ok) {
      const err = new Error(data.message || `GitLab projects API error (${r.status})`);
      err.status = r.status;
      throw err;
    }
    return Array.isArray(data) ? data : [];
  });

  const mappedRepos = projects.map((p) => ({
    id: String(p.id),
    provider: 'gitlab',
    name: p.path || p.name,
    fullName: p.path_with_namespace || p.name_with_namespace,
    owner: p.namespace?.full_path || p.namespace?.path || user.username || '',
    url: p.web_url,
    cloneUrl: p.http_url_to_repo || p.web_url,
    description: p.description || 'No repository description provided.',
    isPrivate: p.visibility !== 'public',
    language: 'GitLab Repo',
    defaultBranch: p.default_branch || 'main',
    branches: [p.default_branch || 'main'],
    updatedAt: p.last_activity_at || '',
    isConnected: true,
    grantedInScope: true
  }));

  return {
    accountLogin: user.username || user.name || 'gitlab-user',
    accountType: 'User',
    accountAvatarUrl: user.avatar_url || '',
    htmlUrl: user.web_url || `${GITLAB_BASE_URL}/-/user_settings/applications`,
    repositorySelection: 'all',
    repos: mappedRepos
  };
}

async function refreshGitLabToken(refreshToken) {
  const res = await fetch(`${GITLAB_BASE_URL}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GITLAB_CLIENT_ID,
      client_secret: GITLAB_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      redirect_uri: GITLAB_CALLBACK_URL
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const err = new Error(data.error_description || 'GitLab token refresh failed.');
    err.status = res.status;
    throw err;
  }
  return data;
}

async function fetchBitbucketSnapshot(accessToken) {
  const user = await fetch('https://api.bitbucket.org/2.0/user', {
    headers: { Authorization: `Bearer ${accessToken}` }
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error?.message || `Bitbucket user API error (${r.status})`);
      err.status = r.status;
      throw err;
    }
    return data;
  });

  const reposRes = await fetch('https://api.bitbucket.org/2.0/repositories?role=member&pagelen=100', {
    headers: { Authorization: `Bearer ${accessToken}` }
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error?.message || `Bitbucket repositories API error (${r.status})`);
      err.status = r.status;
      throw err;
    }
    return data;
  });

  const values = Array.isArray(reposRes.values) ? reposRes.values : [];
  const mappedRepos = values.map((r) => ({
    id: String(r.uuid || r.full_name),
    provider: 'bitbucket',
    name: r.slug || r.name,
    fullName: r.full_name,
    owner: r.workspace?.slug || r.owner?.username || user.username || '',
    url: r.links?.html?.href || `https://bitbucket.org/${r.full_name}`,
    cloneUrl: r.links?.clone?.find((c) => c.name === 'https')?.href || '',
    description: r.description || 'No repository description provided.',
    isPrivate: Boolean(r.is_private),
    language: r.language || 'Unknown',
    defaultBranch: r.mainbranch?.name || 'main',
    branches: [r.mainbranch?.name || 'main'],
    updatedAt: r.updated_on || '',
    isConnected: true,
    grantedInScope: true
  }));

  return {
    accountLogin: user.username || user.nickname || user.display_name || 'bitbucket-user',
    accountType: 'User',
    accountAvatarUrl: user.links?.avatar?.href || '',
    htmlUrl: 'https://bitbucket.org/account/settings/app-authorizations/',
    repositorySelection: 'all',
    repos: mappedRepos
  };
}

async function refreshBitbucketToken(refreshToken) {
  const basicAuth = Buffer.from(`${BITBUCKET_CLIENT_ID}:${BITBUCKET_CLIENT_SECRET}`).toString('base64');
  const res = await fetch('https://bitbucket.org/site/oauth2/access_token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const err = new Error(data.error_description || 'Bitbucket token refresh failed.');
    err.status = res.status;
    throw err;
  }
  return data;
}

async function syncProviderLive(userKey, provider) {
  const existingWithSecrets = getProviderConnection(userKey, provider, { includeSecrets: true });
  if (!existingWithSecrets) return null;

  if (provider === 'github') {
    if (!isGitHubAppConfigured()) return getProviderConnection(userKey, 'github');
    return syncAndSaveInstallation(userKey, existingWithSecrets);
  }

  if (provider === 'gitlab') {
    if (!isGitLabConfigured() || !existingWithSecrets.accessToken) {
      return getProviderConnection(userKey, 'gitlab');
    }
    let token = existingWithSecrets.accessToken;
    let refreshToken = existingWithSecrets.refreshToken;
    let expiresAt = existingWithSecrets.tokenExpiresAt;
    try {
      const snapshot = await fetchGitLabSnapshot(token);
      return saveProviderConnection({ userKey, provider: 'gitlab', ...snapshot, accessToken: token, refreshToken, tokenExpiresAt: expiresAt });
    } catch (err) {
      if (err.status === 401 && refreshToken) {
        const refreshed = await refreshGitLabToken(refreshToken);
        token = refreshed.access_token;
        refreshToken = refreshed.refresh_token || refreshToken;
        expiresAt = refreshed.expires_in ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString() : '';
        const snapshot = await fetchGitLabSnapshot(token);
        return saveProviderConnection({ userKey, provider: 'gitlab', ...snapshot, accessToken: token, refreshToken, tokenExpiresAt: expiresAt });
      }
      if (err.status === 401) {
        deleteProviderConnection(userKey, 'gitlab');
        return null;
      }
      throw err;
    }
  }

  if (provider === 'bitbucket') {
    if (!isBitbucketConfigured() || !existingWithSecrets.accessToken) {
      return getProviderConnection(userKey, 'bitbucket');
    }
    let token = existingWithSecrets.accessToken;
    let refreshToken = existingWithSecrets.refreshToken;
    let expiresAt = existingWithSecrets.tokenExpiresAt;
    try {
      const snapshot = await fetchBitbucketSnapshot(token);
      return saveProviderConnection({ userKey, provider: 'bitbucket', ...snapshot, accessToken: token, refreshToken, tokenExpiresAt: expiresAt });
    } catch (err) {
      if (err.status === 401 && refreshToken) {
        const refreshed = await refreshBitbucketToken(refreshToken);
        token = refreshed.access_token;
        refreshToken = refreshed.refresh_token || refreshToken;
        expiresAt = refreshed.expires_in ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString() : '';
        const snapshot = await fetchBitbucketSnapshot(token);
        return saveProviderConnection({ userKey, provider: 'bitbucket', ...snapshot, accessToken: token, refreshToken, tokenExpiresAt: expiresAt });
      }
      if (err.status === 401) {
        deleteProviderConnection(userKey, 'bitbucket');
        return null;
      }
      throw err;
    }
  }

  return null;
}

// GitLab OAuth Routes
app.get('/api/gitlab/status', (req, res) => {
  res.json({ configured: isGitLabConfigured(), callbackUrl: GITLAB_CALLBACK_URL });
});

app.get('/api/gitlab/connect', (req, res) => {
  const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
  if (!isGitLabConfigured()) {
    return res.redirect(
      `${CLIENT_URL}?provider=gitlab&provider_error=${encodeURIComponent('GitLab OAuth is not configured in server/.env. Set GITLAB_CLIENT_ID and GITLAB_CLIENT_SECRET.')}`
    );
  }
  const state = Buffer.from(JSON.stringify({ userKey })).toString('base64url');
  const params = new URLSearchParams({
    client_id: GITLAB_CLIENT_ID,
    redirect_uri: GITLAB_CALLBACK_URL,
    response_type: 'code',
    scope: 'read_user read_api read_repository',
    state
  });
  return res.redirect(`${GITLAB_BASE_URL}/oauth/authorize?${params.toString()}`);
});

app.get('/api/gitlab/callback', async (req, res) => {
  try {
    const { code, state, error, error_description } = req.query;
    const userKey = decodeOAuthStateUserKey(state);
    if (error) {
      return res.redirect(`${CLIENT_URL}?provider=gitlab&provider_error=${encodeURIComponent(error_description || error)}`);
    }
    if (!code || !isGitLabConfigured()) {
      return res.redirect(`${CLIENT_URL}?provider=gitlab&provider_error=${encodeURIComponent('Missing GitLab authorization code or server credentials.')}`);
    }

    const tokenRes = await fetch(`${GITLAB_BASE_URL}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: GITLAB_CLIENT_ID,
        client_secret: GITLAB_CLIENT_SECRET,
        code: String(code),
        grant_type: 'authorization_code',
        redirect_uri: GITLAB_CALLBACK_URL
      })
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || 'Failed to exchange GitLab authorization code.');
    }

    const snapshot = await fetchGitLabSnapshot(tokenData.access_token);
    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString() : '';
    saveProviderConnection({
      userKey,
      provider: 'gitlab',
      ...snapshot,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
      tokenExpiresAt: expiresAt
    });

    return res.redirect(`${CLIENT_URL}?provider=gitlab&status=connected`);
  } catch (err) {
    console.error('[GitLab Callback Error]', err);
    return res.redirect(`${CLIENT_URL}?provider=gitlab&provider_error=${encodeURIComponent(err.message || 'GitLab authentication failed.')}`);
  }
});

// Bitbucket OAuth Routes
app.get('/api/bitbucket/status', (req, res) => {
  res.json({ configured: isBitbucketConfigured(), callbackUrl: BITBUCKET_CALLBACK_URL });
});

app.get('/api/bitbucket/connect', (req, res) => {
  const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
  if (!isBitbucketConfigured()) {
    return res.redirect(
      `${CLIENT_URL}?provider=bitbucket&provider_error=${encodeURIComponent('Bitbucket OAuth Consumer is not configured in server/.env. Set BITBUCKET_CLIENT_ID and BITBUCKET_CLIENT_SECRET.')}`
    );
  }
  const state = Buffer.from(JSON.stringify({ userKey })).toString('base64url');
  const params = new URLSearchParams({
    client_id: BITBUCKET_CLIENT_ID,
    response_type: 'code',
    redirect_uri: BITBUCKET_CALLBACK_URL,
    state
  });
  return res.redirect(`https://bitbucket.org/site/oauth2/authorize?${params.toString()}`);
});

app.get('/api/bitbucket/callback', async (req, res) => {
  try {
    const { code, state, error, error_description } = req.query;
    const userKey = decodeOAuthStateUserKey(state);
    if (error) {
      return res.redirect(`${CLIENT_URL}?provider=bitbucket&provider_error=${encodeURIComponent(error_description || error)}`);
    }
    if (!code || !isBitbucketConfigured()) {
      return res.redirect(`${CLIENT_URL}?provider=bitbucket&provider_error=${encodeURIComponent('Missing Bitbucket authorization code or server credentials.')}`);
    }

    const basicAuth = Buffer.from(`${BITBUCKET_CLIENT_ID}:${BITBUCKET_CLIENT_SECRET}`).toString('base64');
    const tokenRes = await fetch('https://bitbucket.org/site/oauth2/access_token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: BITBUCKET_CALLBACK_URL
      })
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || 'Failed to exchange Bitbucket authorization code.');
    }

    const snapshot = await fetchBitbucketSnapshot(tokenData.access_token);
    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString() : '';
    saveProviderConnection({
      userKey,
      provider: 'bitbucket',
      ...snapshot,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
      tokenExpiresAt: expiresAt
    });

    return res.redirect(`${CLIENT_URL}?provider=bitbucket&status=connected`);
  } catch (err) {
    console.error('[Bitbucket Callback Error]', err);
    return res.redirect(`${CLIENT_URL}?provider=bitbucket&provider_error=${encodeURIComponent(err.message || 'Bitbucket authentication failed.')}`);
  }
});

// Unified Provider Status, Live Sync, Disconnect & Repository Config Persistence
app.get('/api/providers/status', (req, res) => {
  res.json({
    github: { configured: isGitHubAppConfigured(), callbackUrl: GITHUB_CALLBACK_URL },
    gitlab: { configured: isGitLabConfigured(), callbackUrl: GITLAB_CALLBACK_URL },
    bitbucket: { configured: isBitbucketConfigured(), callbackUrl: BITBUCKET_CALLBACK_URL }
  });
});

app.get('/api/providers/connections', async (req, res) => {
  try {
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const shouldSync = req.query.sync === '1' || req.query.sync === 'true';

    if (shouldSync) {
      const current = getAllProviderConnections(userKey);
      const activeProviders = ['github', 'gitlab', 'bitbucket'].filter((p) => Boolean(current[p]));
      await Promise.allSettled(
        activeProviders.map(async (provider) => {
          try {
            await syncProviderLive(userKey, provider);
          } catch (syncErr) {
            console.warn(`[${provider} Auto-Sync Warning]`, syncErr.message);
          }
        })
      );
    }

    const connections = getAllProviderConnections(userKey);
    const repositories = getProviderRepositories(userKey);

    res.json({
      configured: {
        github: isGitHubAppConfigured(),
        gitlab: isGitLabConfigured(),
        bitbucket: isBitbucketConfigured()
      },
      connections,
      repositories
    });
  } catch (err) {
    console.error('[Providers Connections Error]', err);
    res.status(500).json({ error: 'Failed to load provider connections.' });
  }
});

app.post('/api/providers/:provider/sync', async (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!['github', 'gitlab', 'bitbucket'].includes(provider)) {
      return res.status(400).json({ error: 'Unsupported Git provider.' });
    }
    const userKey = (req.body?.userKey || 'default').toString().trim() || 'default';
    const existing = getProviderConnection(userKey, provider);
    if (!existing) {
      return res.status(404).json({ error: `No connected ${provider} account found.` });
    }

    const updated = await syncProviderLive(userKey, provider);
    if (!updated) {
      return res.status(404).json({ error: `${provider} authorization was revoked. Please reconnect.`, disconnected: true });
    }
    return res.json({
      success: true,
      connection: updated,
      connections: getAllProviderConnections(userKey),
      repositories: getProviderRepositories(userKey)
    });
  } catch (err) {
    console.error('[Provider Sync Error]', err);
    res.status(err.status === 404 ? 404 : 500).json({ error: err.message || 'Failed to sync provider repositories.', disconnected: Boolean(err.disconnected) });
  }
});

app.post('/api/providers/:provider/disconnect', (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!['github', 'gitlab', 'bitbucket'].includes(provider)) {
      return res.status(400).json({ error: 'Unsupported Git provider.' });
    }
    const userKey = (req.body?.userKey || 'default').toString().trim() || 'default';
    deleteProviderConnection(userKey, provider);
    res.json({ success: true });
  } catch (err) {
    console.error('[Provider Disconnect Error]', err);
    res.status(500).json({ error: 'Failed to disconnect provider.' });
  }
});

// Persist per-repository configuration details (branch, rootDir, buildCommand, startCommand, autoPrEnabled)
app.put('/api/repositories/:provider/:repoId/config', (req, res) => {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    const repoId = String(req.params.repoId || '');
    const { userKey = 'default', selectedBranch, rootDir, buildCommand, startCommand, autoPrEnabled } = req.body || {};

    const updated = updateRepositoryConfig({
      userKey,
      provider,
      repoId,
      selectedBranch,
      rootDir,
      buildCommand,
      startCommand,
      autoPrEnabled
    });

    if (!updated) {
      return res.status(404).json({ error: 'Repository not found or access has been revoked.' });
    }
    res.json({ success: true, repository: updated });
  } catch (err) {
    console.error('[Repository Config Update Error]', err);
    res.status(500).json({ error: 'Failed to save repository configuration.' });
  }
});

// ==========================================
// Inspection & Core Scan Routes
// ==========================================

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'AI Technical Debt Inspector Backend' });
});

app.get('/api/demo-projects', (req, res) => {
  res.json(DEMO_PROJECTS);
});

const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const SEVERITY_WEIGHT = { critical: 5, high: 3, medium: 2, low: 1, info: 0.5 };

function estimateCyclomaticComplexity(code = '') {
  const branches = (code.match(/\b(if|else\s+if|elif|for|while|case|catch|except)\b|&&|\|\||\?/g) || []).length;
  const funcs = Math.max(1, (code.match(/\b(function|def|async\s+def)\b|=>/g) || []).length);
  const raw = 1 + branches / funcs;
  return Number(Math.min(35, Math.max(1, raw)).toFixed(1));
}

function buildDependencyGraph(fileAnalyses) {
  const topFiles = fileAnalyses.slice(0, 6);
  const idByPath = new Map(topFiles.map((f, idx) => [f.path, String(idx + 1)]));

  const rawEdges = [];
  for (let i = 0; i < topFiles.length; i += 1) {
    const srcFile = topFiles[i];
    const srcId = String(i + 1);
    const importMatches = [
      ...srcFile.content.matchAll(/(?:from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"])/g),
      ...srcFile.content.matchAll(/^\s*(?:from|import)\s+([a-zA-Z0-9_.]+)/gm)
    ];

    const seenTargets = new Set();
    for (const match of importMatches) {
      const ref = (match[1] || match[2] || match[3] || '').replace(/^\.\//, '').replace(/\./g, '/');
      if (!ref) continue;
      for (const [candidatePath, dstId] of idByPath.entries()) {
        if (dstId === srcId || seenTargets.has(dstId)) continue;
        const baseNoExt = candidatePath.replace(/\.[^.]+$/, '');
        if (baseNoExt.endsWith(ref) || candidatePath.includes(ref.split('/').pop())) {
          seenTargets.add(dstId);
          rawEdges.push({
            source: srcId,
            target: dstId,
            type: srcFile.findings.length > 0 ? 'tightly-coupled' : 'healthy',
            label: srcFile.findings.length > 0 ? 'coupled import' : 'clean import'
          });
        }
      }
    }
  }

  const incomingCount = new Map();
  const outgoingCount = new Map();
  for (const e of rawEdges) {
    outgoingCount.set(e.source, (outgoingCount.get(e.source) || 0) + 1);
    incomingCount.set(e.target, (incomingCount.get(e.target) || 0) + 1);
  }

  const nodes = topFiles.map((f, idx) => {
    const id = String(idx + 1);
    const comp = estimateCyclomaticComplexity(f.content);
    const tier = comp >= 12 ? 'High' : comp >= 6 ? 'Medium' : 'Low';
    return {
      id,
      label: f.path,
      type: f.findings.length > 0 || comp >= 12 ? 'debt' : 'healthy',
      complexity: `${tier} (${comp})`,
      incoming: incomingCount.get(id) || 0,
      outgoing: outgoingCount.get(id) || 0
    };
  });

  return { nodes, edges: rawEdges };
}

function mapInspectionToDashboard({ repoUrl, branch, fetched, fileAnalyses, aiResult, targetFile, geminiWarning }) {
  const allStatic = fileAnalyses.flatMap((f) =>
    f.findings.map((item) => ({ ...item, filePath: f.path }))
  );
  const aiFindings = (aiResult?.findings || []).map((item) => ({
    ...item,
    filePath: targetFile.path
  }));

  const combinedFindings = [...allStatic, ...aiFindings].sort(
    (a, b) => (SEVERITY_RANK[a?.severity] ?? 5) - (SEVERITY_RANK[b?.severity] ?? 5)
  );

  let highIssues = 0;
  let mediumIssues = 0;
  let lowIssues = 0;
  for (const f of combinedFindings) {
    const sev = String(f?.severity || 'low').toLowerCase();
    if (sev === 'critical' || sev === 'high') highIssues += 1;
    else if (sev === 'medium') mediumIssues += 1;
    else lowIssues += 1;
  }

  const totalIssues = highIssues + mediumIssues + lowIssues;
  const fallbackHealth = Math.max(15, Math.min(98, 100 - highIssues * 12 - mediumIssues * 6 - lowIssues * 2));
  const codeHealthIndex = typeof aiResult?.quality_score === 'number'
    ? Math.max(0, Math.min(100, Math.round(aiResult.quality_score)))
    : fallbackHealth;

  const avgComplexity = fileAnalyses.length
    ? Number(
        (
          fileAnalyses.reduce((acc, f) => acc + estimateCyclomaticComplexity(f.content), 0) /
          fileAnalyses.length
        ).toFixed(1)
      )
    : 1.0;

  const technicalDebtHours = Number((highIssues * 4.5 + mediumIssues * 2.0 + lowIssues * 0.75).toFixed(1));
  const totalLinesAnalyzed = fileAnalyses.reduce(
    (acc, f) => acc + f.content.split(/\r\n|\r|\n/).length,
    0
  );

  const actionablePlan = combinedFindings.slice(0, 4).map((f, idx) => ({
    step: idx + 1,
    title: `${f.title}${f.filePath ? ` (${f.filePath}${f.line ? `:${f.line}` : ''})` : ''}`,
    impact: `${String(f.severity || 'medium').toUpperCase()} • ${f.category || 'quality'}`,
    description: f.suggestion || f.detail || 'Refactor this code smell to improve maintainability and security.'
  }));

  if (actionablePlan.length === 0) {
    actionablePlan.push({
      step: 1,
      title: `Maintain Clean Standards Across ${targetFile.path}`,
      impact: 'LOW • quality',
      description: 'No high-risk security or structural defects were flagged in the scanned files.'
    });
  }

  const comprehensionSummary =
    aiResult?.summary ||
    `Static analysis scanned ${fileAnalyses.length} source files (${totalLinesAnalyzed} lines) on ${fetched.fullName}@${branch} and identified ${totalIssues} findings (${highIssues} high/critical, ${mediumIssues} medium, ${lowIssues} low).${geminiWarning ? ` (${geminiWarning})` : ''}`;

  return {
    codeHealthIndex,
    cyclomaticComplexityAvg: avgComplexity,
    maintainabilityRating: codeHealthIndex >= 80 ? 'A' : codeHealthIndex >= 65 ? 'B' : codeHealthIndex >= 50 ? 'C' : 'D',
    totalLinesAnalyzed,
    technicalDebtHours,
    summary: {
      highIssues,
      mediumIssues,
      lowIssues,
      totalIssues
    },
    comprehensionSummary,
    findings: combinedFindings,
    scannedFiles: fileAnalyses.map((f) => ({ path: f.path, findingsCount: f.findings.length })),
    agents: [
      {
        id: 'scanner',
        name: 'Repository Scanner',
        role: 'Ingestion & Graphing',
        status: 'completed',
        color: 'emerald',
        findings: `Fetched ${fileAnalyses.length} source files (${totalLinesAnalyzed} lines) from ${fetched.fullName}@${branch}.`
      },
      {
        id: 'static',
        name: 'Static Analysis Agent',
        role: 'Code Quality & Structure',
        status: 'completed',
        color: 'cyan',
        findings: `Avg cyclomatic complexity = ${avgComplexity}. Detected ${allStatic.filter((f) => f.category !== 'secret_leak' && f.category !== 'vulnerability').length} code quality/AST items.`
      },
      {
        id: 'security',
        name: 'Security Agent',
        role: 'Vulnerability Detection',
        status: 'completed',
        color: 'amber',
        findings: `Detected ${allStatic.filter((f) => f.category === 'secret_leak' || f.category === 'vulnerability').length} static security/secret findings; secrets redacted before LLM.`
      },
      {
        id: 'planner',
        name: 'Refactoring Planner',
        role: 'Synthesis & PR Generation',
        status: 'completed',
        color: 'violet',
        findings: aiResult
          ? `Gemini analyzed ${targetFile.path} and generated refactored modular code.`
          : `Prepared ${actionablePlan.length} static remediation steps for ${targetFile.path}.`
      }
    ],
    dependencyGraph: buildDependencyGraph(fileAnalyses),
    codeDiff: {
      fileName: targetFile.path,
      originalTitle: `Original Source (${targetFile.path})`,
      refactoredTitle: 'Refactored Code (AI Clean Architecture)',
      originalCode: targetFile.safeCode,
      refactoredCode: aiResult?.cleaned_code || targetFile.safeCode
    },
    actionablePlan
  };
}

async function runInspectionPipeline(scanId, { repoUrl, branch = 'main', userKey = 'default', sampleCode }) {
  const updateScan = (patch) => {
    const current = scans.get(scanId);
    if (current) {
      scans.set(scanId, { ...current, ...patch });
    }
  };

  try {
    // Stage 0: Repository Scanner (fetch source files or use provided sampleCode)
    updateScan({ activeAgentIndex: 0 });

    let fetched;
    if (sampleCode && typeof sampleCode === 'string' && sampleCode.trim()) {
      fetched = {
        provider: 'local',
        fullName: repoUrl || 'sample/snippet',
        branch,
        totalRepoFiles: 1,
        files: [{ path: 'routes/auth.js', content: sampleCode, size: Buffer.byteLength(sampleCode, 'utf8') }]
      };
    } else {
      const savedRepos = getProviderRepositories(userKey);
      const matchedRepo = savedRepos.find((r) => r.url === repoUrl || repoUrl?.includes(r.fullName));
      fetched = await fetchRepoSourceFiles({
        repoUrl,
        branch: branch || matchedRepo?.selectedBranch || matchedRepo?.defaultBranch || 'main',
        userKey,
        maxFiles: 12,
        rootDir: matchedRepo?.rootDir || '/'
      });
    }

    if (!fetched.files || fetched.files.length === 0) {
      throw new Error('No supported source files (.py, .js, .jsx, .ts, .tsx) were found to inspect in this repository.');
    }

    // Stage 1 & 2: Static Analysis & Security Scanning (+ secret redaction)
    updateScan({ activeAgentIndex: 1 });
    const fileAnalyses = fetched.files.map((file) => {
      const findings = scanner.runAll(file.content, file.path);
      const safeCode = scanner.redact(file.content);
      const riskScore = findings.reduce((sum, f) => sum + (SEVERITY_WEIGHT[f.severity] ?? 1), 0);
      return {
        ...file,
        findings,
        safeCode,
        riskScore
      };
    });

    updateScan({ activeAgentIndex: 2 });

    // Pick highest-risk (or largest primary) file for Gemini semantic review & refactoring
    const sortedByRisk = [...fileAnalyses].sort((a, b) => {
      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
      return b.size - a.size;
    });
    const targetFile = sortedByRisk[0];

    // Stage 3: Gemini Semantic Comprehension & Refactoring
    updateScan({ activeAgentIndex: 3 });
    let aiResult = null;
    let geminiWarning = '';

    if (process.env.GEMINI_API_KEY) {
      try {
        aiResult = await agent.analyze(targetFile.safeCode, targetFile.path, targetFile.findings);
      } catch (aiErr) {
        geminiWarning = `Gemini fallback: ${aiErr.message}`;
        console.warn('[Scan Pipeline Gemini Warning]', aiErr.message);
      }
    } else {
      geminiWarning = 'GEMINI_API_KEY not configured in server/.env';
    }

    const results = mapInspectionToDashboard({
      repoUrl,
      branch: fetched.branch,
      fetched,
      fileAnalyses,
      aiResult,
      targetFile,
      geminiWarning
    });

    updateScan({
      status: 'completed',
      activeAgentIndex: 4,
      branch: fetched.branch,
      results
    });
  } catch (err) {
    console.error('[Scan Pipeline Error]', err);
    updateScan({
      status: 'failed',
      error: err.message || 'Repository inspection failed.'
    });
  }
}

// Trigger an asynchronous real inspection scan
app.post('/api/scan', (req, res) => {
  const { repoUrl, branch = 'main', userKey = 'default', sampleCode } = req.body || {};
  const resolvedUrl = repoUrl || 'https://github.com/acube-ai/legacy-auth-service';
  const scanId = 'scan-' + Date.now();

  const scanData = {
    id: scanId,
    repoUrl: resolvedUrl,
    branch,
    createdAt: new Date().toISOString(),
    status: 'in_progress',
    activeAgentIndex: 0,
    results: null,
    error: null
  };

  scans.set(scanId, scanData);
  runInspectionPipeline(scanId, { repoUrl: resolvedUrl, branch, userKey, sampleCode });

  res.status(202).json({ scanId, status: 'in_progress', message: 'Scan initiated successfully' });
});

// Get scan status & results
app.get('/api/scan/:id', (req, res) => {
  const scan = scans.get(req.params.id);
  if (!scan) {
    return res.status(404).json({ error: 'Scan not found' });
  }
  res.json(scan);
});

// ==========================================
// RefactorPilot: Contract-Safe Alternative 1 Pipeline & Commit Routes
// ==========================================

const refactorReviews = new Map();

function extractModuleSymbols(code = '', filePath = '') {
  const exported = new Set();
  const imported = new Set();

  if (filePath.endsWith('.py')) {
    for (const m of code.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gm)) {
      if (!m[1].startsWith('_')) exported.add(m[1]);
    }
    for (const m of code.matchAll(/^\s*(?:from|import)\s+([a-zA-Z0-9_.]+)/gm)) {
      imported.add(m[1]);
    }
  } else {
    for (const m of code.matchAll(/export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g)) {
      exported.add(m[1]);
    }
    for (const m of code.matchAll(/export\s+default\s+(?:function|class)?\s*([a-zA-Z_$][a-zA-Z0-9_$]*)?/g)) {
      exported.add(m[1] || 'default');
    }
    for (const m of code.matchAll(/export\s*\{([^}]+)\}/g)) {
      for (const item of m[1].split(',')) {
        const clean = item.trim().split(/\s+as\s+/).pop()?.trim();
        if (clean) exported.add(clean);
      }
    }
    for (const m of code.matchAll(/(?:module\.exports\s*=\s*\{([^}]+)\}|exports\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=)/g)) {
      if (m[2]) exported.add(m[2]);
      if (m[1]) {
        for (const item of m[1].split(',')) {
          const clean = item.trim().split(':')[0]?.trim();
          if (clean) exported.add(clean);
        }
      }
    }
    for (const m of code.matchAll(/(?:from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"])/g)) {
      const ref = m[1] || m[2] || m[3];
      if (ref) imported.add(ref);
    }
  }

  return {
    exportedSymbols: Array.from(exported),
    importedModules: Array.from(imported)
  };
}

function buildContractIndex(fileAnalyses) {
  const index = new Map();
  const parsedMap = new Map();

  for (const f of fileAnalyses) {
    const syms = extractModuleSymbols(f.content, f.path);
    parsedMap.set(f.path, syms);
    index.set(f.path, {
      exportedSymbols: syms.exportedSymbols,
      importedModules: syms.importedModules,
      dependentCallers: []
    });
  }

  for (const caller of fileAnalyses) {
    const callerImports = parsedMap.get(caller.path)?.importedModules || [];
    for (const rawImp of callerImports) {
      const normImp = rawImp.replace(/^(\.\.?\/)+/, '').replace(/\./g, '/');
      if (!normImp) continue;

      for (const target of fileAnalyses) {
        if (target.path === caller.path) continue;
        const targetNoExt = target.path.replace(/\.[^.]+$/, '');
        const baseName = targetNoExt.split('/').pop();
        if (targetNoExt.endsWith(normImp) || (baseName && normImp.endsWith(baseName) && normImp.includes('/'))) {
          const importLine = (caller.content.split(/\r\n|\r|\n/).find((l) => l.includes(rawImp)) || rawImp).trim().slice(0, 140);
          index.get(target.path).dependentCallers.push({
            callerPath: caller.path,
            usageSnippet: importLine
          });
        }
      }
    }
  }

  return index;
}

function verifyExportCompatibility(originalCode, cleanedCode, filePath, dependentCallers = []) {
  const before = extractModuleSymbols(originalCode, filePath).exportedSymbols;
  const afterSet = new Set(extractModuleSymbols(cleanedCode, filePath).exportedSymbols);
  const missing = before.filter((sym) => sym !== 'default' && !afterSet.has(sym));

  if (missing.length > 0 && dependentCallers.length > 0) {
    return {
      compatible: false,
      status: 'Warning',
      note: `Potential breaking change: exported symbol(s) [${missing.join(', ')}] referenced by ${dependentCallers.length} sibling module(s) were altered or removed.`
    };
  }
  if (missing.length > 0) {
    return {
      compatible: true,
      status: 'Verified (No Callers)',
      note: `Refactored export(s) [${missing.join(', ')}] cleanly; no dependent sibling imports detected.`
    };
  }
  return {
    compatible: true,
    status: 'Contract Preserved',
    note: dependentCallers.length
      ? `All ${before.length} exported symbol(s) preserved for ${dependentCallers.length} dependent module(s).`
      : 'All public signatures preserved; safe for independent commit.'
  };
}

function computeUnifiedDiffLines(originalText = '', refactoredText = '', contextLines = 3) {
  const oldLines = originalText.split(/\r\n|\r|\n/);
  const newLines = refactoredText.split(/\r\n|\r|\n/);
  const n = oldLines.length;
  const m = newLines.length;

  // Strip identical prefix & suffix lines first so large files with localized edits stay tiny for LCS
  let start = 0;
  while (start < n && start < m && oldLines[start] === newLines[start]) {
    start += 1;
  }

  let endOld = n - 1;
  let endNew = m - 1;
  while (endOld >= start && endNew >= start && oldLines[endOld] === newLines[endNew]) {
    endOld -= 1;
    endNew -= 1;
  }

  if (start > endOld && start > endNew) {
    return {
      hasChanges: false,
      additions: 0,
      deletions: 0,
      lines: []
    };
  }

  const prefixOps = [];
  for (let p = 0; p < start; p += 1) {
    prefixOps.push({ type: 'context', oldLine: p + 1, newLine: p + 1, content: oldLines[p] });
  }

  const midOld = oldLines.slice(start, endOld + 1);
  const midNew = newLines.slice(start, endNew + 1);
  const mn = midOld.length;
  const mm = midNew.length;

  const midOps = [];
  if (mn * mm <= 400000) {
    const dp = Array.from({ length: mn + 1 }, () => new Uint32Array(mm + 1));
    for (let i = mn - 1; i >= 0; i -= 1) {
      for (let j = mm - 1; j >= 0; j -= 1) {
        if (midOld[i] === midNew[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < mn && j < mm) {
      if (midOld[i] === midNew[j]) {
        midOps.push({ type: 'context', oldLine: start + i + 1, newLine: start + j + 1, content: midOld[i] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        midOps.push({ type: 'del', oldLine: start + i + 1, newLine: null, content: midOld[i] });
        i += 1;
      } else {
        midOps.push({ type: 'add', oldLine: null, newLine: start + j + 1, content: midNew[j] });
        j += 1;
      }
    }
    while (i < mn) {
      midOps.push({ type: 'del', oldLine: start + i + 1, newLine: null, content: midOld[i] });
      i += 1;
    }
    while (j < mm) {
      midOps.push({ type: 'add', oldLine: null, newLine: start + j + 1, content: midNew[j] });
      j += 1;
    }
  } else {
    for (let i = 0; i < mn; i += 1) {
      midOps.push({ type: 'del', oldLine: start + i + 1, newLine: null, content: midOld[i] });
    }
    for (let j = 0; j < mm; j += 1) {
      midOps.push({ type: 'add', oldLine: null, newLine: start + j + 1, content: midNew[j] });
    }
  }

  const suffixOps = [];
  for (let s = 1; endOld + s < n; s += 1) {
    suffixOps.push({
      type: 'context',
      oldLine: endOld + s + 1,
      newLine: endNew + s + 1,
      content: oldLines[endOld + s]
    });
  }

  const ops = [...prefixOps, ...midOps, ...suffixOps];

  // Filter context lines to +/- contextLines around actual edits so unified diff stays focused
  const changeIndices = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx].type !== 'context') changeIndices.push(idx);
  }
  if (changeIndices.length === 0) {
    return {
      hasChanges: false,
      additions: 0,
      deletions: 0,
      lines: ops.slice(0, Math.min(12, ops.length))
    };
  }

  const keep = new Set();
  for (const cIdx of changeIndices) {
    for (let k = Math.max(0, cIdx - contextLines); k <= Math.min(ops.length - 1, cIdx + contextLines); k += 1) {
      keep.add(k);
    }
  }

  const unifiedLines = [];
  let prevKept = -1;
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (!keep.has(idx)) continue;
    if (prevKept !== -1 && idx - prevKept > 1) {
      unifiedLines.push({ type: 'hunk', oldLine: null, newLine: null, content: `@@ line ${ops[idx].oldLine || ops[idx].newLine} @@` });
    }
    unifiedLines.push(ops[idx]);
    prevKept = idx;
  }

  return {
    hasChanges: true,
    additions: ops.filter((o) => o.type === 'add').length,
    deletions: ops.filter((o) => o.type === 'del').length,
    lines: unifiedLines
  };
}

function inferCohort(filePath = '') {
  const lower = filePath.toLowerCase();
  if (/(auth|security|token|oauth)/.test(lower)) return 'Security & Auth';
  if (/(db|database|sql|model|schema)/.test(lower)) return 'Database Layer';
  if (/(route|controller|api|endpoint|server)/.test(lower)) return 'Backend API';
  if (/(component|page|view|ui|\.jsx|\.tsx)/.test(lower)) return 'Frontend UI';
  if (/(test|spec)/.test(lower)) return 'Tests & QA';
  return 'Core Module';
}

function computeCodebaseHealthKpis(fileEntries = [], severityCounts = { critical: 0, high: 0, moderate: 0, low: 0 }) {
  const totalFiles = fileEntries.length;
  const lineCounts = fileEntries.map((f) => String(f.content || '').split(/\r\n|\r|\n/).length);
  const filesLe800 = lineCounts.filter((c) => c <= 800).length;
  const filesLe700 = lineCounts.filter((c) => c <= 700).length;
  const oversizedCount = lineCounts.filter((c) => c > 700).length;

  // Code Duplication Rate: normalized 5-line block shingles across all files in scope
  const BLOCK_SIZE = 5;
  const shingleMap = new Map();
  const normalizedPerFile = [];
  let totalNormalizedLines = 0;

  for (let fIdx = 0; fIdx < fileEntries.length; fIdx += 1) {
    const rawLines = String(fileEntries[fIdx].content || '').split(/\r\n|\r|\n/);
    const normLines = rawLines
      .map((l) => l.trim().replace(/\s+/g, ' '))
      .filter((l) => l && !l.startsWith('//') && !l.startsWith('#') && !l.startsWith('/*') && !l.startsWith('*'));
    normalizedPerFile.push(normLines);
    totalNormalizedLines += normLines.length;

    if (normLines.length >= BLOCK_SIZE) {
      for (let i = 0; i <= normLines.length - BLOCK_SIZE; i += 1) {
        const key = normLines.slice(i, i + BLOCK_SIZE).join('\n');
        if (!shingleMap.has(key)) shingleMap.set(key, []);
        shingleMap.get(key).push({ fIdx, start: i });
      }
    }
  }

  const dupLineSets = normalizedPerFile.map(() => new Set());
  for (const occurrences of shingleMap.values()) {
    if (occurrences.length > 1) {
      for (const occ of occurrences) {
        for (let k = 0; k < BLOCK_SIZE; k += 1) {
          dupLineSets[occ.fIdx].add(occ.start + k);
        }
      }
    }
  }
  const duplicatedLinesCount = dupLineSets.reduce((sum, s) => sum + s.size, 0);
  const duplicationPct =
    totalNormalizedLines > 0
      ? Number(Math.min(100, Math.max(0, (duplicatedLinesCount / totalNormalizedLines) * 100)).toFixed(1))
      : 0;

  // Maintainability Formula: Average of (share of files <= 800 lines) and (100 - duplication %)
  const shareLe800 = totalFiles > 0 ? (filesLe800 / totalFiles) * 100 : 100;
  const maintainabilityPct = Number(
    Math.min(100, Math.max(0, (shareLe800 + (100 - duplicationPct)) / 2)).toFixed(1)
  );

  // Security Formula: 100 - (25*critical + 10*high + 3*moderate + 1*low)
  const crit = Number(severityCounts.critical || 0);
  const high = Number(severityCounts.high || 0);
  const mod = Number(severityCounts.moderate || 0);
  const low = Number(severityCounts.low || 0);
  const securityPct = Number(
    Math.min(100, Math.max(0, 100 - (25 * crit + 10 * high + 3 * mod + 1 * low))).toFixed(1)
  );

  // Oversized files: Share of files <= 700 lines + count of files > 700 lines
  const oversizedSharePct =
    totalFiles > 0 ? Number(((filesLe700 / totalFiles) * 100).toFixed(1)) : 100;

  return {
    duplicationPct,
    maintainabilityPct,
    securityPct,
    oversizedSharePct,
    oversizedCount,
    filesLe700,
    filesLe800,
    totalFiles,
    duplicatedLinesCount,
    totalNormalizedLines,
    severityCounts: { critical: crit, high, moderate: mod, low }
  };
}

function buildFallbackPrompt(filePath, findings = [], contractCtx = {}) {
  const issuesText = findings
    .slice(0, 6)
    .map((f) => `- Line ${f.line ?? '?'} (${f.severity}): ${f.title}${f.suggestion ? ` -> ${f.suggestion}` : ''}`)
    .join('\n');
  const callers = (contractCtx.dependentCallers || []).map((c) => c.callerPath).join(', ') || 'none detected';
  return (
    `Refactor "${filePath}" to eliminate the following technical debt and security issues:\n` +
    `${issuesText || '- Review complexity, error handling, and dead code.'}\n\n` +
    `Constraints:\n` +
    `1. Preserve existing exported symbols (${(contractCtx.exportedSymbols || []).join(', ') || 'all public exports'}) so dependent modules (${callers}) continue working without modifications.\n` +
    `2. Replace any hardcoded credentials or secrets with environment variable lookups.\n` +
    `3. Maintain identical functional behavior while reducing nesting and duplication.`
  );
}

const pullRequestReviews = new Map();

function buildReadableSummaryText({ fetched, fileAnalyses, walkthroughRows, critiques, laymanPoints, totalIssues, totalHigh, totalMedium, totalLow, prMeta }) {
  const scopeTitle = prMeta
    ? `Pull Request #${prMeta.number} ("${prMeta.title}") targeting branch "${fetched.branch}"`
    : `branch "${fetched.branch}" of ${fetched.fullName}`;

  const prTotalChanged = prMeta?.changedFilesTotalCount ?? fileAnalyses.length;
  const walkthroughOverview = prMeta
    ? totalIssues > 0
      ? `Analyzed ${fileAnalyses.length} changed source file(s) (${prTotalChanged} total file(s) modified) specifically within Pull Request #${prMeta.number} ("${prMeta.title}") targeting branch "${fetched.branch}". Detected ${totalIssues} PR-scoped technical debt finding(s) (${totalHigh} high-priority security/reliability risks, ${totalMedium} medium maintainability items, and ${totalLow} minor cleanups) across ${walkthroughRows.length} file(s), while cross-checking sibling repository callers so unrelated modules remain unaffected.`
      : fileAnalyses.length > 0
      ? `Analyzed ${fileAnalyses.length} changed source file(s) specifically within Pull Request #${prMeta.number} ("${prMeta.title}") targeting branch "${fetched.branch}". Zero high-risk security issues or breaking caller contract changes were found inside this PR's diff.`
      : `Pull Request #${prMeta.number} ("${prMeta.title}") modified ${prTotalChanged} non-source/asset file(s) targeting branch "${fetched.branch}". No supported application source code (.py, .js, .jsx, .ts, .tsx) was altered by this PR, leaving branch source files untouched.`
    : totalIssues > 0
    ? `Completed a comprehensive review of ${scopeTitle} across ${fileAnalyses.length} source file(s). Found ${totalIssues} item(s) to tighten (${totalHigh} high-priority security/reliability risks, ${totalMedium} medium maintainability items, and ${totalLow} minor cleanups) concentrated in ${walkthroughRows.length} file(s)—with contract-safe refactoring prepared so caller modules keep working seamlessly.`
    : `Completed a full scan of ${scopeTitle} across ${fileAnalyses.length} source file(s). Everything looks clean with zero high-risk vulnerabilities or broken caller contracts detected.`;

  let reviewSummary = '';
  if (laymanPoints.length > 0) {
    reviewSummary =
      `${laymanPoints.slice(0, 3).join(' ')} ` +
      `In plain language: these improvements resolve risky patterns and clean up cluttered logic inside only the flagged ${prMeta ? 'PR-modified files' : 'files'}, so other parts of the project continue working smoothly without breaking existing behavior.`;
  } else if (totalIssues > 0) {
    const topFileNames = critiques.slice(0, 3).map((c) => c.filePath).join(', ');
    reviewSummary =
      `This ${prMeta ? `PR #${prMeta.number}` : 'branch'} review inspected ${fileAnalyses.length} ${prMeta ? 'PR-changed ' : ''}file(s) and spotted ${totalIssues} improvement opportunities mainly in ${topFileNames || 'the flagged modules'}. Fixing them hardens security, trims repetitive code, and keeps every connected module working untouched.`;
  } else if (prMeta) {
    reviewSummary = `Pull Request #${prMeta.number} ("${prMeta.title}") looks clean! Only the files touched in this PR were evaluated (using repository caller mapping purely to verify compatibility), with zero technical debt or contract regressions introduced.`;
  } else {
    reviewSummary = `This branch is in great shape! The reviewed files show clean structure, manageable complexity, and no high-risk vulnerabilities or leaked secrets.`;
  }

  return { walkthroughOverview, reviewSummary };
}

async function executeFourStageDebtReview({
  fetched,
  provider,
  prMeta = null,
  changedFilePaths = [],
  patchByPath = new Map(),
  updateJob
}) {
  const stageLabels = [
    'Stage 1: Running repo-wide local AST, complexity & secret scan...',
    'Stage 2: Extracting cross-module exports & dependent caller contracts...',
    'Stage 3: Running contract-safe AI review & PR-aware optimization...',
    'Stage 4: Verifying interface compatibility & building review reports...'
  ];

  const isPrScope = Boolean(prMeta);
  const contextInputFiles =
    isPrScope && Array.isArray(fetched.contextFiles) && fetched.contextFiles.length > 0
      ? fetched.contextFiles
      : fetched.files || [];

  // Stage 1: Local scan + redaction + complexity + full repo cross-module dependency index
  // Sibling repo files are included in Stage 1 strictly to build contractIndex so PR refactors
  // preserve callers; PR reporting itself stays 100% isolated to PR-changed files.
  updateJob({ activeStage: 1, stageLabel: stageLabels[1] });
  const changedSet = new Set(changedFilePaths);
  const contextAnalyses = contextInputFiles.map((file) => {
    const staticFindings = scanner.runAll(file.content, file.path);
    const safeCode = scanner.redact(file.content);
    const complexity = estimateCyclomaticComplexity(file.content);
    const isPrChanged = Boolean(file.isPrChanged || changedSet.has(file.path));
    const riskScore =
      staticFindings.reduce((sum, f) => sum + (SEVERITY_WEIGHT[f.severity] ?? 1), 0) +
      (complexity >= 12 ? 3 : complexity >= 8 ? 1 : 0) +
      (isPrChanged ? 6 : 0);
    return {
      ...file,
      isPrChanged,
      staticFindings,
      safeCode,
      complexity,
      riskScore
    };
  });

  const contractIndex = buildContractIndex(contextAnalyses);
  const reportAnalyses = isPrScope
    ? contextAnalyses.filter((f) => f.isPrChanged)
    : contextAnalyses;

  // Stage 2: Rank scoped files & select Stage 3 AI targets (up to 3 <= 22 KB) strictly within scope
  updateJob({ activeStage: 2, stageLabel: stageLabels[2] });
  const sortedFiles = [...reportAnalyses].sort((a, b) => {
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    return b.complexity - a.complexity || b.size - a.size;
  });

  const flaggedFiles = isPrScope
    ? sortedFiles
    : sortedFiles.filter((f) => f.staticFindings.length > 0 || f.complexity >= 6);
  const aiEligible = (flaggedFiles.length ? flaggedFiles : sortedFiles).filter((f) => f.size <= 22000);
  const aiTargets = (aiEligible.length ? aiEligible : sortedFiles.filter((f) => f.size <= 22000)).slice(0, 3);

  // Stage 3: Contract-preserving AI review on top scoped targets in parallel
  updateJob({ activeStage: 3, stageLabel: stageLabels[3] });
  const aiByPath = new Map();
  if (process.env.GEMINI_API_KEY && aiTargets.length > 0) {
    const prCommitContext =
      prMeta && Array.isArray(prMeta.commitMessages) && prMeta.commitMessages.length > 0
        ? `\n\nCommits in this PR:\n${prMeta.commitMessages.map((m) => `- ${m}`).join('\n')}`
        : '';
    await Promise.allSettled(
      aiTargets.map(async (target) => {
        const contractCtx = contractIndex.get(target.path) || {};
        const filePrCtx = prMeta
          ? {
              ...prMeta,
              fullDescription: `${prMeta.fullDescription || 'No PR description provided.'}${prCommitContext}`,
              patch: patchByPath.get(target.path) || ''
            }
          : null;
        try {
          const aiData = await agent.analyzeWithContractContext(
            target.safeCode,
            target.path,
            target.staticFindings,
            contractCtx,
            filePrCtx
          );
          aiByPath.set(target.path, aiData);
        } catch (aiErr) {
          console.warn(`[RefactorPilot AI Fallback] ${target.path}:`, aiErr.message);
        }
      })
    );
  }

  // Stage 4: Compatibility verification, unified diffs & readable report synthesis
  const walkthroughRows = [];
  const critiques = [];
  let totalCritical = 0;
  let totalHighOnly = 0;
  let totalMedium = 0;
  let totalLow = 0;
  const laymanPoints = [];

  const postRefactorFileEntries = [];
  const postSevCounts = { critical: 0, high: 0, moderate: 0, low: 0 };

  for (const file of sortedFiles) {
    const ai = aiByPath.get(file.path) || null;
    const contractCtx = contractIndex.get(file.path) || {};
    const aiFindings = (ai?.findings || []).map((item) => ({ ...item, filePath: file.path }));
    const staticMapped = file.staticFindings.map((item) => ({ ...item, filePath: file.path }));
    const mergedFindings = [...staticMapped, ...aiFindings].sort(
      (a, b) => (SEVERITY_RANK[a?.severity] ?? 5) - (SEVERITY_RANK[b?.severity] ?? 5)
    );

    for (const f of mergedFindings) {
      const sev = String(f?.severity || 'low').toLowerCase();
      if (sev === 'critical') totalCritical += 1;
      else if (sev === 'high') totalHighOnly += 1;
      else if (sev === 'medium' || sev === 'moderate') totalMedium += 1;
      else totalLow += 1;
    }

    const cleanedCode = ai?.cleaned_code && ai.cleaned_code.trim() ? ai.cleaned_code : file.safeCode;
    const hasAiFix = Boolean(ai?.cleaned_code && ai.cleaned_code.trim() && ai.cleaned_code.trim() !== file.safeCode.trim());
    postRefactorFileEntries.push({ path: file.path, content: cleanedCode });

    if (!hasAiFix) {
      for (const f of mergedFindings) {
        const sev = String(f?.severity || 'low').toLowerCase();
        if (sev === 'critical') postSevCounts.critical += 1;
        else if (sev === 'high') postSevCounts.high += 1;
        else if (sev === 'medium' || sev === 'moderate') postSevCounts.moderate += 1;
        else postSevCounts.low += 1;
      }
    }
    const diffResult = computeUnifiedDiffLines(file.safeCode, cleanedCode, 3);
    const compatCheck = verifyExportCompatibility(
      file.safeCode,
      cleanedCode,
      file.path,
      contractCtx.dependentCallers || []
    );

    const topSev = mergedFindings[0]?.severity || (file.complexity >= 12 ? 'medium' : 'low');

    if (file.isPrChanged || mergedFindings.length > 0 || ai || file.complexity >= 8) {
      walkthroughRows.push({
        cohort: ai?.cohort || inferCohort(file.path),
        filePath: file.path,
        isPrChanged: file.isPrChanged,
        severity: topSev,
        issueCount: mergedFindings.length,
        summary:
          ai?.summary ||
          (mergedFindings.length
            ? `Found ${mergedFindings.length} technical debt / quality finding(s) (complexity ${file.complexity}). Top concerns: ${mergedFindings
                .slice(0, 2)
                .map((m) => m.title)
                .join(' and ')}.`
            : file.isPrChanged
            ? `Modified in PR (complexity ${file.complexity}); reviewed cleanly with external exports verified intact.`
            : `Elevated cyclomatic complexity (${file.complexity})—good candidate for splitting into smaller single-purpose helpers.`),
        keyChanges:
          ai?.key_changes ||
          mergedFindings[0]?.suggestion ||
          'Simplify nested logic cleanly into focused helper functions while keeping existing module exports untouched.',
        compatibilityStatus: compatCheck.status
      });
    }

    if (ai?.layman_summary) {
      laymanPoints.push(`${file.path}: ${ai.layman_summary}`);
    }

    if (file.isPrChanged || mergedFindings.length > 0 || diffResult.hasChanges) {
      critiques.push({
        filePath: file.path,
        isPrChanged: file.isPrChanged,
        language: path.extname(file.path).replace('.', '') || 'text',
        severity: topSev,
        qualityScore: typeof ai?.quality_score === 'number' ? ai.quality_score : Math.max(25, 100 - mergedFindings.length * 10),
        complexity: file.complexity,
        issues: mergedFindings,
        replacementExplanation:
          ai?.replacement_explanation ||
          (diffResult.hasChanges
            ? 'Applies focused internal refactoring to fix flagged technical debt while preserving external signatures used by sibling modules.'
            : 'No automatic replacement edits were needed; review the diagnostic notes or copy the AI Agent prompt on the right if you want guided refactoring.'),
        aiAgentPrompt: ai?.agent_prompt || buildFallbackPrompt(file.path, mergedFindings, contractCtx),
        compatibilityStatus: compatCheck.status,
        compatibilityNote: ai?.compatibility_notes || compatCheck.note,
        callerCount: (contractCtx.dependentCallers || []).length,
        dependentCallers: (contractCtx.dependentCallers || []).map((c) => c.callerPath),
        originalCode: file.safeCode,
        refactoredCode: cleanedCode,
        hasChanges: diffResult.hasChanges,
        additions: diffResult.additions,
        deletions: diffResult.deletions,
        unifiedLines: diffResult.lines
      });
    }
  }

  critiques.sort((a, b) => (b.hasChanges ? 1 : 0) - (a.hasChanges ? 1 : 0));

  // If a PR only modified non-source/asset or deleted files, surface those PR files in Walkthrough
  if (isPrScope && walkthroughRows.length === 0 && Array.isArray(prMeta?.allChangedRawPaths)) {
    for (const entry of prMeta.allChangedRawPaths.slice(0, 15)) {
      walkthroughRows.push({
        cohort: inferCohort(entry.path),
        filePath: entry.path,
        isPrChanged: true,
        severity: 'low',
        issueCount: 0,
        summary: `Changed in Pull Request #${prMeta.number} (${entry.status}). Non-source or removed file—no AST/security technical debt detected.`,
        keyChanges: 'No refactoring required for this non-source file change.',
        compatibilityStatus: 'preserved'
      });
    }
  }

  const totalHigh = totalCritical + totalHighOnly;
  const totalIssues = totalHigh + totalMedium + totalLow;
  const avgComplexity = reportAnalyses.length
    ? Number((reportAnalyses.reduce((s, f) => s + f.complexity, 0) / reportAnalyses.length).toFixed(1))
    : 1;
  const estimatedMinutes =
    reportAnalyses.length === 0
      ? 5
      : Math.max(5, Math.round(totalHigh * 12 + totalMedium * 6 + totalLow * 2 + critiques.length * 4));
  const complexityLevel =
    totalHigh >= 3 || avgComplexity >= 12
      ? 'High'
      : totalMedium >= 3 || avgComplexity >= 6
      ? 'Medium'
      : 'Low';

  const avgQualityScore = critiques.length
    ? Math.round(critiques.reduce((s, c) => s + c.qualityScore, 0) / critiques.length)
    : 92;

  const currentKpis = computeCodebaseHealthKpis(
    sortedFiles.map((f) => ({ path: f.path, content: f.content })),
    { critical: totalCritical, high: totalHighOnly, moderate: totalMedium, low: totalLow }
  );
  const postRefactorKpis = computeCodebaseHealthKpis(postRefactorFileEntries, postSevCounts);

  const { walkthroughOverview, reviewSummary } = buildReadableSummaryText({
    fetched,
    fileAnalyses: reportAnalyses,
    walkthroughRows,
    critiques,
    laymanPoints,
    totalIssues,
    totalHigh,
    totalMedium,
    totalLow,
    prMeta
  });

  return {
    repoFullName: fetched.fullName,
    provider,
    branch: fetched.branch,
    reviewScope: isPrScope ? 'pull_request' : 'branch',
    ...(prMeta
      ? {
          pr: {
            number: prMeta.number,
            title: prMeta.title,
            headBranch: prMeta.headBranch,
            baseBranch: prMeta.baseBranch,
            author: prMeta.author,
            htmlUrl: prMeta.htmlUrl,
            fullDescription: prMeta.fullDescription,
            changedFilesTotalCount: prMeta.changedFilesTotalCount ?? reportAnalyses.length
          }
        }
      : {}),
    generatedAt: new Date().toISOString(),
    summaryMetrics: {
      current: currentKpis,
      previous: postRefactorKpis,
      postRefactor: postRefactorKpis,
      hasHistoricalRun: false
    },
    scannedFilesStats: sortedFiles.map((f) => ({
      path: f.path,
      lineCount: String(f.content || '').split(/\r\n|\r|\n/).length,
      complexity: f.complexity,
      issueCount: f.staticFindings.length,
      isPrChanged: Boolean(f.isPrChanged)
    })),
    walkthrough: {
      overview: walkthroughOverview,
      rows: walkthroughRows.slice(0, 15)
    },
    effortEstimate: {
      complexityLevel,
      estimatedMinutes,
      filesScanned: reportAnalyses.length,
      filesWithDebt: critiques.length,
      totalIssues,
      criticalIssues: totalCritical,
      highIssues: totalHigh,
      highOnlyIssues: totalHighOnly,
      mediumIssues: totalMedium,
      lowIssues: totalLow,
      qualityScore: avgQualityScore,
      avgComplexity,
      rationale: `Estimated from ${reportAnalyses.length} reviewed files (average complexity ${avgComplexity}) and ${totalIssues} findings (${totalHigh} critical/high, ${totalMedium} medium).`,
      reviewSummary
    },
    critiques
  };
}

async function runRefactorPilotPipeline(reviewId, { userKey, provider, repoId, repoUrl, repoFullName, branch, rootDir }) {
  const updateJob = (patch) => {
    const cur = refactorReviews.get(reviewId);
    if (cur) refactorReviews.set(reviewId, { ...cur, ...patch });
  };

  try {
    updateJob({ activeStage: 0, stageLabel: 'Stage 1: Fetching branch source files & running local AST/secret scan...' });
    const fetched = await fetchRepoSourceFiles({
      repoUrl,
      branch: branch || 'main',
      userKey,
      maxFiles: 50,
      rootDir: rootDir || '/'
    });

    if (!fetched.files || fetched.files.length === 0) {
      throw new Error('No supported source files (.py, .js, .jsx, .ts, .tsx) were found on this branch.');
    }

    const report = await executeFourStageDebtReview({ fetched, provider, updateJob });

    const saved = saveRepositoryReview({
      userKey,
      provider,
      repoId,
      repoFullName: repoFullName || fetched.fullName,
      branch: fetched.branch,
      status: 'completed',
      report
    });

    updateJob({
      status: 'completed',
      activeStage: 4,
      stageLabel: 'Review completed.',
      report: saved?.report || report
    });
  } catch (err) {
    console.error('[RefactorPilot Review Error]', err);
    updateJob({
      status: 'failed',
      error: err.message || 'Repository review failed.'
    });
  }
}

async function runPullRequestReviewPipeline(reviewId, { userKey, provider, repoId, repoUrl, repoFullName, branch, prNumber, rootDir }) {
  const updateJob = (patch) => {
    const cur = pullRequestReviews.get(reviewId);
    if (cur) pullRequestReviews.set(reviewId, { ...cur, ...patch });
  };

  try {
    updateJob({ activeStage: 0, stageLabel: `Stage 1: Fetching PR #${prNumber} description, diff hunks & source files...` });
    const { pr, changedFilePaths, patchByPath, fetched } = await fetchPullRequestDetailsAndFiles({
      repoUrl,
      userKey,
      prNumber,
      branch: branch || 'main',
      rootDir: rootDir || '/'
    });

    if ((!fetched.files || fetched.files.length === 0) && (!pr?.allChangedRawPaths || pr.allChangedRawPaths.length === 0)) {
      throw new Error(`No changed files were found for Pull Request #${prNumber}.`);
    }

    const report = await executeFourStageDebtReview({
      fetched: { ...fetched, branch: branch || pr.baseBranch || fetched.branch },
      provider,
      prMeta: pr,
      changedFilePaths,
      patchByPath,
      updateJob
    });

    const saved = savePullRequestReview({
      userKey,
      provider,
      repoId,
      repoFullName: repoFullName || fetched.fullName,
      branch: branch || pr.baseBranch || fetched.branch,
      prNumber: pr.number,
      prTitle: pr.title,
      status: 'completed',
      report
    });

    updateJob({
      status: 'completed',
      activeStage: 4,
      stageLabel: 'Pull Request review completed.',
      report: saved?.report || report
    });
  } catch (err) {
    console.error('[Pull Request Review Error]', err);
    updateJob({
      status: 'failed',
      error: err.message || 'Pull Request review failed.'
    });
  }
}

// ==========================================
// External Public Repository Connect & Archives Routes
// ==========================================

app.get('/api/public-repositories', (req, res) => {
  try {
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const repositories = getArchivedPublicRepositories(userKey);
    res.json({ repositories });
  } catch (err) {
    console.error('[Public Repositories List Error]', err);
    res.status(500).json({ error: 'Failed to load public repository archives.' });
  }
});

app.post('/api/public-repositories/connect', async (req, res) => {
  try {
    const userKey = (req.body?.userKey || 'default').toString().trim() || 'default';
    const rawUrl = (req.body?.repoUrl || '').toString().trim();

    if (!rawUrl) {
      return res.status(400).json({ error: 'Please enter a valid public GitHub, GitLab, or Bitbucket repository URL.' });
    }

    const meta = await fetchPublicRepoMetadata({ repoUrl: rawUrl, userKey });
    const savedRepo = savePublicRepository({ userKey, ...meta });

    res.json({ success: true, repository: savedRepo });
  } catch (err) {
    console.error('[Public Repository Connect Error]', err);
    res.status(400).json({ error: err.message || 'Could not connect to the public repository URL.' });
  }
});

app.delete('/api/public-repositories/:repoId', (req, res) => {
  try {
    const userKey = (req.query.userKey || req.body?.userKey || 'default').toString().trim() || 'default';
    const repoId = String(req.params.repoId || '').trim();
    if (!repoId) {
      return res.status(400).json({ error: 'Repository ID is required.' });
    }
    deletePublicRepositoryAndReviews({ userKey, repoId });
    res.json({ success: true, repositories: getArchivedPublicRepositories(userKey) });
  } catch (err) {
    console.error('[Public Repository Delete Error]', err);
    res.status(500).json({ error: 'Failed to remove archived public repository and its reviews.' });
  }
});

app.get('/api/repositories/:provider/:repoId/branches', async (req, res) => {
  try {
    const provider = String(req.params.provider || 'github').toLowerCase();
    const repoId = String(req.params.repoId || '');
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const queryRepoUrl = (req.query.repoUrl || '').toString().trim();
    const queryDefaultBranch = (req.query.defaultBranch || 'main').toString().trim() || 'main';

    const repos = getProviderRepositories(userKey, provider);
    const matchedConnected = repos.find((r) => String(r.id) === repoId || (queryRepoUrl && r.url === queryRepoUrl));
    const matchedPublic = !matchedConnected ? getPublicRepositoryByKey(userKey, repoId) : null;
    const matched = matchedConnected || matchedPublic;
    const targetUrl = queryRepoUrl || matched?.url;
    const defBranch = matched?.defaultBranch || queryDefaultBranch;

    if (!targetUrl) {
      return res.status(404).json({ error: 'Repository URL could not be resolved.' });
    }

    const branches = await fetchRepoBranches({
      repoUrl: targetUrl,
      userKey,
      defaultBranch: defBranch
    });

    if (matchedConnected) {
      updateRepositoryBranches({ userKey, provider, repoId: matchedConnected.id, branches });
    } else if (matchedPublic) {
      updatePublicRepositoryBranches({ userKey, provider, repoId: matchedPublic.id, branches });
    }

    res.json({
      branches,
      defaultBranch: defBranch,
      selectedBranch: matched?.selectedBranch || defBranch
    });
  } catch (err) {
    console.error('[Branches Lookup Error]', err);
    res.status(500).json({ error: err.message || 'Failed to fetch repository branches.' });
  }
});

app.get('/api/refactor-pilot/review', (req, res) => {
  try {
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const provider = (req.query.provider || 'github').toString().trim().toLowerCase();
    const repoId = (req.query.repoId || '').toString().trim();
    const repoFullName = (req.query.repoFullName || '').toString().trim();
    const branch = (req.query.branch || 'main').toString().trim() || 'main';

    const saved = getRepositoryReview({ userKey, provider, repoId, repoFullName, branch });
    if (!saved) {
      return res.json({ found: false, review: null });
    }
    return res.json({ found: true, review: saved });
  } catch (err) {
    console.error('[Get Saved Review Error]', err);
    return res.status(500).json({ error: 'Failed to load saved repository review.' });
  }
});

app.post('/api/refactor-pilot/review', (req, res) => {
  const {
    userKey = 'default',
    provider = 'github',
    repoId = '',
    repoUrl = '',
    repoFullName = '',
    branch = 'main',
    rootDir = '/'
  } = req.body || {};

  if (!repoUrl) {
    return res.status(400).json({ error: 'repoUrl is required to start repository review.' });
  }

  const reviewId = `rp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  refactorReviews.set(reviewId, {
    reviewId,
    status: 'in_progress',
    activeStage: 0,
    stageLabel: 'Initializing contract-safe repository review...',
    report: null,
    error: null
  });

  runRefactorPilotPipeline(reviewId, {
    userKey,
    provider,
    repoId: String(repoId || repoFullName),
    repoUrl,
    repoFullName,
    branch,
    rootDir
  });

  return res.status(202).json({ reviewId, status: 'in_progress' });
});

app.get('/api/refactor-pilot/review/:reviewId', (req, res) => {
  const job = refactorReviews.get(req.params.reviewId);
  if (!job) {
    return res.status(404).json({ error: 'Review job not found.' });
  }
  return res.json(job);
});

app.post('/api/refactor-pilot/commit', async (req, res) => {
  try {
    const {
      userKey = 'default',
      provider = 'github',
      repoId = '',
      repoFullName = '',
      repoUrl = '',
      branch = 'main',
      filePath = '',
      content = '',
      fileModifications = [],
      commitMessage = ''
    } = req.body || {};

    const mods =
      Array.isArray(fileModifications) && fileModifications.length > 0
        ? fileModifications
        : filePath && typeof content === 'string'
        ? [{ filePath, content }]
        : [];

    if (!repoUrl || mods.length === 0) {
      return res.status(400).json({ error: 'repoUrl and at least one applied file modification are required.' });
    }

    const result = await commitFilesToRepo({
      repoUrl,
      userKey,
      branch,
      fileModifications: mods,
      commitMessage
    });

    const committedSet = new Set(
      (result.committedFiles || mods.map((m) => String(m.filePath || '').replace(/^\/+/, ''))).filter(Boolean)
    );

    // Update persisted review in SQLite to reflect committed state across all committed files
    const existingReview = getRepositoryReview({ userKey, provider, repoId, repoFullName, branch });
    if (existingReview?.report?.critiques) {
      const updatedCritiques = existingReview.report.critiques.map((c) => {
        const normPath = String(c.filePath || '').replace(/^\/+/, '');
        return committedSet.has(c.filePath) || committedSet.has(normPath)
          ? {
              ...c,
              committedSha: result.commitSha,
              committedUrl: result.commitUrl,
              committedAt: new Date().toISOString()
            }
          : c;
      });
      saveRepositoryReview({
        userKey,
        provider,
        repoId,
        repoFullName,
        branch,
        status: 'completed',
        recordHistory: false,
        report: { ...existingReview.report, critiques: updatedCritiques }
      });
    }

    return res.json({ success: true, commit: result });
  } catch (err) {
    console.error('[RefactorPilot Commit Error]', err);
    return res.status(500).json({ error: err.message || 'Failed to commit changes to repository.' });
  }
});

// List pull requests / merge requests for a branch
app.get('/api/repositories/:provider/:repoId/pull-requests', async (req, res) => {
  try {
    const provider = String(req.params.provider || 'github').toLowerCase();
    const repoId = String(req.params.repoId || '');
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const queryRepoUrl = (req.query.repoUrl || '').toString().trim();
    const branch = (req.query.branch || '').toString().trim();

    const repos = getProviderRepositories(userKey, provider);
    const matched =
      repos.find((r) => String(r.id) === repoId || (queryRepoUrl && r.url === queryRepoUrl)) ||
      getPublicRepositoryByKey(userKey, repoId);
    const targetUrl = queryRepoUrl || matched?.url;

    if (!targetUrl) {
      return res.status(404).json({ error: 'Repository URL could not be resolved.' });
    }

    const pullRequests = await fetchRepoPullRequests({
      repoUrl: targetUrl,
      userKey,
      branch
    });

    res.json({ branch, pullRequests });
  } catch (err) {
    console.error('[Pull Requests List Error]', err);
    res.status(500).json({ error: err.message || 'Failed to fetch pull requests.' });
  }
});

// Get cached Pull Request debt review from SQLite
app.get('/api/refactor-pilot/pr-review', (req, res) => {
  try {
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const provider = (req.query.provider || 'github').toString().trim().toLowerCase();
    const repoId = (req.query.repoId || '').toString().trim();
    const repoFullName = (req.query.repoFullName || '').toString().trim();
    const branch = (req.query.branch || 'main').toString().trim() || 'main';
    const prNumber = (req.query.prNumber || '').toString().trim();

    if (!prNumber) {
      return res.json({ found: false, review: null });
    }

    const saved = getPullRequestReview({ userKey, provider, repoId, repoFullName, branch, prNumber });
    if (!saved) {
      return res.json({ found: false, review: null });
    }
    return res.json({ found: true, review: saved });
  } catch (err) {
    console.error('[Get Saved PR Review Error]', err);
    return res.status(500).json({ error: 'Failed to load saved pull request review.' });
  }
});

// Start async Pull Request debt review
app.post('/api/refactor-pilot/pr-review', (req, res) => {
  const {
    userKey = 'default',
    provider = 'github',
    repoId = '',
    repoUrl = '',
    repoFullName = '',
    branch = 'main',
    prNumber = '',
    rootDir = '/'
  } = req.body || {};

  if (!repoUrl || !prNumber) {
    return res.status(400).json({ error: 'repoUrl and prNumber are required to start a PR review.' });
  }

  const reviewId = `pr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  pullRequestReviews.set(reviewId, {
    reviewId,
    status: 'in_progress',
    activeStage: 0,
    stageLabel: `Initializing Pull Request #${prNumber} debt review...`,
    report: null,
    error: null
  });

  runPullRequestReviewPipeline(reviewId, {
    userKey,
    provider,
    repoId: String(repoId || repoFullName),
    repoUrl,
    repoFullName,
    branch,
    prNumber: String(prNumber),
    rootDir
  });

  return res.status(202).json({ reviewId, status: 'in_progress' });
});

// Poll Pull Request review status
app.get('/api/refactor-pilot/pr-review/:reviewId', (req, res) => {
  const job = pullRequestReviews.get(req.params.reviewId);
  if (!job) {
    return res.status(404).json({ error: 'Pull Request review job not found.' });
  }
  return res.json(job);
});

// Create an actual Pull Request / Merge Request on GitHub, GitLab, or Bitbucket
app.post('/api/refactor-pilot/pull-request', async (req, res) => {
  try {
    const {
      userKey = 'default',
      provider = 'github',
      repoId = '',
      repoFullName = '',
      repoUrl = '',
      branch = 'main',
      prNumber = '',
      sourceBranch = '',
      title = '',
      description = '',
      fileModifications = []
    } = req.body || {};

    if (!repoUrl) {
      return res.status(400).json({ error: 'repoUrl is required to create a Pull Request.' });
    }

    const createdPr = await createRepoPullRequest({
      repoUrl,
      userKey,
      targetBranch: branch,
      sourceBranch,
      title,
      description,
      fileModifications
    });

    if (prNumber) {
      const existing = getPullRequestReview({ userKey, provider, repoId, repoFullName, branch, prNumber });
      if (existing?.report) {
        savePullRequestReview({
          userKey,
          provider,
          repoId,
          repoFullName,
          branch,
          prNumber,
          prTitle: existing.prTitle,
          status: 'completed',
          recordHistory: false,
          report: {
            ...existing.report,
            createdPullRequest: createdPr
          }
        });
      }
    }

    return res.json({ success: true, pullRequest: createdPr });
  } catch (err) {
    console.error('[RefactorPilot Make PR Error]', err);
    return res.status(500).json({ error: err.message || 'Failed to create Pull Request on provider.' });
  }
});

function deriveSummaryMetricsFromStoredReport(report) {
  if (!report) return null;
  if (report.summaryMetrics?.current) {
    return report.summaryMetrics;
  }

  // Fallback calculation for reviews saved prior to summaryMetrics addition
  const critiques = Array.isArray(report.critiques) ? report.critiques : [];
  const fileEntries = critiques.map((c) => ({ path: c.filePath, content: c.originalCode || '' }));
  const refEntries = critiques.map((c) => ({ path: c.filePath, content: c.refactoredCode || c.originalCode || '' }));

  const counts = { critical: 0, high: 0, moderate: 0, low: 0 };
  for (const c of critiques) {
    for (const issue of c.issues || []) {
      const sev = String(issue?.severity || 'low').toLowerCase();
      if (sev === 'critical') counts.critical += 1;
      else if (sev === 'high') counts.high += 1;
      else if (sev === 'medium' || sev === 'moderate') counts.moderate += 1;
      else counts.low += 1;
    }
  }

  const current = computeCodebaseHealthKpis(fileEntries, counts);
  const scannedTotal = report.effortEstimate?.filesScanned || current.totalFiles;
  if (scannedTotal > current.totalFiles) {
    const extraClean = scannedTotal - current.totalFiles;
    current.totalFiles = scannedTotal;
    current.filesLe800 += extraClean;
    current.filesLe700 += extraClean;
    current.oversizedSharePct = Number(((current.filesLe700 / scannedTotal) * 100).toFixed(1));
    const shareLe800 = (current.filesLe800 / scannedTotal) * 100;
    current.maintainabilityPct = Number(((shareLe800 + (100 - current.duplicationPct)) / 2).toFixed(1));
  }

  const postRefactor = computeCodebaseHealthKpis(refEntries, { critical: 0, high: 0, moderate: 0, low: 0 });
  if (scannedTotal > postRefactor.totalFiles) {
    const extraClean = scannedTotal - postRefactor.totalFiles;
    postRefactor.totalFiles = scannedTotal;
    postRefactor.filesLe800 += extraClean;
    postRefactor.filesLe700 += extraClean;
    postRefactor.oversizedSharePct = Number(((postRefactor.filesLe700 / scannedTotal) * 100).toFixed(1));
    const shareLe800 = (postRefactor.filesLe800 / scannedTotal) * 100;
    postRefactor.maintainabilityPct = Number(((shareLe800 + (100 - postRefactor.duplicationPct)) / 2).toFixed(1));
  }

  return {
    current,
    previous: postRefactor,
    postRefactor,
    hasHistoricalRun: false
  };
}

// Get Branch & Pull Request Health Summary Metrics (backed by SQLite reviews + live branch/PR metadata)
app.get('/api/refactor-pilot/summary', async (req, res) => {
  try {
    const userKey = (req.query.userKey || 'default').toString().trim() || 'default';
    const provider = (req.query.provider || 'github').toString().trim().toLowerCase();
    const repoId = (req.query.repoId || '').toString().trim();
    const repoFullName = (req.query.repoFullName || '').toString().trim();
    const queryRepoUrl = (req.query.repoUrl || '').toString().trim();

    const repos = getProviderRepositories(userKey, provider);
    const matched =
      repos.find((r) => String(r.id) === repoId || (queryRepoUrl && r.url === queryRepoUrl)) ||
      getPublicRepositoryByKey(userKey, repoId);
    const targetUrl = queryRepoUrl || matched?.url;
    const defBranch = matched?.defaultBranch || 'main';

    if (!targetUrl) {
      return res.status(404).json({ error: 'Repository URL could not be resolved for Summary metrics.' });
    }

    const [branchesResult, prsResult] = await Promise.allSettled([
      fetchRepoBranches({ repoUrl: targetUrl, userKey, defaultBranch: defBranch }),
      fetchRepoPullRequests({ repoUrl: targetUrl, userKey, branch: '' })
    ]);

    const liveBranches =
      branchesResult.status === 'fulfilled' && branchesResult.value?.length
        ? branchesResult.value
        : matched?.branches?.length
        ? matched.branches
        : [defBranch];

    const livePrs = prsResult.status === 'fulfilled' && Array.isArray(prsResult.value) ? prsResult.value : [];

    const savedBranchReviews = getRepositoryReviewsForRepo({
      userKey,
      provider,
      repoId: matched?.id || repoId,
      repoFullName: repoFullName || matched?.fullName || ''
    });
    const branchReviewMap = new Map(savedBranchReviews.map((r) => [r.branch, r]));

    const savedPrReviews = getPullRequestReviewsForRepo({
      userKey,
      provider,
      repoId: matched?.id || repoId,
      repoFullName: repoFullName || matched?.fullName || ''
    });
    const prReviewMap = new Map(savedPrReviews.map((r) => [String(r.prNumber), r]));

    const branchItems = liveBranches.map((br) => {
      const rev = branchReviewMap.get(br) || null;
      const metrics = deriveSummaryMetricsFromStoredReport(rev?.report);
      const history = getReviewHistory({
        reviewType: 'branch',
        userKey,
        provider,
        repoId: matched?.id || repoId,
        branch: br
      });
      return {
        id: br,
        name: br,
        isDefault: br === defBranch,
        reviewed: Boolean(metrics),
        reviewedAt: rev?.updatedAt || null,
        totalIssues: rev?.report?.effortEstimate?.totalIssues ?? null,
        historyCount: history.length,
        metrics
      };
    });

    const prItems = livePrs.map((pr) => {
      const rev = prReviewMap.get(String(pr.number)) || null;
      const metrics = deriveSummaryMetricsFromStoredReport(rev?.report);
      const history = getReviewHistory({
        reviewType: 'pr',
        userKey,
        provider,
        repoId: matched?.id || repoId,
        branch: pr.baseBranch || defBranch,
        prNumber: String(pr.number)
      });
      return {
        id: String(pr.number),
        number: String(pr.number),
        title: pr.title,
        state: pr.state,
        author: pr.author,
        headBranch: pr.headBranch,
        baseBranch: pr.baseBranch,
        htmlUrl: pr.htmlUrl,
        reviewed: Boolean(metrics),
        reviewedAt: rev?.updatedAt || null,
        totalIssues: rev?.report?.effortEstimate?.totalIssues ?? null,
        historyCount: history.length,
        metrics
      };
    });

    const prIdsSeen = new Set(prItems.map((p) => p.id));
    for (const rev of savedPrReviews) {
      if (!prIdsSeen.has(String(rev.prNumber))) {
        const metrics = deriveSummaryMetricsFromStoredReport(rev.report);
        prItems.push({
          id: String(rev.prNumber),
          number: String(rev.prNumber),
          title: rev.prTitle || `Pull Request #${rev.prNumber}`,
          state: 'reviewed',
          author: rev.report?.pr?.author || 'unknown',
          headBranch: rev.report?.pr?.headBranch || '',
          baseBranch: rev.branch,
          htmlUrl: rev.report?.pr?.htmlUrl || '',
          reviewed: Boolean(metrics),
          reviewedAt: rev.updatedAt,
          totalIssues: rev.report?.effortEstimate?.totalIssues ?? null,
          metrics
        });
      }
    }

    res.json({
      branches: branchItems,
      pullRequests: prItems
    });
  } catch (err) {
    console.error('[RefactorPilot Summary Error]', err);
    res.status(500).json({ error: err.message || 'Failed to compute codebase summary metrics.' });
  }
});

const server = app.listen(PORT, () => {
  console.log(`[AI Technical Debt Inspector] Backend running on http://localhost:${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n\x1b[31m[Server Error] Port ${PORT} is already in use by another process.\x1b[0m`);
    console.error(`- Run 'npm run free-port' or terminate the existing process using port ${PORT}.`);
    console.error(`- Or set a custom port: PORT=5002 npm start\n`);
    process.exit(1);
  } else {
    console.error('[Server Error]', err);
    process.exit(1);
  }
});
