import React from 'react';
import { Terminal, GitPullRequest, LogOut } from 'lucide-react';
import ThemeToggle from './ThemeToggle';

export default function Navbar({ currentUser, onLogout, onBackToLanding }) {
  return (
    <header className="sticky top-0 z-50 border-b border-[#d0d7de] dark:border-[#30363d] bg-white/90 dark:bg-[#0d1117]/90 backdrop-blur-md px-6 py-3 transition-colors duration-200">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        
        {/* Brand / Logo */}
        <div 
          className="flex items-center space-x-3 cursor-pointer group"
          onClick={onBackToLanding}
          title="Return to Landing Page"
        >
          <div className="relative flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 shadow-md border border-blue-500/20">
            <Terminal className="w-5 h-5 text-white" />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
          </div>

          <div>
            <div className="flex items-center space-x-2">
              <span className="font-extrabold text-base tracking-tight text-[#24292f] dark:text-white font-sans">
                AI Technical Debt <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-cyan-400">Inspector</span>
              </span>
              <span className="text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40">
                MULTI-AGENT V1.0
              </span>
            </div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 font-mono">
              Orchestrated AST • SAST • LLM Comprehension
            </p>
          </div>
        </div>

        {/* Right Action / Status Info */}
        <div className="flex items-center space-x-3">
          {/* Light/Dark Mode Mechanism */}
          <ThemeToggle />

          <a 
            href="#diff-viewer" 
            className="flex items-center space-x-1.5 text-xs text-[#24292f] dark:text-[#c9d1d9] hover:bg-[#f6f8fa] dark:hover:bg-[#161b22] px-3 py-1.5 rounded-lg border border-[#d0d7de] dark:border-[#30363d] transition-colors font-sans"
          >
            <GitPullRequest className="w-3.5 h-3.5 text-blue-600 dark:text-[#58a6ff]" />
            <span>PR Review</span>
          </a>

          {/* Logout */}
          {currentUser ? (
            <div className="flex items-center space-x-2 pl-2 border-l border-[#d0d7de] dark:border-slate-800">
              <button
                onClick={onLogout}
                title="Log Out to Landing Page"
                className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={onBackToLanding}
              className="text-xs font-mono text-[#24292f] dark:text-slate-400 hover:text-black dark:hover:text-white px-2.5 py-1 rounded-lg bg-[#f6f8fa] dark:bg-slate-900 border border-[#d0d7de] dark:border-slate-800"
            >
              Exit to Home
            </button>
          )}
        </div>

      </div>
    </header>
  );
}
