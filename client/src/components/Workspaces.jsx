import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Github, 
  GitBranch, 
  FolderGit2, 
  CheckCircle2, 
  ExternalLink, 
  RefreshCw, 
  Search, 
  Terminal, 
  ShieldCheck, 
  ArrowRight, 
  Check, 
  AlertCircle, 
  Play, 
  Settings,
  Lock,
  Globe,
  Sparkles,
  Unlink,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Clock,
  Archive
} from 'lucide-react';

function ProviderIcon({ provider, className = 'w-4 h-4' }) {
  if (provider === 'gitlab') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path fill="#FC6D26" d="M22.65 14.39L12 22.13 1.35 14.39a.84.84 0 0 1-.3-.94l1.22-3.78 2.44-7.51A.42.42 0 0 1 5.48 2h.06a.43.43 0 0 1 .41.3l2.43 7.51h7.24l2.43-7.51a.43.43 0 0 1 .41-.3h.06a.42.42 0 0 1 .41.16l2.44 7.51 1.22 3.78c.08.26 0 .58-.24.94z" />
      </svg>
    );
  }
  if (provider === 'bitbucket') {
    return (
      <svg className={`${className} text-blue-500`} viewBox="0 0 24 24" fill="currentColor">
        <path d="M.778 1.213a.768.768 0 0 0-.768.892l3.262 19.81c.084.5.517.868 1.022.873H19.95a.772.772 0 0 0 .77-.646l3.27-20.036a.77.77 0 0 0-.77-.893H.778zM14.52 14.71H9.462L8.27 8.085h7.45l-1.2 6.626z" />
      </svg>
    );
  }
  return <Github className={className} />;
}

const PROVIDER_META = {
  github: {
    label: 'GitHub',
    envHint: 'GITHUB_APP_SLUG, GITHUB_APP_ID, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, and GITHUB_PRIVATE_KEY (or GITHUB_PRIVATE_KEY_PATH)'
  },
  gitlab: {
    label: 'GitLab',
    envHint: 'GITLAB_CLIENT_ID and GITLAB_CLIENT_SECRET'
  },
  bitbucket: {
    label: 'Bitbucket',
    envHint: 'BITBUCKET_CLIENT_ID and BITBUCKET_CLIENT_SECRET'
  }
};

