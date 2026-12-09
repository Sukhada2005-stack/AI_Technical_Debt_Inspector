import React, { useState, useEffect } from 'react';
import { X, Eye, EyeOff, AlertCircle, CheckCircle2, Lock, Mail, User, Calendar, ArrowRight, ShieldCheck } from 'lucide-react';

async function parseApiResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return await response.json();
  }
  const text = await response.text();
  if (response.status >= 500) {
    throw new Error('Cannot reach the authentication server. Please ensure the backend server is running.');
  }
  throw new Error(text || `Unexpected server response (${response.status}).`);
}

export default function AuthModal({
  isOpen,
  onClose,
  initialMode = 'login',
  onAuthSuccess,
  externalRedWarning = null,
  onClearExternalWarning,
  externalError = null,
  onClearExternalError
}) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'signup'
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dob, setDob] = useState('');

  // Sync mode with props and clear stale states when modal opens
  useEffect(() => {
    setMode(initialMode);
    setErrorMessage(externalError || '');
    setSuccessMessage('');
    setRedWarning(externalRedWarning || null);
  }, [initialMode, isOpen, externalRedWarning, externalError]);

  // Keep track of red warning if redirected from login
  const [redWarning, setRedWarning] = useState(externalRedWarning);

  if (!isOpen) return null;

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPassword('');
    setDob('');
    setErrorMessage('');
    setSuccessMessage('');
    setRedWarning(null);
    if (onClearExternalWarning) onClearExternalWarning();
    if (onClearExternalError) onClearExternalError();
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSwitchMode = (newMode) => {
    setMode(newMode);
    setErrorMessage('');
    setSuccessMessage('');
    setRedWarning(null);
    if (onClearExternalWarning) onClearExternalWarning();
    if (onClearExternalError) onClearExternalError();
  };

  // Submit Handler for Sign Up
  const handleSignUp = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!firstName.trim() || !lastName.trim() || !email.trim() || !password || !dob.trim()) {
      setErrorMessage('Please fill in all fields (First name, Last name, Email, Password, Date of birth).');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
          password,
          dob
        })
      });

      const data = await parseApiResponse(response);

      if (!response.ok) {
        throw new Error(data.error || 'Failed to sign up.');
      }

      setSuccessMessage('Account created successfully! Redirecting to workspace...');
      if (onClearExternalWarning) onClearExternalWarning();
      if (onClearExternalError) onClearExternalError();
      setRedWarning(null);

      setTimeout(() => {
        onAuthSuccess(data.user);
        onClose();
        resetForm();
      }, 1000);
    } catch (err) {
      setErrorMessage(err.message || 'Error creating account. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Submit Handler for Log In
  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!email.trim() || !password) {
      setErrorMessage('Please provide both your email address and password.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password })
      });

      const data = await parseApiResponse(response);

      // Check if user was not found (unregistered user directly trying to log in)
      if (response.status === 404 && data.notRegistered) {
        // Direct the user to the signup form with the required red warning message
        setMode('signup');
        setRedWarning('Please create a Valid Account First');
        setErrorMessage('');
        setLoading(false);
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || 'Invalid credentials.');
      }

      setSuccessMessage('Login successful! Loading your technical debt inspector...');
      setTimeout(() => {
        onAuthSuccess(data.user);
        onClose();
        resetForm();
      }, 800);
    } catch (err) {
      setErrorMessage(err.message || 'Authentication failed. Please verify credentials.');
    } finally {
      setLoading(false);
    }
  };

  // Google OAuth Flow Trigger — verify backend & OAuth config before leaving SPA
  const handleGoogleClick = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    setLoading(true);
    try {
      const response = await fetch('/api/auth/google/status');
      const data = await parseApiResponse(response);
      if (!response.ok || !data.configured) {
        throw new Error(
          'Google OAuth is not configured on the backend server. Please check GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server/.env.'
        );
      }
      window.location.href = '/auth/google';
    } catch (err) {
      setErrorMessage(
        err.message ||
          'Cannot reach the authentication server. Please ensure the backend server is running.'
      );
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
      
      {/* Modal Surface */}
      <div className="relative w-full max-w-md bg-white dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] rounded-2xl p-6 sm:p-8 shadow-2xl text-[#24292f] dark:text-slate-100 overflow-hidden transition-colors duration-200">
        
        {/* Glow Accent */}
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-60 h-60 bg-blue-600/10 rounded-full blur-3xl pointer-events-none"></div>

        {/* Close Button */}
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 p-2 text-[#57606a] dark:text-slate-400 hover:text-[#24292f] dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="mb-6">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium bg-violet-500/10 text-violet-400 border border-blue-500/20 mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Developer Authentication</span>
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-[#24292f] dark:text-white tracking-tight font-sans">
            {mode === 'login' ? 'Log in to your account' : 'Create a developer account'}
          </h2>
          <p className="text-xs text-[#57606a] dark:text-slate-400 mt-1 font-sans">
            {mode === 'login' 
              ? 'Access real-time code health metrics and autonomous refactoring.' 
              : 'Join to inspect codebases, detect security risks, and automate PRs.'}
          </p>
        </div>

        {/* REQUIRED CONDITIONAL RED WARNING MESSAGE WHEN REDIRECTED FROM LOGIN */}
        {mode === 'signup' && redWarning && (
          <div className="mb-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/60 text-red-700 dark:text-red-400 text-xs sm:text-sm font-semibold flex items-center gap-2.5 shadow-sm dark:shadow-lg dark:shadow-red-950/30 animate-pulse">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>{redWarning}</span>
          </div>
        )}

        {/* General Error Banner */}
        {errorMessage && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Success Banner */}
        {successMessage && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Forms */}
        {mode === 'login' ? (
          /* ==================== LOGIN FORM ==================== */
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  required
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-sm font-sans focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-violet-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-sm font-sans focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-violet-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-violet-900/20 dark:shadow-violet-900/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? 'Verifying with Bcrypt...' : 'Log In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          /* ==================== SIGN UP FORM ==================== */
          <form onSubmit={handleSignUp} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1">
                  First Name
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="e.g., James"
                    required
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-sans focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1">
                  Last Name
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="e.g., Bowell"
                    required
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-sans focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="developer@gmail.com"
                  required
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-sans focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 chars"
                    required
                    className="w-full pl-8 pr-7 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-xs sm:text-sm font-sans focus:outline-none focus:border-blue-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono font-medium text-[#24292f] dark:text-slate-300 mb-1">
                  Date of Birth
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    required
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 text-xs sm:text-sm font-sans focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-violet-900/20 dark:shadow-violet-900/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50 mt-2"
            >
              {loading ? 'Hashing & Storing in Users Table...' : 'Sign Up & Continue'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {/* Divider */}
        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-[#d0d7de] dark:border-slate-800"></div>
          </div>
          <div className="relative flex justify-center text-[11px] uppercase font-mono">
            <span className="bg-white dark:bg-[#161b22] px-3 text-slate-500">or</span>
          </div>
        </div>

        {/* Google Authentication Button */}
        <button
          type="button"
          onClick={handleGoogleClick}
          disabled={loading}
          className="w-full py-2.5 px-4 rounded-xl border border-[#d0d7de] dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:bg-[#f6f8fa] dark:hover:bg-slate-800 text-[#24292f] dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-2.5 transition-colors group disabled:opacity-50"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>

        {/* Footer Switch */}
        <div className="mt-5 text-center text-xs font-sans text-[#57606a] dark:text-slate-400">
          {mode === 'login' ? (
            <p>
              Don't have an account?{' '}
              <button
                type="button"
                onClick={() => handleSwitchMode('signup')}
                className="text-violet-400 hover:text-violet-300 font-semibold underline underline-offset-4 ml-1"
              >
                Sign up
              </button>
            </p>
          ) : (
            <p>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => handleSwitchMode('login')}
                className="text-violet-400 hover:text-violet-300 font-semibold underline underline-offset-4 ml-1"
              >
                Log in
              </button>
            </p>
          )}
        </div>

      </div>
    </div>
  );
}
