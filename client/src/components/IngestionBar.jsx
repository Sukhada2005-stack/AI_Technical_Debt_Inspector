import React from 'react';
import { GitBranch, Github, Play, Sparkles, RefreshCw, FolderGit2 } from 'lucide-react';

export default function IngestionBar({ 
  repoUrl, 
  setRepoUrl, 
  branch, 
  setBranch, 
  onStartScan, 
  isScanning, 
  onLoadDemo
}) {
  return (
    <div className="glass-panel rounded-2xl p-6 relative overflow-hidden border border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22]">
      <div className="relative z-10 flex flex-col gap-5">
        
        {/* Top Header & Ingestion Mode Selection */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#24292f] dark:text-white flex items-center gap-2">
              <FolderGit2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              Repository Ingestion & Analysis Gateway
            </h2>
            <p className="text-xs text-[#57606a] dark:text-slate-400 mt-0.5">
              Specify a codebase or load a legacy monolith to trigger the 4 autonomous worker agents.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onLoadDemo}
              disabled={isScanning}
              className="px-3 py-1.5 rounded-lg text-xs font-mono font-medium bg-white dark:bg-slate-800/80 hover:bg-[#eaeef2] dark:hover:bg-slate-700/80 border border-[#d0d7de] dark:border-slate-700 text-[#24292f] dark:text-slate-200 transition-all flex items-center gap-1.5 shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Load Monolith Benchmark Demo</span>
            </button>
          </div>
        </div>

        {/* Input Form Fields */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          
          {/* Repo URL Input */}
          <div className="md:col-span-8 relative">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
              <Github className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            </div>
            <input
              type="text"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/organization/target-repository"
              disabled={isScanning}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-sm font-mono focus:outline-none focus:border-blue-600 dark:focus:border-blue-400 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400 transition-colors shadow-sm"
            />
          </div>

          {/* Branch Input */}
          <div className="md:col-span-2 relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <GitBranch className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            </div>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="branch (e.g. main)"
              disabled={isScanning}
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 text-sm font-mono focus:outline-none focus:border-blue-600 dark:focus:border-blue-400 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400 transition-colors shadow-sm"
            />
          </div>

          {/* CTA Trigger Button */}
          <div className="md:col-span-2">
            <button
              onClick={onStartScan}
              disabled={isScanning}
              className={`w-full py-2.5 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all shadow-sm ${
                isScanning
                  ? 'bg-blue-400 dark:bg-blue-800 text-white cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 text-white active:scale-[0.98]'
              }`}
            >
              {isScanning ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-white" />
                  <span>Agents Active...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-white" />
                  <span>Inspect Debt</span>
                </>
              )}
            </button>
          </div>

        </div>

        {/* Informative quick hints */}
        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#57606a] dark:text-slate-400 font-mono">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            Trigger: Webhook / CLI / UI Gateway
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500"></span>
            Parser: Tree-sitter Multi-AST
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
            Autonomous PR Dispatch: Ready
          </span>
        </div>

      </div>
    </div>
  );
}
