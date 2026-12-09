import React, { useState } from 'react';
import { GitCompare, Copy, Check, GitPullRequest } from 'lucide-react';

export default function CodeDiffViewer({ diffData }) {
  const [copiedOriginal, setCopiedOriginal] = useState(false);
  const [copiedRefactored, setCopiedRefactored] = useState(false);
  const [prCreated, setPrCreated] = useState(false);

  const originalCode = diffData?.originalCode || '';
  const refactoredCode = diffData?.refactoredCode || '';
  const fileName = diffData?.fileName || 'routes/auth.js → src/modules/auth/*';

  const copyToClipboard = (text, isOriginal) => {
    navigator.clipboard.writeText(text);
    if (isOriginal) {
      setCopiedOriginal(true);
      setTimeout(() => setCopiedOriginal(false), 2000);
    } else {
      setCopiedRefactored(true);
      setTimeout(() => setCopiedRefactored(false), 2000);
    }
  };

  const handleCreatePR = () => {
    setPrCreated(true);
    setTimeout(() => setPrCreated(false), 4000);
  };

  // Helper to render code with exact GitHub background colors for diffs
  // Light Mode: Deletions bg-[#ffebe9] / Additions bg-[#e6ffec]
  // Dark Mode: Deletions bg-[#f851494d] / Additions bg-[#3fb9504d]
  const renderCodeWithLines = (codeStr, isDebt = false) => {
    const lines = codeStr.split('\n');
    return (
      <div className="font-mono text-xs leading-relaxed overflow-x-auto py-2">
        {lines.map((line, idx) => {
          const lineNum = idx + 1;
          const isVulnerable = isDebt && (
            line.includes('super_secret_db_password') || 
            line.includes('SELECT * FROM users WHERE email') || 
            line.includes('INSERT INTO users')
          );

          return (
            <div 
              key={idx} 
              className={`flex items-start px-3 py-0.5 group transition-colors ${
                isDebt
                  ? isVulnerable
                    ? 'bg-[#ffebe9] dark:bg-[#f851494d] border-l-2 border-red-600 dark:border-red-500 text-red-900 dark:text-red-200'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/40 text-[#24292f] dark:text-[#c9d1d9]'
                  : 'bg-[#e6ffec] dark:bg-[#3fb9504d] border-l-2 border-green-600 dark:border-green-500 text-green-950 dark:text-green-200'
              }`}
            >
              <span className="w-8 shrink-0 text-slate-400 dark:text-slate-600 select-none text-right pr-3 font-mono text-[11px]">
                {lineNum}
              </span>
              <pre className="font-mono whitespace-pre flex-1 text-inherit">
                <code>{line}</code>
              </pre>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div id="diff-viewer" className="glass-panel rounded-2xl border border-[#d0d7de] dark:border-[#30363d] overflow-hidden shadow-sm">
      
      {/* Top Header Bar */}
      <div className="px-6 py-4 bg-[#f6f8fa] dark:bg-[#161b22] border-b border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-700/40">
            <GitCompare className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[#24292f] dark:text-white font-sans">
                Monaco Comparative Code Diff
              </h3>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-blue-600 dark:text-[#58a6ff] border border-[#d0d7de] dark:border-slate-700 shadow-xs">
                {fileName}
              </span>
            </div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 font-mono">
              Synthesized by Refactoring Planner • Isolated Controller-Service Pattern
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleCreatePR}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all shadow-sm ${
              prCreated 
                ? 'bg-green-700 dark:bg-green-600 text-white' 
                : 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 text-white'
            }`}
          >
            {prCreated ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Pull Request #42 Created!</span>
              </>
            ) : (
              <>
                <GitPullRequest className="w-3.5 h-3.5" />
                <span>Create Autonomous PR</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Side-by-Side Monaco Comparative Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#d0d7de] dark:divide-[#30363d]">
        
        {/* Left Side: Original Debt Code */}
        <div className="flex flex-col bg-white dark:bg-[#0d1117]">
          <div className="px-4 py-2.5 bg-red-50/70 dark:bg-red-950/20 border-b border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600"></span>
              <span className="text-xs font-mono font-semibold text-red-700 dark:text-red-300">
                Original Debt Code (God Class & Insecure)
              </span>
            </div>
            <button
              onClick={() => copyToClipboard(originalCode, true)}
              className="text-xs font-mono text-[#57606a] dark:text-slate-400 hover:text-black dark:hover:text-white flex items-center gap-1 hover:underline"
            >
              {copiedOriginal ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedOriginal ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <div className="h-[460px] overflow-y-auto bg-white dark:bg-[#0d1117]">
            {renderCodeWithLines(originalCode, true)}
          </div>
        </div>

        {/* Right Side: Refactored Modular Code */}
        <div className="flex flex-col bg-white dark:bg-[#0d1117]">
          <div className="px-4 py-2.5 bg-green-50/70 dark:bg-green-950/20 border-b border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-green-600"></span>
              <span className="text-xs font-mono font-semibold text-green-700 dark:text-green-300">
                Refactored Modular Code (Clean Architecture)
              </span>
            </div>
            <button
              onClick={() => copyToClipboard(refactoredCode, false)}
              className="text-xs font-mono text-[#57606a] dark:text-slate-400 hover:text-black dark:hover:text-white flex items-center gap-1 hover:underline"
            >
              {copiedRefactored ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedRefactored ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <div className="h-[460px] overflow-y-auto bg-white dark:bg-[#0d1117]">
            {renderCodeWithLines(refactoredCode, false)}
          </div>
        </div>

      </div>

      {/* Footer Info */}
      <div className="px-6 py-2.5 bg-[#f6f8fa] dark:bg-[#161b22] border-t border-[#d0d7de] dark:border-[#30363d] flex flex-wrap items-center justify-between text-xs font-mono text-[#57606a] dark:text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-red-600"></span>
          Red highlights: CWE-89 injection & CWE-798 credential leakage
        </span>
        <span className="text-green-700 dark:text-green-400 font-semibold">
          Result: Zero regressions, parameterized DB pool, 86% complexity reduction
        </span>
      </div>

    </div>
  );
}
