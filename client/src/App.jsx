import React, { useState, useEffect, useRef } from 'react';
import Navbar from './components/Navbar';
import LandingPage from './components/LandingPage';
import Dashboard from './components/Dashboard';
import AuthModal from './components/AuthModal';
import Sidebar from './components/Sidebar';
import Workspaces from './components/Workspaces';
import Docs from './components/Docs';
import RefactorPilot from './components/RefactorPilot';

export default function App() {
  // Navigation & View state
  const [currentView, setCurrentView] = useState('landing'); // 'landing' | 'dashboard' | 'workspaces' | 'refactor-pilot' | 'docs'
  const [activeRefactorRepo, setActiveRefactorRepo] = useState(null);
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved = localStorage.getItem('ai_inspector_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Auth Modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login'); // 'login' | 'signup'
  const [externalRedWarning, setExternalRedWarning] = useState(null);
  const [externalAuthError, setExternalAuthError] = useState(null);
  const [githubCallbackNotice, setGithubCallbackNotice] = useState(null);

  // Handle redirects from Google OAuth & GitHub App Installation callbacks
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    const githubStatus = params.get('github');
    const githubError = params.get('github_error');
    const provider = params.get('provider');
    const providerStatus = params.get('status');
    const providerError = params.get('provider_error');

    if (params.get('auth') === 'success') {
      const userRaw = params.get('user');
      if (userRaw) {
        try {
          const userObj = JSON.parse(decodeURIComponent(userRaw));
          setCurrentUser(userObj);
          localStorage.setItem('ai_inspector_user', JSON.stringify(userObj));
          setCurrentView('workspaces');
        } catch (e) {
          console.error('[OAuth Callback Error]', e);
          setExternalAuthError('Failed to parse Google login response. Please try again.');
          setAuthModalMode('login');
          setAuthModalOpen(true);
        }
      }
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (oauthError) {
      setExternalAuthError(`Google Sign-In failed: ${oauthError}`);
      setAuthModalMode('login');
      setAuthModalOpen(true);
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (githubStatus === 'connected') {
      setCurrentView('workspaces');
      setGithubCallbackNotice({ type: 'success', message: 'GitHub App connected and repositories synced.' });
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('ai_debt_inspector_provider_sync');
          ch.postMessage({ type: 'provider-synced', provider: 'github', ts: Date.now() });
          ch.close();
        }
        localStorage.setItem('ai_debt_inspector_provider_sync_ts', JSON.stringify({ provider: 'github', ts: Date.now() }));
      } catch {
        // Ignore cross-tab notification errors
      }
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (githubError) {
      setCurrentView('workspaces');
      setGithubCallbackNotice({ type: 'error', message: githubError });
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (provider && providerStatus === 'connected') {
      const label = provider === 'gitlab' ? 'GitLab' : provider === 'bitbucket' ? 'Bitbucket' : 'Git Provider';
      setCurrentView('workspaces');
      setGithubCallbackNotice({ type: 'success', message: `${label} connected and repositories synced.` });
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('ai_debt_inspector_provider_sync');
          ch.postMessage({ type: 'provider-synced', provider, ts: Date.now() });
          ch.close();
        }
        localStorage.setItem('ai_debt_inspector_provider_sync_ts', JSON.stringify({ provider, ts: Date.now() }));
      } catch {
        // Ignore cross-tab notification errors
      }
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (provider && providerError) {
      setCurrentView('workspaces');
      setGithubCallbackNotice({ type: 'error', message: providerError });
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // Core Inspection Dashboard State (Preserved exactly as shown in screenshot)
  const [repoUrl, setRepoUrl] = useState('https://github.com/acube-ai/legacy-auth-service');
  const [branch, setBranch] = useState('main');
  const [isScanning, setIsScanning] = useState(false);
  const [activeStep, setActiveStep] = useState(4); // 4 = all agents ready
  const [scanError, setScanError] = useState(null);
  const scanAbortRef = useRef(false);
  const userKey = currentUser?.id ? `user_${currentUser.id}` : 'default';

  useEffect(() => {
    return () => {
      scanAbortRef.current = true;
    };
  }, []);

  const [scanResults, setScanResults] = useState({
    codeHealthIndex: 42,
    cyclomaticComplexityAvg: 16.4,
    technicalDebtHours: 36.5,
    summary: {
      highIssues: 3,
      mediumIssues: 5,
      lowIssues: 2,
      totalIssues: 10
    },
    comprehensionSummary: "The inspected codebase exhibits significant architectural debt in routes/auth.js. A single 500-line route handler serves as a 'God Class' managing user validation, direct database queries, token encryption, and external notifications simultaneously. Furthermore, database credentials and JWT signing keys are exposed in plaintext.",
    codeDiff: {
      fileName: 'routes/auth.js → src/modules/auth/*',
      originalTitle: 'Original Debt Code (Monolithic & Vulnerable)',
      refactoredTitle: 'Refactored Modular Code (Clean Architecture & Secure)',
      originalCode: `// routes/auth.js (Original Legacy Debt Code)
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

module.exports = router;`,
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
  });

  // Handler to trigger real backend scan & poll progress until completion
  const handleStartScan = async (overrideRepoUrl, overrideBranch, overrideSampleCode) => {
    const targetRepoUrl = typeof overrideRepoUrl === 'string' ? overrideRepoUrl : repoUrl;
    const targetBranch = typeof overrideBranch === 'string' ? overrideBranch : branch;

    scanAbortRef.current = true;
    await new Promise((r) => setTimeout(r, 0));
    scanAbortRef.current = false;

    setIsScanning(true);
    setScanError(null);
    setActiveStep(0); // Start Scanner

    try {
      const startRes = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: targetRepoUrl,
          branch: targetBranch,
          userKey,
          ...(overrideSampleCode ? { sampleCode: overrideSampleCode } : {})
        })
      });

      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.scanId) {
        throw new Error(startData.error || 'Failed to initiate repository scan.');
      }

      // Poll GET /api/scan/:id every ~1s until completed or failed
      for (let attempt = 0; attempt < 90; attempt += 1) {
        if (scanAbortRef.current) return;
        await new Promise((r) => setTimeout(r, 1000));
        if (scanAbortRef.current) return;

        const pollRes = await fetch(`/api/scan/${encodeURIComponent(startData.scanId)}`);
        const pollData = await pollRes.json().catch(() => ({}));
        if (!pollRes.ok) {
          throw new Error(pollData.error || 'Failed to retrieve scan status.');
        }

        if (typeof pollData.activeAgentIndex === 'number') {
          setActiveStep(pollData.activeAgentIndex);
        }

        if (pollData.status === 'completed') {
          if (pollData.results) {
            setScanResults(pollData.results);
          }
          if (pollData.branch && pollData.branch !== targetBranch) {
            setBranch(pollData.branch);
          }
          setActiveStep(4);
          setIsScanning(false);
          return;
        }

        if (pollData.status === 'failed') {
          throw new Error(pollData.error || 'Repository inspection failed.');
        }
      }

      throw new Error('Scan timed out while waiting for analysis results.');
    } catch (err) {
      if (!scanAbortRef.current) {
        setScanError(err.message || 'Unable to inspect repository. Verify backend and repository access.');
        setActiveStep(4);
        setIsScanning(false);
      }
    }
  };

  const handleLoadDemo = async () => {
    const demoUrl = 'https://github.com/acube-ai/legacy-auth-service';
    setRepoUrl(demoUrl);
    setBranch('main');
    let sampleCode = '';
    try {
      const demos = await fetch('/api/demo-projects').then((r) => (r.ok ? r.json() : []));
      sampleCode = demos?.[0]?.sampleCode || '';
    } catch {
      sampleCode = '';
    }
    handleStartScan(demoUrl, 'main', sampleCode || undefined);
  };

  // Auth Modal triggers
  const handleOpenLogin = () => {
    setAuthModalMode('login');
    setExternalRedWarning(null);
    setExternalAuthError(null);
    setAuthModalOpen(true);
  };

  const handleOpenSignup = () => {
    setAuthModalMode('signup');
    setExternalRedWarning(null);
    setExternalAuthError(null);
    setAuthModalOpen(true);
  };

  const handleAuthSuccess = (user) => {
    setCurrentUser(user);
    try {
      localStorage.setItem('ai_inspector_user', JSON.stringify(user));
    } catch {
      // ignore
    }
    setCurrentView('workspaces');
  };

  const handleOpenRefactorPilot = (repo, selectedBranch) => {
    if (!repo) return;
    const resolvedBranch = selectedBranch || repo.selectedBranch || repo.defaultBranch || 'main';
    if (repo.url) setRepoUrl(repo.url);
    setBranch(resolvedBranch);
    setActiveRefactorRepo({ ...repo, activeBranch: resolvedBranch });
    setCurrentView('refactor-pilot');
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setActiveRefactorRepo(null);
    try {
      localStorage.removeItem('ai_inspector_user');
    } catch {
      // ignore
    }
    setCurrentView('landing');
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#0d1117] text-[#24292f] dark:text-[#c9d1d9] flex flex-col font-sans transition-colors duration-200">
      
      {currentView === 'landing' ? (
        /* ==================== LANDING PAGE VIEW ==================== */
        <LandingPage
          onOpenLogin={handleOpenLogin}
          onOpenSignup={handleOpenSignup}
          onOpenDocs={() => setCurrentView('docs')}
          onDirectAccess={() => setCurrentView('workspaces')}
        />
      ) : currentView === 'docs' ? (
        /* ==================== DOCUMENTATION VIEW (NO SIDEBAR) ==================== */
        <Docs
          onBackToLanding={() => setCurrentView('landing')}
          onOpenLogin={handleOpenLogin}
          onOpenSignup={handleOpenSignup}
          onDirectAccess={() => setCurrentView('workspaces')}
        />
      ) : (
        /* ==================== AUTHENTICATED WORKSPACE & DASHBOARD ==================== */
        <div className="flex-1 flex flex-col min-h-screen bg-white dark:bg-[#0d1117] transition-colors duration-200">
          {/* Full-width Top Navbar (spans 100% across the top) */}
          <Navbar
            currentUser={currentUser}
            onLogout={handleLogout}
            onBackToLanding={() => setCurrentView('landing')}
          />

          {/* Workspace Area: Sidebar on the left + Main Content */}
          <div className="flex-1 flex relative">
            {/* Left Hover Expandable Sidebar (Mounted cleanly below the Navbar at top-[65px]) */}
            <Sidebar
              currentView={currentView}
              onViewChange={setCurrentView}
              currentUser={currentUser}
              onLogout={handleLogout}
            />

            {/* Main Content Area (Offset with pl-16 for collapsed sidebar) */}
            <main className="flex-1 pl-16 min-w-0 transition-all duration-300 bg-white dark:bg-[#0d1117]">
              <div className={currentView === 'dashboard' ? 'contents' : 'hidden'} aria-hidden={currentView !== 'dashboard'}>
                <Dashboard
                  repoUrl={repoUrl}
                  setRepoUrl={setRepoUrl}
                  branch={branch}
                  setBranch={setBranch}
                  onStartScan={handleStartScan}
                  isScanning={isScanning}
                  onLoadDemo={handleLoadDemo}
                  activeStep={activeStep}
                  scanResults={scanResults}
                  scanError={scanError}
                />
              </div>
              <div className={currentView === 'workspaces' ? 'contents' : 'hidden'} aria-hidden={currentView !== 'workspaces'}>
                <Workspaces
                  currentRepoUrl={repoUrl}
                  currentUser={currentUser}
                  githubNotice={githubCallbackNotice}
                  onClearGithubNotice={() => setGithubCallbackNotice(null)}
                  onOpenRefactorPilot={handleOpenRefactorPilot}
                  onLaunchInspect={(selectedRepoUrl, selectedBranch) => {
                    setRepoUrl(selectedRepoUrl);
                    setBranch(selectedBranch);
                    setCurrentView('dashboard');
                    handleStartScan(selectedRepoUrl, selectedBranch);
                  }}
                />
              </div>
              {currentView === 'refactor-pilot' && activeRefactorRepo && (
                <RefactorPilot
                  key={`${activeRefactorRepo.provider || 'github'}-${activeRefactorRepo.id || activeRefactorRepo.fullName}`}
                  repo={activeRefactorRepo}
                  userKey={userKey}
                  onBack={() => {
                    setActiveRefactorRepo(null);
                    setCurrentView('workspaces');
                  }}
                />
              )}
            </main>
          </div>
        </div>
      )}

      {/* Auth Modal (Sign-Up / Log-In with Bcrypt & Red Warning Routing) */}
      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
        externalRedWarning={externalRedWarning}
        onClearExternalWarning={() => setExternalRedWarning(null)}
        externalError={externalAuthError}
        onClearExternalError={() => setExternalAuthError(null)}
      />

    </div>
  );
}