export default function Workspaces({
  onLaunchInspect,
  onOpenRefactorPilot,
  currentRepoUrl = '',
  currentUser = null,
  githubNotice = null,
  onClearGithubNotice
}) {
  const userKey = currentUser?.id ? `user_${currentUser.id}` : 'default';

  // Active Tab
  const [activeTab, setActiveTab] = useState('git-provider'); // 'git-provider' | 'public-repo'

  // Multi-provider Connections State (GitHub, GitLab, Bitbucket)
  const [providerConnections, setProviderConnections] = useState({
    github: null,
    gitlab: null,
    bitbucket: null
  });
  const [providerConfigured, setProviderConfigured] = useState({
    github: true,
    gitlab: false,
    bitbucket: false
  });
  const [activeProviderView, setActiveProviderView] = useState('github'); // 'github' | 'gitlab' | 'bitbucket'
  const [repoProviderFilter, setRepoProviderFilter] = useState('all'); // 'all' | 'github' | 'gitlab' | 'bitbucket'
  const [isLoadingConnection, setIsLoadingConnection] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState(githubNotice || null);
  const [credentialsMenuOpen, setCredentialsMenuOpen] = useState(false);
  const [credentialDetailProvider, setCredentialDetailProvider] = useState(null);

  // Permission Scope synced from GitHub App ('all' | 'select')
  const [permissionScope, setPermissionScope] = useState('all');

  // Search filter
  const [searchQuery, setSearchQuery] = useState('');

  // Selected Repository for Configuration (Render-style drawer/panel)
  const [selectedRepo, setSelectedRepo] = useState(null);

  // Configuration Form State for Selected Repository
  const [branch, setBranch] = useState('main');
  const [rootDir, setRootDir] = useState('/');
  const [buildCommand, setBuildCommand] = useState('npm install');
  const [startCommand, setStartCommand] = useState('npm start');
  const [autoPrEnabled, setAutoPrEnabled] = useState(true);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Connected repositories catalog (persisted in SQLite across all connected providers)
  const [repositories, setRepositories] = useState([]);

  // External Public Git Repository & Archives state (persisted independently in SQLite)
  const [publicRepoUrl, setPublicRepoUrl] = useState('');
  const [isConnectingPublic, setIsConnectingPublic] = useState(false);
  const [publicConnectError, setPublicConnectError] = useState(null);
  const [archivedPublicRepos, setArchivedPublicRepos] = useState([]);
  const [isLoadingArchives, setIsLoadingArchives] = useState(false);
  const [deletingArchiveId, setDeletingArchiveId] = useState(null);
  const workspaceRootRef = useRef(null);

  const githubConnection = providerConnections.github;
  const isGitHubConnected = Boolean(githubConnection);
  const connectedProviderKeys = ['github', 'gitlab', 'bitbucket'].filter((p) => Boolean(providerConnections[p]));
  const hasAnyConnection = connectedProviderKeys.length > 0;
  const activeConnection = providerConnections[activeProviderView] || null;

  useEffect(() => {
    if (githubNotice) {
      setStatusFeedback(githubNotice);
    }
  }, [githubNotice]);

  const lastSyncRef = useRef(0);
  const pendingExternalSyncRef = useRef(null);
  const returnSyncInFlightRef = useRef(false);
  const repositoriesCountRef = useRef(0);
  const delayedRecheckTimerRef = useRef(null);

  const applyConnectionsPayload = useCallback((data) => {
    if (!data) return;
    if (data.configured) {
      setProviderConfigured(data.configured);
    }
    if (data.connections) {
      const nextConns = {
        github: data.connections?.github || null,
        gitlab: data.connections?.gitlab || null,
        bitbucket: data.connections?.bitbucket || null
      };
      setProviderConnections(nextConns);

      if (nextConns.github) {
        setPermissionScope(nextConns.github.repositorySelection === 'selected' ? 'select' : 'all');
      } else {
        setPermissionScope('all');
      }

      // Auto-select first connected provider tab if current one isn't connected
      setActiveProviderView((prev) => {
        if (nextConns[prev]) return prev;
        const first = ['github', 'gitlab', 'bitbucket'].find((p) => Boolean(nextConns[p]));
        return first || 'github';
      });
    }
    if (Array.isArray(data.repositories)) {
      setRepositories(data.repositories);
      repositoriesCountRef.current = data.repositories.length;
    }
    lastSyncRef.current = Date.now();
  }, []);

  const loadProviderConnections = useCallback(async ({ silent = false, sync = false } = {}) => {
    if (!silent) setIsLoadingConnection(true);
    try {
      const syncParam = sync ? '&sync=1' : '';
      const res = await fetch(`/api/providers/connections?userKey=${encodeURIComponent(userKey)}${syncParam}`);
      if (!res.ok) throw new Error('Failed to load Git provider connections.');
      const data = await res.json();
      applyConnectionsPayload(data);
    } catch (err) {
      console.error('[Workspaces Providers Load Error]', err);
    } finally {
      if (!silent) setIsLoadingConnection(false);
    }
  }, [userKey, applyConnectionsPayload]);

  useEffect(() => {
    loadProviderConnections();
  }, [loadProviderConnections]);

  const loadPublicRepositories = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsLoadingArchives(true);
    try {
      const res = await fetch(`/api/public-repositories?userKey=${encodeURIComponent(userKey)}`);
      if (!res.ok) throw new Error('Failed to load public repository archives.');
      const data = await res.json();
      setArchivedPublicRepos(Array.isArray(data.repositories) ? data.repositories : []);
    } catch (err) {
      console.error('[Public Archives Load Error]', err);
    } finally {
      if (!silent) setIsLoadingArchives(false);
    }
  }, [userKey]);

  useEffect(() => {
    loadPublicRepositories();
  }, [loadPublicRepositories]);

  useEffect(() => {
    if (activeTab === 'public-repo') {
      loadPublicRepositories({ silent: true });
    }
  }, [activeTab, loadPublicRepositories]);

  // Refresh public archives silently whenever Workspaces becomes visible again (e.g. returning from RefactorPilot)
  useEffect(() => {
    const el = workspaceRootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    let wasHidden = false;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          wasHidden = true;
        } else if (wasHidden) {
          wasHidden = false;
          loadPublicRepositories({ silent: true });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadPublicRepositories]);

  // Listen for instant cross-tab OAuth/App installation completions from the redirected tab
  useEffect(() => {
    const onExternalCallbackDone = () => {
      pendingExternalSyncRef.current = null;
      loadProviderConnections({ silent: true });
    };

    let channel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel('ai_debt_inspector_provider_sync');
        channel.onmessage = (event) => {
          if (event?.data?.type === 'provider-synced') {
            onExternalCallbackDone();
          }
        };
      } catch {
        channel = null;
      }
    }

    const onStorage = (e) => {
      if (e.key === 'ai_debt_inspector_provider_sync_ts') {
        onExternalCallbackDone();
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      if (channel) channel.close();
      window.removeEventListener('storage', onStorage);
      if (delayedRecheckTimerRef.current) {
        clearTimeout(delayedRecheckTimerRef.current);
      }
    };
  }, [loadProviderConnections]);

  // Sync immediately in a single roundtrip when returning from an external provider configuration tab
  useEffect(() => {
    if (!hasAnyConnection) return;

    const runSingleRoundtripSync = async (provider, previousCount) => {
      const res = await fetch(`/api/providers/${provider}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userKey })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.repositories) {
        applyConnectionsPayload(data);
        return data.repositories.length;
      }
      await loadProviderConnections({ silent: true });
      return previousCount;
    };

    const handleReturnToTab = async () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      const pendingProvider = pendingExternalSyncRef.current;
      if (!pendingProvider || returnSyncInFlightRef.current) return;

      pendingExternalSyncRef.current = null;
      returnSyncInFlightRef.current = true;
      setIsSyncing(true);
      const countBefore = repositoriesCountRef.current;

      try {
        const countAfter = await runSingleRoundtripSync(pendingProvider, countBefore);
        // GitHub's /installation/repositories cache can lag ~1s right after clicking Save; do one quiet follow-up sync if unchanged
        if (pendingProvider === 'github' && countAfter === countBefore) {
          if (delayedRecheckTimerRef.current) clearTimeout(delayedRecheckTimerRef.current);
          delayedRecheckTimerRef.current = setTimeout(async () => {
            try {
              await runSingleRoundtripSync('github', countAfter);
            } catch {
              // Ignore silent follow-up error
            }
          }, 1400);
        }
      } catch (err) {
        console.warn(`[${pendingProvider} Return-Sync Warning]`, err);
        loadProviderConnections({ silent: true });
      } finally {
        returnSyncInFlightRef.current = false;
        setIsSyncing(false);
      }
    };

    window.addEventListener('focus', handleReturnToTab);
    document.addEventListener('visibilitychange', handleReturnToTab);
    return () => {
      window.removeEventListener('focus', handleReturnToTab);
      document.removeEventListener('visibilitychange', handleReturnToTab);
    };
  }, [hasAnyConnection, userKey, applyConnectionsPayload, loadProviderConnections]);

  // Group repositories by owner/workspace for a given provider (Render Accounts & Orgs panel)
  const getOwnerBreakdown = (provider) => {
    const counts = new Map();
    const conn = providerConnections[provider];
    const providerRepos = repositories.filter((r) => (r.provider || 'github') === provider);
    for (const repo of providerRepos) {
      const owner = repo.owner || conn?.accountLogin || PROVIDER_META[provider].label;
      counts.set(owner, (counts.get(owner) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([owner, count]) => ({ owner, count }));
  };

  // Initiate OAuth / App installation for GitHub, GitLab, or Bitbucket
  const handleConnectProvider = async (provider) => {
    setStatusFeedback(null);
    if (onClearGithubNotice) onClearGithubNotice();
    try {
      const res = await fetch('/api/providers/status');
      const data = await res.json().catch(() => ({}));
      const isReady = Boolean(data?.[provider]?.configured);
      if (!res.ok || !isReady) {
        setProviderConfigured((prev) => ({ ...prev, [provider]: false }));
        setStatusFeedback({
          type: 'error',
          message: `${PROVIDER_META[provider].label} is not configured yet. Add ${PROVIDER_META[provider].envHint} in server/.env, then restart the backend.`
        });
        return;
      }
      window.location.href = `/api/${provider}/connect?userKey=${encodeURIComponent(userKey)}`;
    } catch {
      setStatusFeedback({
        type: 'error',
        message: 'Cannot reach the backend server. Please ensure the backend server is running.'
      });
    }
  };

  // Sync latest repositories & permission scope for a provider
  const handleSyncProvider = async (provider = activeProviderView) => {
    setIsSyncing(true);
    setStatusFeedback(null);
    if (onClearGithubNotice) onClearGithubNotice();
    try {
      const res = await fetch(`/api/providers/${provider}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userKey })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await loadProviderConnections({ silent: true });
        throw new Error(data.error || `Failed to sync repositories from ${PROVIDER_META[provider].label}.`);
      }
      if (data.repositories) {
        applyConnectionsPayload(data);
      } else {
        await loadProviderConnections({ silent: true });
      }
      setStatusFeedback({
        type: 'success',
        message: `Synced ${data.connection?.repos?.length || 0} repositories from ${PROVIDER_META[provider].label}.`
      });
    } catch (err) {
      setStatusFeedback({ type: 'error', message: err.message });
    } finally {
      setIsSyncing(false);
    }
  };

  // Disconnect provider credential (also deletes its repositories from DB)
  const handleDisconnectProvider = async (provider) => {
    setStatusFeedback(null);
    if (onClearGithubNotice) onClearGithubNotice();
    try {
      const res = await fetch(`/api/providers/${provider}/disconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userKey })
      });
      if (!res.ok) throw new Error(`Failed to disconnect ${PROVIDER_META[provider].label} credential.`);
      setCredentialDetailProvider(null);
      setCredentialsMenuOpen(false);
      await loadProviderConnections({ silent: true });
      setStatusFeedback({
        type: 'success',
        message: `${PROVIDER_META[provider].label} credential disconnected and removed from workspace database.`
      });
    } catch (err) {
      setStatusFeedback({ type: 'error', message: err.message });
    }
  };

  // Filter repositories based on search, provider filter, and scope
  const filteredRepos = repositories.filter((repo) => {
    const repoProvider = repo.provider || 'github';
    if (repoProviderFilter !== 'all' && repoProvider !== repoProviderFilter) {
      return false;
    }
    const matchesSearch =
      repo.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (repo.language || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (repo.description || '').toLowerCase().includes(searchQuery.toLowerCase());

    if (repoProvider === 'github' && permissionScope === 'select') {
      return matchesSearch && repo.grantedInScope !== false;
    }
    return matchesSearch;
  });

  // Select repo to open configuration modal
  const handleSelectRepo = (repo) => {
    setSelectedRepo(repo);
    setBranch(repo.selectedBranch || repo.defaultBranch || 'main');
    setRootDir(repo.rootDir || '/');
    setBuildCommand(repo.buildCommand || 'npm install');
    setStartCommand(repo.startCommand || 'npm start');
    setAutoPrEnabled(repo.autoPrEnabled !== false);
    setSaveSuccess(false);
  };

  // Toggle granted in scope for 'select' scope mode
  const handleToggleRepoScope = (repoId) => {
    setRepositories((prev) =>
      prev.map((r) => (r.id === repoId ? { ...r, grantedInScope: !r.grantedInScope } : r))
    );
  };

  // Save configuration persistently to database
  const handleSaveConfig = async () => {
    if (!selectedRepo) return null;
    setIsSavingConfig(true);
    try {
      const provider = selectedRepo.provider || 'github';
      const res = await fetch(
        `/api/repositories/${encodeURIComponent(provider)}/${encodeURIComponent(selectedRepo.id)}/config`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userKey,
            selectedBranch: branch,
            rootDir,
            buildCommand,
            startCommand,
            autoPrEnabled
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save repository configuration.');
      }
      const savedRepo = data.repository;
      setRepositories((prev) =>
        prev.map((r) =>
          r.id === selectedRepo.id && (r.provider || 'github') === provider
            ? { ...r, ...savedRepo }
            : r
        )
      );
      setSelectedRepo((prev) => (prev ? { ...prev, ...savedRepo } : prev));
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      return savedRepo;
    } catch (err) {
      setStatusFeedback({ type: 'error', message: err.message });
      return null;
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Connect & inspect an external public repository URL (stored in DB, opens RefactorPilot)
  const handleConnectPublicRepo = async (e) => {
    if (e) e.preventDefault();
    const trimmed = publicRepoUrl.trim();
    if (!trimmed) {
      setPublicConnectError('Please enter a valid public GitHub, GitLab, or Bitbucket repository URL.');
      return;
    }

    setIsConnectingPublic(true);
    setPublicConnectError(null);
    try {
      const res = await fetch('/api/public-repositories/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userKey, repoUrl: trimmed })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.repository) {
        throw new Error(data.error || 'Could not inspect this public repository URL.');
      }
      setPublicRepoUrl('');
      if (onOpenRefactorPilot) {
        onOpenRefactorPilot(data.repository, data.repository.defaultBranch || 'main');
      } else if (onLaunchInspect) {
        onLaunchInspect(data.repository.url, data.repository.defaultBranch || 'main');
      }
    } catch (err) {
      setPublicConnectError(err.message);
    } finally {
      setIsConnectingPublic(false);
    }
  };

  // Delete an archived public repository card and discard all its DB reviews
  const handleDeletePublicArchive = async (repoId) => {
    setDeletingArchiveId(repoId);
    setStatusFeedback(null);
    try {
      const res = await fetch(
        `/api/public-repositories/${encodeURIComponent(repoId)}?userKey=${encodeURIComponent(userKey)}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete archived public repository.');
      }
      if (Array.isArray(data.repositories)) {
        setArchivedPublicRepos(data.repositories);
      } else {
        setArchivedPublicRepos((prev) => prev.filter((r) => r.id !== repoId));
      }
    } catch (err) {
      setPublicConnectError(err.message);
    } finally {
      setDeletingArchiveId(null);
    }
  };

  // Direct to repository's RefactorPilot space (saves config first)
  const handleTriggerInspection = async () => {
    if (!selectedRepo) return;
    const savedRepo = await handleSaveConfig();
    const targetRepo = savedRepo || selectedRepo;
    setSelectedRepo(null);
    if (onOpenRefactorPilot) {
      onOpenRefactorPilot(targetRepo, branch);
    } else if (onLaunchInspect) {
      onLaunchInspect(targetRepo.url, branch);
    }
  };

  return (
    <div ref={workspaceRootRef} className="flex-1 bg-white dark:bg-[#0d1117] text-[#24292f] dark:text-[#c9d1d9] p-4 sm:p-6 lg:p-8 overflow-y-auto transition-colors duration-200">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#d0d7de] dark:border-[#30363d] pb-6">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40 mb-2">
              <FolderGit2 className="w-3.5 h-3.5" />
              <span>Git Workspace Hub</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#24292f] dark:text-white tracking-tight font-sans">
              Workspaces & Repositories
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] text-xs font-mono text-[#24292f] dark:text-slate-300">
              <span className={`w-2 h-2 rounded-full ${hasAnyConnection ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`}></span>
              <span>
                Git Providers:{' '}
                <strong className={hasAnyConnection ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {isLoadingConnection
                    ? 'Checking...'
                    : hasAnyConnection
                    ? `${connectedProviderKeys.length} Active`
                    : 'Not Connected'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Render-Style Provider Tabs */}
        <div className="flex items-center gap-2 border-b border-[#d0d7de] dark:border-[#30363d] pb-1 text-xs font-mono">
          <button
            onClick={() => setActiveTab('git-provider')}
            className={`px-4 py-2.5 rounded-t-xl font-semibold transition-all relative ${
              activeTab === 'git-provider'
                ? 'text-blue-600 dark:text-blue-400 bg-[#f6f8fa] dark:bg-[#161b22] border-t border-x border-[#d0d7de] dark:border-[#30363d]'
                : 'text-[#57606a] dark:text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            Git Provider
            {activeTab === 'git-provider' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600"></span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('public-repo')}
            className={`px-4 py-2.5 rounded-t-xl font-semibold transition-all relative ${
              activeTab === 'public-repo'
                ? 'text-blue-600 dark:text-blue-400 bg-[#f6f8fa] dark:bg-[#161b22] border-t border-x border-[#d0d7de] dark:border-[#30363d]'
                : 'text-[#57606a] dark:text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
            }`}
          >
            Public Git Repository
            {activeTab === 'public-repo' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600"></span>
            )}
          </button>

        </div>

        {/* Tab 1: Render-Style Git Provider Section */}
        {activeTab === 'git-provider' && (
          <div className="space-y-6">
            
            {/* GitHub Connection Feedback Banner */}
            {statusFeedback && (
              <div
                className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
                  statusFeedback.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {statusFeedback.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>{statusFeedback.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFeedback(null);
                    if (onClearGithubNotice) onClearGithubNotice();
                  }}
                  className="text-xs opacity-70 hover:opacity-100 font-mono"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Git Provider Connection Box (Render Exact Reference) */}
            <div className="p-6 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] shadow-sm dark:shadow-xl dark:shadow-black/50">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-lg font-bold text-[#24292f] dark:text-white font-sans">
                    Connect Git provider
                  </h2>
                  <p className="text-xs sm:text-sm text-[#57606a] dark:text-slate-400 mt-1 font-sans">
                    Connect GitHub, GitLab, or Bitbucket to authorize and inspect repositories directly from your workspace.
                  </p>
                </div>

                {/* Render-style Credentials Dropdown Trigger */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setCredentialsMenuOpen(!credentialsMenuOpen);
                      setCredentialDetailProvider(null);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-mono font-semibold text-[#24292f] dark:text-slate-200 flex items-center gap-2 transition-colors"
                  >
                    <div className="flex items-center -space-x-1">
                      <ProviderIcon provider="github" className="w-3.5 h-3.5" />
                      <ProviderIcon provider="gitlab" className="w-3.5 h-3.5" />
                      <ProviderIcon provider="bitbucket" className="w-3.5 h-3.5" />
                    </div>
                    <span>Credentials ({connectedProviderKeys.length})</span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#57606a] dark:text-slate-400" />
                  </button>

                  {credentialsMenuOpen && (
                    <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] shadow-xl z-30 p-3 space-y-2.5">
                      {credentialDetailProvider && providerConnections[credentialDetailProvider] ? (
                        /* Drill-down view matching Render's Accounts & Orgs subpanel */
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            onClick={() => setCredentialDetailProvider(null)}
                            className="flex items-center gap-1.5 text-xs font-semibold text-[#24292f] dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 px-1 py-1"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            <span>Back</span>
                          </button>

                          <div className="pt-2 border-t border-[#d0d7de] dark:border-[#30363d] space-y-1.5 px-1">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-[#57606a] dark:text-slate-400">
                              Accounts &amp; Orgs
                            </div>
                            {getOwnerBreakdown(credentialDetailProvider).length > 0 ? (
                              getOwnerBreakdown(credentialDetailProvider).map((item) => (
                                <div key={item.owner} className="flex items-center justify-between text-xs font-mono text-[#24292f] dark:text-slate-200 py-0.5">
                                  <span className="flex items-center gap-1.5 truncate">
                                    <ProviderIcon provider={credentialDetailProvider} className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">{item.owner}</span>
                                  </span>
                                  <span className="text-[#57606a] dark:text-slate-400 shrink-0">{item.count} repos</span>
                                </div>
                              ))
                            ) : (
                              <div className="flex items-center justify-between text-xs font-mono text-[#24292f] dark:text-slate-200 py-0.5">
                                <span className="flex items-center gap-1.5">
                                  <ProviderIcon provider={credentialDetailProvider} className="w-3.5 h-3.5" />
                                  <span>{providerConnections[credentialDetailProvider].accountLogin}</span>
                                </span>
                                <span className="text-[#57606a] dark:text-slate-400">0 repos</span>
                              </div>
                            )}
                          </div>

                          <div className="pt-2 border-t border-[#d0d7de] dark:border-[#30363d] flex flex-col gap-1">
                            <a
                              href={
                                providerConnections[credentialDetailProvider].htmlUrl ||
                                `https://github.com/settings/installations/${providerConnections[credentialDetailProvider].installationId}`
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                pendingExternalSyncRef.current = credentialDetailProvider;
                              }}
                              className="w-full px-2 py-1.5 rounded-lg hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs text-blue-600 dark:text-blue-400 flex items-center gap-2"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Configure in {PROVIDER_META[credentialDetailProvider].label}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDisconnectProvider(credentialDetailProvider)}
                              className="w-full px-2 py-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2 text-left"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              <span>Disconnect credential</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Top-level Credentials List */
                        <>
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#57606a] dark:text-slate-400 px-1">
                            Connected Deployment Credentials
                          </div>

                          {connectedProviderKeys.length > 0 ? (
                            <div className="space-y-1">
                              {connectedProviderKeys.map((prov) => {
                                const conn = providerConnections[prov];
                                const repoCount = repositories.filter((r) => (r.provider || 'github') === prov).length;
                                return (
                                  <button
                                    key={prov}
                                    type="button"
                                    onClick={() => setCredentialDetailProvider(prov)}
                                    className="w-full p-2 rounded-lg bg-[#f6f8fa] dark:bg-[#0d1117] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] border border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between text-xs transition-colors"
                                  >
                                    <span className="flex items-center gap-2 font-semibold text-[#24292f] dark:text-white truncate">
                                      <ProviderIcon provider={prov} className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">{conn.accountLogin}</span>
                                    </span>
                                    <span className="flex items-center gap-1.5 text-[11px] font-mono text-[#57606a] dark:text-slate-400 shrink-0">
                                      <span>{repoCount} repos</span>
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="text-xs text-[#57606a] dark:text-slate-400 px-1 py-1">
                              No Git credentials connected yet.
                            </div>
                          )}

                          {['github', 'gitlab', 'bitbucket'].some((p) => !providerConnections[p]) && (
                            <div className="pt-2 border-t border-[#d0d7de] dark:border-[#30363d] flex flex-col gap-1">
                              {['github', 'gitlab', 'bitbucket']
                                .filter((p) => !providerConnections[p])
                                .map((prov) => (
                                  <button
                                    key={prov}
                                    type="button"
                                    onClick={() => {
                                      setCredentialsMenuOpen(false);
                                      handleConnectProvider(prov);
                                    }}
                                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-semibold text-[#24292f] dark:text-slate-200 flex items-center gap-2 text-left transition-colors"
                                  >
                                    <ProviderIcon provider={prov} className="w-3.5 h-3.5" />
                                    <span>Connect {PROVIDER_META[prov].label}</span>
                                  </button>
                                ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Provider Buttons (GitHub, GitLab, Bitbucket — Cursor Origin Removed) */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                {['github', 'gitlab', 'bitbucket'].map((prov) => {
                  const isConn = Boolean(providerConnections[prov]);
                  const isSelected = activeProviderView === prov;
                  return (
                    <button
                      key={prov}
                      type="button"
                      onClick={() => {
                        setActiveProviderView(prov);
                        if (!isConn) {
                          handleConnectProvider(prov);
                        } else {
                          setRepoProviderFilter(prov);
                        }
                      }}
                      disabled={isSyncing}
                      className={`px-5 py-3 rounded-xl border flex items-center gap-2.5 text-xs font-semibold font-sans transition-all ${
                        isConn
                          ? isSelected
                            ? 'bg-[#24292f] dark:bg-slate-900 border-violet-500/60 text-white shadow-md ring-1 ring-violet-500/40'
                            : 'bg-white dark:bg-[#0d1117] border-[#d0d7de] dark:border-slate-700 hover:border-blue-500 text-[#24292f] dark:text-slate-200'
                          : 'bg-white dark:bg-[#0d1117] border-[#d0d7de] dark:border-slate-700 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-slate-800/60 text-[#24292f] dark:text-slate-200'
                      }`}
                    >
                      <ProviderIcon provider={prov} className="w-4 h-4" />
                      <span>{isConn ? PROVIDER_META[prov].label : `Connect ${PROVIDER_META[prov].label}`}</span>
                      {isConn && (
                        <span className="text-[10px] font-mono text-emerald-500 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                          Connected
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {!activeConnection && !isLoadingConnection && (
                <div className="mt-6 pt-5 border-t border-[#d0d7de] dark:border-[#30363d] text-center space-y-2">
                  <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans">
                    Click <strong className="text-[#24292f] dark:text-white">Connect {PROVIDER_META[activeProviderView].label}</strong> above to authorize access to your {PROVIDER_META[activeProviderView].label} repositories.
                  </p>
                  {!providerConfigured[activeProviderView] && (
                    <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                      Setup required: add {PROVIDER_META[activeProviderView].envHint} in server/.env.
                    </p>
                  )}
                </div>
              )}

              {/* Connected Active Provider Status & Controls */}
              {activeConnection && (
                <div className="mt-6 pt-6 border-t border-[#d0d7de] dark:border-[#30363d] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#0d1117] p-4 rounded-xl border border-[#d0d7de] dark:border-slate-800">
                    <div className="flex items-center gap-3">
                      {activeConnection.accountAvatarUrl ? (
                        <img
                          src={activeConnection.accountAvatarUrl}
                          alt={activeConnection.accountLogin}
                          className="w-9 h-9 rounded-full border border-blue-500/40 object-cover"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-[#24292f] dark:text-white font-bold text-sm">
                          {(activeConnection.accountLogin || 'G')[0].toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="text-xs sm:text-sm font-semibold text-[#24292f] dark:text-white flex items-center gap-1.5">
                          <span>@{activeConnection.accountLogin}</span>
                          <span className="text-[#57606a] dark:text-slate-400 font-mono text-xs">
                            ({PROVIDER_META[activeProviderView].label}
                            {activeConnection.installationId ? ` · Installation #${activeConnection.installationId}` : ''})
                          </span>
                        </div>
                        <div className="text-[11px] text-[#57606a] dark:text-slate-400 font-mono flex items-center gap-1.5 mt-0.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                          <span>Authorized via {PROVIDER_META[activeProviderView].label} Integration</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSyncProvider(activeProviderView)}
                        disabled={isSyncing}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-mono text-[#24292f] dark:text-slate-200 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>{isSyncing ? 'Syncing...' : 'Sync Repos'}</span>
                      </button>

                      {activeConnection.htmlUrl && (
                        <a
                          href={activeConnection.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            pendingExternalSyncRef.current = activeProviderView;
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800/50 bg-blue-50 dark:bg-blue-950/30 text-xs font-mono text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <span>Configure on {PROVIDER_META[activeProviderView].label}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDisconnectProvider(activeProviderView)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/20 text-xs font-mono text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/40"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>Disconnect</span>
                      </button>
                    </div>
                  </div>

                  {/* Render-Style Permission Scope Section (for GitHub App) */}
                  {activeProviderView === 'github' && githubConnection && (
                    <div className="p-4 rounded-xl bg-white dark:bg-[#0d1117]/80 border border-[#d0d7de] dark:border-slate-800 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="text-xs font-mono font-semibold text-[#24292f] dark:text-slate-300 uppercase tracking-wider">
                          Repository Selection (Permission Scope)
                        </div>
                        <a
                          href={githubConnection.htmlUrl || `https://github.com/settings/installations/${githubConnection.installationId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            pendingExternalSyncRef.current = 'github';
                          }}
                          className="text-[11px] font-mono text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                        >
                          <span>Modify repository access on GitHub</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* Option 1: All Repositories */}
                        <label 
                          onClick={() => setPermissionScope('all')}
                          className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                            permissionScope === 'all'
                              ? 'bg-blue-50 dark:bg-blue-600/10 border-blue-400 dark:border-violet-500/50 shadow-sm ring-1 ring-blue-400/30 dark:ring-violet-500/30'
                              : 'bg-[#f6f8fa] dark:bg-[#161b22]/50 border-[#d0d7de] dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700'
                          }`}
                        >
                          <input
                            type="radio"
                            name="scope"
                            checked={permissionScope === 'all'}
                            onChange={() => setPermissionScope('all')}
                            className="mt-0.5 text-violet-600 focus:ring-violet-500"
                          />
                          <div>
                            <div className="text-xs font-semibold text-[#24292f] dark:text-white font-sans flex items-center gap-1.5">
                              <span>All repositories</span>
                              {githubConnection.repositorySelection === 'all' && (
                                <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 bg-blue-600/10 px-1.5 py-0.5 rounded">
                                  Active on GitHub
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#57606a] dark:text-slate-400 font-sans mt-0.5 leading-relaxed">
                              Grants permission to read, inspect ASTs, and analyze debt across all current and future repositories in your account.
                            </p>
                          </div>
                        </label>

                        {/* Option 2: Only Select Repositories */}
                        <label 
                          onClick={() => setPermissionScope('select')}
                          className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                            permissionScope === 'select'
                              ? 'bg-blue-50 dark:bg-blue-600/10 border-blue-400 dark:border-violet-500/50 shadow-sm ring-1 ring-blue-400/30 dark:ring-violet-500/30'
                              : 'bg-[#f6f8fa] dark:bg-[#161b22]/50 border-[#d0d7de] dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700'
                          }`}
                        >
                          <input
                            type="radio"
                            name="scope"
                            checked={permissionScope === 'select'}
                            onChange={() => setPermissionScope('select')}
                            className="mt-0.5 text-violet-600 focus:ring-violet-500"
                          />
                          <div>
                            <div className="text-xs font-semibold text-[#24292f] dark:text-white font-sans flex items-center gap-1.5">
                              <span>Only select repositories</span>
                              {githubConnection.repositorySelection === 'selected' && (
                                <span className="text-[10px] font-mono text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 px-1.5 py-0.5 rounded">
                                  Active on GitHub
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#57606a] dark:text-slate-400 font-sans mt-0.5 leading-relaxed">
                              Access is scoped only to the specific repositories selected in your GitHub App installation settings.
                            </p>
                          </div>
                        </label>
                      </div>

                      {permissionScope === 'select' && (
                        <div className="p-3 rounded-lg bg-cyan-50 dark:bg-cyan-950/20 border border-cyan-200 dark:border-cyan-800/40 text-[11px] text-cyan-800 dark:text-cyan-300 font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span>Showing {repositories.filter((r) => (r.provider || 'github') === 'github' && r.grantedInScope !== false).length} authorized GitHub repositories</span>
                          <span className="text-[10px] text-[#57606a] dark:text-slate-400">Revoked repositories are automatically removed when synced</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Repositories Search and List */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-[#24292f] dark:text-white font-sans">
                    {repoProviderFilter === 'gitlab'
                      ? 'Available GitLab Repositories'
                      : repoProviderFilter === 'bitbucket'
                      ? 'Available Bitbucket Repositories'
                      : 'Available GitHub Repositories'}
                  </h3>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[#eaeef2] dark:bg-slate-800 text-[#24292f] dark:text-slate-300 border border-[#d0d7de] dark:border-slate-700">
                    {filteredRepos.length} Repos
                  </span>

                  {connectedProviderKeys.length > 1 && (
                    <div className="flex items-center gap-1 ml-2 text-[11px] font-mono">
                      {['all', ...connectedProviderKeys].map((filterKey) => (
                        <button
                          key={filterKey}
                          type="button"
                          onClick={() => setRepoProviderFilter(filterKey)}
                          className={`px-2 py-0.5 rounded-md border transition-colors ${
                            repoProviderFilter === filterKey
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white dark:bg-[#161b22] text-[#57606a] dark:text-slate-400 border-[#d0d7de] dark:border-[#30363d]'
                          }`}
                        >
                          {filterKey === 'all' ? 'All' : PROVIDER_META[filterKey].label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Search Bar */}
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search repositories..."
                    className="w-full pl-8 pr-4 py-2 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs font-mono focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>

              {/* Repository Cards Grid */}
              {filteredRepos.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-dashed border-[#d0d7de] dark:border-[#30363d] text-center space-y-2">
                  <FolderGit2 className="w-6 h-6 mx-auto text-[#57606a] dark:text-slate-400" />
                  <p className="text-sm font-semibold text-[#24292f] dark:text-white font-sans">
                    No connected repositories yet
                  </p>
                  <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans max-w-md mx-auto">
                    Repositories connected from GitHub, GitLab, or Bitbucket will appear here.
                  </p>
                </div>
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredRepos.map((repo) => {
                  const isCurrentActive = currentRepoUrl && currentRepoUrl.includes(repo.name);
                  const repoProvider = repo.provider || 'github';
                  const activeBranch = repo.selectedBranch || repo.defaultBranch || 'main';

                  return (
                    <div
                      key={`${repoProvider}-${repo.id}`}
                      className={`p-5 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border transition-all flex flex-col justify-between group ${
                        isCurrentActive
                          ? 'border-violet-500/60 shadow-lg shadow-violet-950/30'
                          : 'border-[#d0d7de] dark:border-[#30363d] hover:border-slate-700'
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Repo Title Row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ProviderIcon provider={repoProvider} className="w-4 h-4 shrink-0 text-[#24292f] dark:text-slate-300" />
                            <a
                              href={repo.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-bold text-[#24292f] dark:text-white font-mono hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center gap-1.5 truncate"
                            >
                              <span className="truncate">{repo.fullName}</span>
                              <ExternalLink className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                            </a>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {repo.isPrivate ? (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" /> Private
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                                <Globe className="w-2.5 h-2.5" /> Public
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Description */}
                        <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans line-clamp-2 leading-relaxed">
                          {repo.description}
                        </p>

                        {/* Badges / Tech Specs */}
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-[#57606a] dark:text-slate-400">
                          <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#d0d7de] dark:border-slate-800 text-[#24292f] dark:text-slate-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-violet-400"></span>
                            {repo.language}
                          </span>

                          <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#d0d7de] dark:border-slate-800 text-[#24292f] dark:text-slate-300">
                            <GitBranch className="w-3 h-3 text-cyan-500 dark:text-cyan-400" />
                            {activeBranch}
                          </span>

                          {repo.rootDir && repo.rootDir !== '/' && (
                            <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#d0d7de] dark:border-slate-800 text-[#57606a] dark:text-slate-400">
                              /{repo.rootDir.replace(/^\/+/, '')}
                            </span>
                          )}

                          {typeof repo.debtScore === 'number' && (
                            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                              Debt: {repo.debtHours}h ({repo.debtScore}/100)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Card Actions */}
                      <div className="mt-5 pt-3 border-t border-[#d0d7de] dark:border-slate-800/80 flex items-center justify-between">
                        {repoProvider === 'github' && permissionScope === 'select' && (
                          <label className="flex items-center gap-1.5 text-xs font-mono text-[#57606a] dark:text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={repo.grantedInScope}
                              onChange={() => handleToggleRepoScope(repo.id)}
                              className="rounded text-violet-600 focus:ring-violet-500"
                            />
                            <span>Granted in Scope</span>
                          </label>
                        )}

                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            onClick={() => handleSelectRepo(repo)}
                            className="px-3 py-1.5 rounded-lg border border-[#d0d7de] dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:bg-[#eaeef2] dark:hover:bg-slate-700 text-[#24292f] dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                          >
                            <Settings className="w-3 h-3 text-[#57606a] dark:text-slate-400" />
                            <span>{repo.isConnected ? 'Configure' : 'Connect'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRepo(null);
                              if (onOpenRefactorPilot) {
                                onOpenRefactorPilot(repo, activeBranch);
                              } else if (onLaunchInspect) {
                                onLaunchInspect(repo.url, activeBranch);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-violet-950/40 transition-all"
                          >
                            <Play className="w-3 h-3 text-white fill-white" />
                            <span>Inspect</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </div>

          </div>
        )}

        {/* Tab 2: Public Git Repository URL & Public Repository Archives */}
        {activeTab === 'public-repo' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] shadow-xl space-y-4 max-w-2xl">
              <h2 className="text-base font-bold text-[#24292f] dark:text-white font-sans">
                Connect Public Git Repository
              </h2>
              <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans leading-relaxed">
                Directly inspect any public GitHub, GitLab, or Bitbucket repository using its normal URL or <code>.git</code> clone URL—without forking, cloning locally, or installing the app.
              </p>

              {publicConnectError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs font-mono text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{publicConnectError}</span>
                </div>
              )}

              <form onSubmit={handleConnectPublicRepo} className="space-y-3">
                <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300">
                  Public Repository URL or Clone URL
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={publicRepoUrl}
                    onChange={(e) => {
                      setPublicRepoUrl(e.target.value);
                      if (publicConnectError) setPublicConnectError(null);
                    }}
                    placeholder="https://github.com/owner/repository (or .git clone URL)"
                    disabled={isConnectingPublic}
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-mono focus:outline-none focus:border-violet-500 transition-colors disabled:opacity-60"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isConnectingPublic}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 transition-all shadow-lg shadow-blue-950/20 disabled:opacity-60"
                  >
                    {isConnectingPublic ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Connecting...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-white" />
                        <span>Connect & Inspect Repository</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>

            {/* Public repository Archives */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Archive className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-base font-bold text-[#24292f] dark:text-white font-sans">
                    Public repository Archives
                  </h3>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[#eaeef2] dark:bg-slate-800 text-[#24292f] dark:text-slate-300 border border-[#d0d7de] dark:border-slate-700">
                    {archivedPublicRepos.length} {archivedPublicRepos.length === 1 ? 'Repo' : 'Repos'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => loadPublicRepositories()}
                  disabled={isLoadingArchives}
                  className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1.5 rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-mono text-[#24292f] dark:text-slate-200 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingArchives ? 'animate-spin' : ''}`} />
                  <span>Refresh Archives</span>
                </button>
              </div>

              {isLoadingArchives && archivedPublicRepos.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] text-center text-xs font-mono text-[#57606a] dark:text-slate-400">
                  Loading archived public repositories...
                </div>
              ) : archivedPublicRepos.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-dashed border-[#d0d7de] dark:border-[#30363d] text-center space-y-2">
                  <Globe className="w-6 h-6 mx-auto text-[#57606a] dark:text-slate-400" />
                  <p className="text-sm font-semibold text-[#24292f] dark:text-white font-sans">
                    No reviewed public repositories in archives yet
                  </p>
                  <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans max-w-md mx-auto">
                    Connect a public repository URL above and run a branch or pull request review—it will be saved here for instant access.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {archivedPublicRepos.map((repo) => {
                    const isDeleting = deletingArchiveId === repo.id;
                    const activeBranch = repo.latestBranch || repo.defaultBranch || 'main';
                    const formattedDate = repo.lastReviewedAt
                      ? new Date(repo.lastReviewedAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric'
                        })
                      : '';

                    return (
                      <div
                        key={repo.id}
                        className="p-5 rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] hover:border-slate-400 dark:hover:border-slate-600 transition-all flex flex-col justify-between group"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <ProviderIcon provider={repo.provider || 'github'} className="w-4 h-4 shrink-0 text-[#24292f] dark:text-slate-300" />
                              <a
                                href={repo.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sm font-bold text-[#24292f] dark:text-white font-mono hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center gap-1.5 truncate"
                              >
                                <span className="truncate">{repo.fullName}</span>
                                <ExternalLink className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                              </a>
                            </div>

                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-1 shrink-0">
                              <Globe className="w-2.5 h-2.5" /> Public
                            </span>
                          </div>

                          <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans line-clamp-2 leading-relaxed">
                            {repo.description}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-[#57606a] dark:text-slate-400">
                            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#d0d7de] dark:border-slate-800 text-[#24292f] dark:text-slate-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-violet-400"></span>
                              {repo.language || 'Unknown'}
                            </span>

                            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#d0d7de] dark:border-slate-800 text-[#24292f] dark:text-slate-300">
                              <GitBranch className="w-3 h-3 text-cyan-500 dark:text-cyan-400" />
                              {activeBranch}
                            </span>

                            <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
                              {repo.branchReviewsCount || 0} Branch • {repo.prReviewsCount || 0} PR Review(s)
                            </span>

                            {typeof repo.latestHealthScore === 'number' && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                                Health: {repo.latestHealthScore}/100
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-5 pt-3 border-t border-[#d0d7de] dark:border-slate-800/80 flex items-center justify-between gap-2">
                          <div className="text-[10px] font-mono text-[#57606a] dark:text-slate-400 flex items-center gap-1">
                            {formattedDate && (
                              <>
                                <Clock className="w-3 h-3" />
                                <span>Reviewed {formattedDate}</span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-2 ml-auto">
                            <button
                              type="button"
                              onClick={() => handleDeletePublicArchive(repo.id)}
                              disabled={isDeleting}
                              title="Delete repository archive and discard stored reviews"
                              className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{isDeleting ? 'Deleting...' : 'Delete'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (onOpenRefactorPilot) {
                                  onOpenRefactorPilot(repo, activeBranch);
                                } else if (onLaunchInspect) {
                                  onLaunchInspect(repo.url, activeBranch);
                                }
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-violet-950/40 transition-all"
                            >
                              <Play className="w-3 h-3 text-white fill-white" />
                              <span>Inspect</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

      </div>

      {/* Render-Style Repository Linking & Branch Selection Modal / Drawer */}
      {selectedRepo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
          <div className="relative w-full max-w-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] rounded-2xl p-6 sm:p-7 shadow-2xl shadow-black/90 text-slate-100 overflow-hidden">
            
            {/* Header */}
            <div className="flex items-start justify-between border-b border-[#d0d7de] dark:border-[#30363d] pb-4 mb-5">
              <div>
                <div className="flex items-center gap-2">
                  <ProviderIcon provider={selectedRepo.provider || 'github'} className="w-4 h-4 text-[#24292f] dark:text-white" />
                  <h3 className="text-lg font-bold text-[#24292f] dark:text-white font-mono">
                    {selectedRepo.fullName}
                  </h3>
                </div>
                <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans mt-1">
                  Configure branch, root directory, and execution commands (saved to database).
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRepo(null)}
                className="p-1.5 text-[#57606a] dark:text-slate-400 hover:text-[#24292f] dark:hover:text-white rounded-lg hover:bg-[#eaeef2] dark:hover:bg-slate-800 transition-colors text-xs"
              >
                ✕
              </button>
            </div>

            {/* Success Alert Banner */}
            {saveSuccess && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-500/50 text-emerald-700 dark:text-emerald-300 text-xs font-mono flex items-center gap-2 animate-fadeIn">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Configuration saved to workspace database!</span>
              </div>
            )}

            {/* Configuration Form */}
            <div className="space-y-4">
              
              {/* 1. Branch Selection */}
              <div>
                <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1.5">
                  Branch
                </label>
                <div className="relative">
                  <GitBranch className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="e.g. main, master, develop"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-mono focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
                <span className="text-[10px] text-slate-500 font-mono mt-1 block">
                  The branch to parse ASTs, evaluate debt metrics, and target automated pull requests.
                </span>
              </div>

              {/* 2. Root Directory */}
              <div>
                <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1.5">
                  Root Directory <span className="text-slate-500">(Optional)</span>
                </label>
                <div className="relative">
                  <FolderGit2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={rootDir}
                    onChange={(e) => setRootDir(e.target.value)}
                    placeholder="e.g. server for backend, client for frontend, or /"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-mono focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
                <span className="text-[10px] text-slate-500 font-mono mt-1 block">
                  Specify if your repository is a monorepo containing multiple independent sub-services.
                </span>
              </div>

              {/* 3. Build & Start Commands (Render Standard) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1.5">
                    Build Command
                  </label>
                  <div className="relative">
                    <Terminal className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={buildCommand}
                      onChange={(e) => setBuildCommand(e.target.value)}
                      placeholder="e.g. npm install"
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs font-mono focus:outline-none focus:border-violet-500 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1.5">
                    Start Command
                  </label>
                  <div className="relative">
                    <Play className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={startCommand}
                      onChange={(e) => setStartCommand(e.target.value)}
                      placeholder="e.g. npm start"
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs font-mono focus:outline-none focus:border-violet-500 transition-colors"
                    />
                  </div>
                </div>
              </div>

              {/* Autonomous PR Dispatch Checkbox */}
              <div className="p-3 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-[#24292f] dark:text-white font-sans">
                      Autonomous PR Dispatch
                    </div>
                    <div className="text-[10px] text-[#57606a] dark:text-slate-400 font-mono">
                      Allow Refactoring Planner agent to branch and draft PRs directly to {PROVIDER_META[selectedRepo.provider || 'github'].label}
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoPrEnabled}
                  onChange={(e) => setAutoPrEnabled(e.target.checked)}
                  className="rounded text-violet-600 focus:ring-violet-500 cursor-pointer"
                />
              </div>

            </div>

            {/* Modal Actions */}
            <div className="mt-6 pt-4 border-t border-[#d0d7de] dark:border-[#30363d] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={isSavingConfig}
                className="px-4 py-2 rounded-xl border border-[#d0d7de] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-[#eaeef2] dark:hover:bg-slate-700 text-[#24292f] dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {isSavingConfig ? 'Saving...' : 'Save Configuration'}
              </button>

              <button
                type="button"
                onClick={handleTriggerInspection}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-violet-950/40 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Launch Technical Debt Inspection</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}

