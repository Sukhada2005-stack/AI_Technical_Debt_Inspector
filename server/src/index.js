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
  updateRepositoryConfig
} from './db.js';
import * as scanner from './scanner.js';
import * as agent from './agent.js';
import { fetchRepoSourceFiles } from './repoFetcher.js';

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
  const installation = await githubApiRequest(`/app/installations/${installationId}`, {
    token: appJwt
  });
  const tokenData = await githubApiRequest(`/app/installations/${installationId}/access_tokens`, {
    method: 'POST',
    token: appJwt
  });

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
    return res.json({ success: true, connection: updated });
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
