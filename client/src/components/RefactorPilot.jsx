import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileCode2,
  FileWarning,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  GitPullRequest,
  Play,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Wrench,
  X
} from 'lucide-react';

const SUB_TABS = [
  { id: 'repo-debt-review', label: 'Repository Debt Review', icon: FileCode2 },
  { id: 'pr-debt-review', label: 'Pull Request Debt Review', icon: GitPullRequest },
  { id: 'summary', label: 'Summary', icon: BarChart3 }
];

const SEVERITY_BADGE = {
  critical: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  high: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
  medium: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  low: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  info: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30'
};

const PR_STATE_BADGE = {
  open: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  merged: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30',
  closed: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  declined: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
};

/**
 * Shared debugging-themed loading animation container with smooth fade-out.
 */
function ReviewLoadingCard({ stageLabel, isFadingOut }) {
  return (
    <div
      className={`p-10 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col items-center justify-center text-center space-y-4 transition-opacity duration-500 ${
        isFadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <div className="relative flex items-center justify-center w-16 h-16">
        <div className="absolute inset-0 rounded-full border-2 border-blue-500/20 border-t-blue-600 dark:border-t-[#58a6ff] animate-spin" />
        <div className="w-11 h-11 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] flex items-center justify-center shadow-xs">
          <Terminal className="w-5 h-5 text-blue-600 dark:text-[#58a6ff] animate-pulse" />
        </div>
      </div>

      <div className="w-56 space-y-1.5">
        <div className="h-1.5 rounded-full bg-blue-500/20 overflow-hidden">
          <div className="h-full w-2/3 bg-blue-600 dark:bg-[#58a6ff] rounded-full animate-pulse" />
        </div>
        <div className="flex justify-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-[#58a6ff] animate-bounce" style={{ animationDelay: '0ms' }} />
          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-[#58a6ff] animate-bounce" style={{ animationDelay: '150ms' }} />
          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-[#58a6ff] animate-bounce" style={{ animationDelay: '300ms' }} />
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-sm font-semibold text-[#24292f] dark:text-white font-sans">
          Review in progress...
        </p>
        <p className="text-xs font-mono text-[#57606a] dark:text-[#8b949e]">
          {stageLabel}
        </p>
      </div>
    </div>
  );
}

/**
 * Shared 4-Section Debt Review Report Renderer used by both Repository Debt Review
 * and Pull Request Debt Review, accepting a configurable Unified Diff footer slot.
 */
function DebtReviewReportView({
  report,
  selectedCritiqueIdx,
  onSelectCritiqueIdx,
  activeCritique,
  fileDecisions = {},
  renderDiffFooter
}) {
  const [promptExpanded, setPromptExpanded] = useState(true);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const critiques = report?.critiques || [];

  const deletedLineSet = useMemo(() => {
    const s = new Set();
    if (!activeCritique) return s;
    for (const u of activeCritique.unifiedLines || []) {
      if (u.type === 'del' && u.oldLine) s.add(u.oldLine);
    }
    for (const f of activeCritique.issues || []) {
      if (f.line) s.add(Number(f.line));
    }
    return s;
  }, [activeCritique]);

  const addedLineSet = useMemo(() => {
    const s = new Set();
    if (!activeCritique) return s;
    for (const u of activeCritique.unifiedLines || []) {
      if (u.type === 'add' && u.newLine) s.add(u.newLine);
    }
    return s;
  }, [activeCritique]);

  const handleCopyPrompt = () => {
    if (!activeCritique?.aiAgentPrompt) return;
    navigator.clipboard.writeText(activeCritique.aiAgentPrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* 1. WalkThrough Section (Tabular Reference Style) */}
      <section className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] overflow-hidden">
        <div className="p-5 border-b border-[#d0d7de] dark:border-[#30363d] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-[#24292f] dark:text-white font-sans">
              Walkthrough
            </h2>
            {report.pr && (
              <span className="text-xs font-mono px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40">
                PR #{report.pr.number}: {report.pr.headBranch} → {report.pr.baseBranch}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-[#57606a] dark:text-[#c9d1d9] leading-relaxed font-sans">
            {report.walkthrough?.overview}
          </p>
        </div>

        <div className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#24292f] dark:text-white font-sans">
            Changes
          </h3>

          <div className="overflow-x-auto rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f6f8fa] dark:bg-[#161b22] border-b border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-[#c9d1d9] font-semibold">
                  <th className="py-2.5 px-4 w-56 border-r border-[#d0d7de] dark:border-[#30363d]">
                    Cohort / File(s)
                  </th>
                  <th className="py-2.5 px-4 border-r border-[#d0d7de] dark:border-[#30363d]">
                    Summary & Priority Changes
                  </th>
                  <th className="py-2.5 px-4 w-44">
                    Severity / Compatibility
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d0d7de] dark:divide-[#30363d]">
                {(report.walkthrough?.rows || []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-4 px-4 text-center text-[#57606a] dark:text-[#8b949e] font-mono">
                      No issues or risky files flagged on branch {report.branch}.
                    </td>
                  </tr>
                ) : (
                  report.walkthrough.rows.map((row) => (
                    <tr key={row.filePath} className="align-top hover:bg-[#f6f8fa]/70 dark:hover:bg-[#161b22]/50 transition-colors">
                      <td className="py-3 px-4 border-r border-[#d0d7de] dark:border-[#30363d]">
                        <div className="font-semibold text-[#24292f] dark:text-white font-sans mb-1.5 flex items-center gap-1.5 flex-wrap">
                          <span>{row.cohort}</span>
                          {row.isPrChanged && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30">
                              PR File
                            </span>
                          )}
                        </div>
                        <code className="inline-block px-2 py-0.5 rounded bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] font-mono text-[11px] text-[#24292f] dark:text-[#c9d1d9] break-all">
                          {row.filePath}
                        </code>
                      </td>
                      <td className="py-3 px-4 border-r border-[#d0d7de] dark:border-[#30363d] space-y-1.5 text-[#24292f] dark:text-[#c9d1d9] leading-relaxed">
                        <p>{row.summary}</p>
                        {row.keyChanges && (
                          <p className="text-[11px] text-[#57606a] dark:text-[#8b949e]">
                            <strong className="text-[#24292f] dark:text-slate-300">Key Change:</strong> {row.keyChanges}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 space-y-1.5">
                        <span
                          className={`inline-block text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                            SEVERITY_BADGE[String(row.severity || 'low').toLowerCase()] || SEVERITY_BADGE.low
                          }`}
                        >
                          {row.severity} ({row.issueCount})
                        </span>
                        <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span>{row.compatibilityStatus}</span>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 2. Estimated Code Review Effort + Review Summary */}
      <section className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base sm:text-lg font-bold text-[#24292f] dark:text-white font-sans">
            Estimated Code Review Effort
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-[#c9d1d9]">
              <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-[#58a6ff]" />
              <span>~{report.effortEstimate?.estimatedMinutes || 5} min review</span>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-[#c9d1d9]">
              Complexity: <strong>{report.effortEstimate?.complexityLevel || 'Low'}</strong>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#24292f] dark:text-[#c9d1d9]">
              Health Score: <strong>{report.effortEstimate?.qualityScore ?? 0}/100</strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
          <div className="p-3 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d]">
            <div className="text-[#57606a] dark:text-[#8b949e]">Files Scanned</div>
            <div className="text-base font-bold text-[#24292f] dark:text-white mt-0.5">
              {report.effortEstimate?.filesScanned ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d]">
            <div className="text-[#57606a] dark:text-[#8b949e]">Critical / High</div>
            <div className="text-base font-bold text-red-600 dark:text-red-400 mt-0.5">
              {report.effortEstimate?.highIssues ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d]">
            <div className="text-[#57606a] dark:text-[#8b949e]">Medium Issues</div>
            <div className="text-base font-bold text-amber-600 dark:text-amber-400 mt-0.5">
              {report.effortEstimate?.mediumIssues ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d]">
            <div className="text-[#57606a] dark:text-[#8b949e]">Low / Info</div>
            <div className="text-base font-bold text-sky-600 dark:text-sky-400 mt-0.5">
              {report.effortEstimate?.lowIssues ?? 0}
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-[#d0d7de] dark:border-[#30363d] space-y-1.5">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#57606a] dark:text-[#8b949e]">
            Review Summary
          </h3>
          <p className="text-xs sm:text-sm text-[#24292f] dark:text-[#c9d1d9] leading-relaxed font-sans">
            {report.effortEstimate?.reviewSummary}
          </p>
        </div>
      </section>

      {/* Flagged Files Strip + Section 3 Actual Critique & Section 4 Unified Diff */}
      {critiques.length === 0 ? (
        <section className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] p-6 text-center space-y-2">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <h3 className="text-sm font-bold text-[#24292f] dark:text-white font-sans">
            Clean Review — No Technical Debt Files Flagged
          </h3>
          <p className="text-xs text-[#57606a] dark:text-[#8b949e] font-sans">
            No vulnerabilities, exposed secrets, or high-complexity debt files were detected on branch {report.branch}.
          </p>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-[#57606a] dark:text-[#8b949e] mr-1">
              Flagged Files ({critiques.length}):
            </span>
            {critiques.map((item, idx) => {
              const fileDecision = fileDecisions?.[item.filePath]?.status;
              return (
                <button
                  key={item.filePath}
                  type="button"
                  onClick={() => onSelectCritiqueIdx(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono border transition-colors inline-flex items-center gap-1.5 ${
                    idx === selectedCritiqueIdx
                      ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-400 dark:border-blue-600 text-blue-700 dark:text-blue-300 font-semibold'
                      : fileDecision === 'applied'
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-400/60 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[#f6f8fa] dark:bg-[#161b22] border-[#d0d7de] dark:border-[#30363d] text-[#57606a] dark:text-[#8b949e] hover:text-[#24292f] dark:hover:text-white'
                  }`}
                >
                  {fileDecision === 'applied' && (
                    <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                  <span>{item.filePath}</span>
                  {fileDecision === 'skipped' && (
                    <span className="text-[9px] px-1 rounded bg-slate-500/15 text-[#57606a] dark:text-[#8b949e]">
                      Skipped
                    </span>
                  )}
                  {item.isPrChanged && (
                    <span className="text-[9px] px-1 rounded bg-violet-500/20 text-violet-700 dark:text-violet-300">
                      PR
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* 3. Actual Critique Section */}
          {activeCritique && (
            <section className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#24292f] dark:text-white font-sans">
                      Actual Critique
                    </h2>
                    <code className="px-2 py-0.5 rounded bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs font-mono text-blue-600 dark:text-[#58a6ff]">
                      {activeCritique.filePath}
                    </code>
                    <span
                      className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                        SEVERITY_BADGE[String(activeCritique.severity || 'low').toLowerCase()] || SEVERITY_BADGE.low
                      }`}
                    >
                      {activeCritique.severity}
                    </span>
                  </div>
                  <p className="text-xs text-[#57606a] dark:text-[#8b949e] font-mono flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{activeCritique.compatibilityNote}</span>
                  </p>
                </div>

                <div className="text-xs font-mono text-[#57606a] dark:text-[#8b949e] shrink-0">
                  Quality Score: <strong className="text-[#24292f] dark:text-white">{activeCritique.qualityScore}/100</strong>
                </div>
              </div>

              {/* Left Column = Debt Code (- red) + Issue Explanation & Text Suggestions | Right Column = Replacement Code (+ green) + Explanation & Prompt for AI Agents */}
              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#d0d7de] dark:divide-[#30363d] bg-white dark:bg-[#0d1117]">
                <div className="flex flex-col min-w-0">
                  <div className="px-4 py-2 bg-[#f6f8fa] dark:bg-[#161b22]/70 border-b border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between text-xs font-mono">
                    <span className="text-red-700 dark:text-red-400 font-semibold">
                      - Technical Debt Code & Diagnostics
                    </span>
                    <span className="text-[#57606a] dark:text-[#8b949e]">
                      {activeCritique.issues?.length || 0} issue(s)
                    </span>
                  </div>

                  <div className="max-h-80 overflow-auto font-mono text-xs leading-relaxed py-2 border-b border-[#d0d7de] dark:border-[#30363d]">
                    {activeCritique.originalCode.split(/\r\n|\r|\n/).map((line, idx) => {
                      const lineNum = idx + 1;
                      const isFlagged = deletedLineSet.has(lineNum);
                      return (
                        <div
                          key={idx}
                          className={`flex items-start px-3 py-0.5 ${
                            isFlagged
                              ? 'bg-[#ffebe9] dark:bg-[#f851494d] border-l-2 border-red-600 text-red-900 dark:text-red-200'
                              : 'text-[#24292f] dark:text-[#c9d1d9]'
                          }`}
                        >
                          <span className="w-8 shrink-0 text-right pr-2 text-slate-400 dark:text-slate-600 select-none text-[11px]">
                            {lineNum}
                          </span>
                          <span className="w-4 shrink-0 select-none font-bold text-red-600 dark:text-red-400">
                            {isFlagged ? '-' : ' '}
                          </span>
                          <pre className="whitespace-pre font-mono flex-1">{line}</pre>
                        </div>
                      );
                    })}
                  </div>

                  <div className="p-4 space-y-2.5 bg-[#f6f8fa]/60 dark:bg-[#161b22]/40 flex-1">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#57606a] dark:text-[#8b949e] font-semibold">
                      Detected Issues, Explanations & Suggestions
                    </div>
                    {(activeCritique.issues || []).length === 0 ? (
                      <p className="text-xs text-[#57606a] dark:text-[#8b949e]">
                        No file-level issues reported.
                      </p>
                    ) : (
                      activeCritique.issues.map((issue, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#24292f] dark:text-white flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span>{issue.title}</span>
                            </span>
                            <span className="text-[10px] font-mono text-[#57606a] dark:text-[#8b949e] shrink-0">
                              {issue.line ? `Line ${issue.line}` : 'File'} • {issue.category}
                            </span>
                          </div>
                          {issue.detail && (
                            <p className="text-[#57606a] dark:text-[#c9d1d9] leading-relaxed">
                              {issue.detail}
                            </p>
                          )}
                          {issue.suggestion && (
                            <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 pt-0.5">
                              Suggestion: {issue.suggestion}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-col min-w-0">
                  <div className="px-4 py-2 bg-[#f6f8fa] dark:bg-[#161b22]/70 border-b border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between text-xs font-mono">
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      + Suggested Replacement & AI Agent Prompt
                    </span>
                    <span className="text-[#57606a] dark:text-[#8b949e]">
                      +{activeCritique.additions || 0} / -{activeCritique.deletions || 0}
                    </span>
                  </div>

                  <div className="max-h-80 overflow-auto font-mono text-xs leading-relaxed py-2 border-b border-[#d0d7de] dark:border-[#30363d]">
                    {activeCritique.refactoredCode.split(/\r\n|\r|\n/).map((line, idx) => {
                      const lineNum = idx + 1;
                      const isAdded = addedLineSet.has(lineNum);
                      return (
                        <div
                          key={idx}
                          className={`flex items-start px-3 py-0.5 ${
                            isAdded
                              ? 'bg-[#e6ffec] dark:bg-[#3fb9504d] border-l-2 border-green-600 text-green-950 dark:text-green-200'
                              : 'text-[#24292f] dark:text-[#c9d1d9]'
                          }`}
                        >
                          <span className="w-8 shrink-0 text-right pr-2 text-slate-400 dark:text-slate-600 select-none text-[11px]">
                            {lineNum}
                          </span>
                          <span className="w-4 shrink-0 select-none font-bold text-green-600 dark:text-green-400">
                            {isAdded ? '+' : ' '}
                          </span>
                          <pre className="whitespace-pre font-mono flex-1">{line}</pre>
                        </div>
                      );
                    })}
                  </div>

                  <div className="p-4 space-y-3 bg-[#f6f8fa]/60 dark:bg-[#161b22]/40 flex-1">
                    <div className="p-3 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs space-y-1">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-400 font-semibold">
                        Replacement Summary
                      </div>
                      <p className="text-[#24292f] dark:text-[#c9d1d9] leading-relaxed">
                        {activeCritique.replacementExplanation}
                      </p>
                    </div>

                    <div className="rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] overflow-hidden">
                      <div className="px-3.5 py-2.5 bg-[#f6f8fa] dark:bg-[#161b22] border-b border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setPromptExpanded((p) => !p)}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-[#24292f] dark:text-white font-sans"
                        >
                          {promptExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[#57606a] dark:text-[#8b949e]" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[#57606a] dark:text-[#8b949e]" />
                          )}
                          <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-[#58a6ff]" />
                          <span>Prompt for AI Agents</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleCopyPrompt}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-[11px] font-mono text-[#24292f] dark:text-[#c9d1d9] transition-colors"
                        >
                          {copiedPrompt ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Prompt</span>
                            </>
                          )}
                        </button>
                      </div>

                      {promptExpanded && (
                        <pre className="p-3.5 text-xs font-mono text-[#24292f] dark:text-[#c9d1d9] whitespace-pre-wrap leading-relaxed">
                          {activeCritique.aiAgentPrompt}
                        </pre>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 4. Unified Diff (Line-by-Line / Inline Diff) + Action Footer Slot */}
          {activeCritique && (
            <section className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitCompare className="w-4 h-4 text-blue-600 dark:text-[#58a6ff]" />
                  <h2 className="text-sm sm:text-base font-bold text-[#24292f] dark:text-white font-sans">
                    Unified Diff (Line-by-Line Suggested Change)
                  </h2>
                  <code className="text-[11px] font-mono px-2 py-0.5 rounded bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-[#57606a] dark:text-[#8b949e]">
                    {activeCritique.filePath}
                  </code>
                </div>

                <div className="text-xs font-mono flex items-center gap-2">
                  <span className="text-emerald-700 dark:text-emerald-400">+{activeCritique.additions || 0}</span>
                  <span className="text-red-700 dark:text-red-400">-{activeCritique.deletions || 0}</span>
                </div>
              </div>

              <div className="bg-white dark:bg-[#0d1117] font-mono text-xs leading-relaxed overflow-x-auto max-h-[28rem]">
                {!activeCritique.hasChanges ? (
                  <div className="p-5 text-center text-[#57606a] dark:text-[#8b949e]">
                    No diff changes generated for {activeCritique.filePath} (static findings only).
                  </div>
                ) : (
                  (activeCritique.unifiedLines || []).map((entry, idx) => {
                    if (entry.type === 'hunk') {
                      return (
                        <div
                          key={idx}
                          className="px-4 py-1 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-[#58a6ff] border-y border-[#d0d7de] dark:border-[#30363d] text-[11px] select-none"
                        >
                          {entry.content}
                        </div>
                      );
                    }

                    const rowClass =
                      entry.type === 'del'
                        ? 'bg-[#ffebe9] dark:bg-[#f851494d] text-red-900 dark:text-red-200 border-l-2 border-red-600'
                        : entry.type === 'add'
                        ? 'bg-[#e6ffec] dark:bg-[#3fb9504d] text-green-950 dark:text-green-200 border-l-2 border-green-600'
                        : 'text-[#24292f] dark:text-[#c9d1d9]';

                    const marker = entry.type === 'del' ? '-' : entry.type === 'add' ? '+' : ' ';

                    return (
                      <div key={idx} className={`flex items-start px-3 py-0.5 ${rowClass}`}>
                        <span className="w-9 shrink-0 text-right pr-2 text-slate-400 dark:text-slate-600 select-none text-[11px]">
                          {entry.oldLine ?? ''}
                        </span>
                        <span className="w-9 shrink-0 text-right pr-2 text-slate-400 dark:text-slate-600 select-none text-[11px]">
                          {entry.newLine ?? ''}
                        </span>
                        <span className="w-5 shrink-0 select-none font-bold text-center">
                          {marker}
                        </span>
                        <pre className="whitespace-pre font-mono flex-1">{entry.content}</pre>
                      </div>
                    );
                  })
                )}
              </div>

              {renderDiffFooter && renderDiffFooter(activeCritique)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/**
 * RefactorPilot: Dedicated per-repository refactoring space.
 */
export default function RefactorPilot({ repo, userKey = 'default', onBack }) {
  const [activeTab, setActiveTab] = useState('repo-debt-review');

  const repoProvider = repo?.provider || 'github';
  const repoId = String(repo?.id || repo?.fullName || '');
  const repoTitle = repo?.fullName || repo?.name || 'RefactorPilot';
  const defaultBranch = repo?.selectedBranch || repo?.activeBranch || repo?.defaultBranch || 'main';

  // Shared live branch list
  const [branches, setBranches] = useState(() => {
    const initial = Array.isArray(repo?.branches) && repo.branches.length ? repo.branches : [defaultBranch];
    return Array.from(new Set([defaultBranch, ...initial].filter(Boolean)));
  });
  const [isLoadingBranches, setIsLoadingBranches] = useState(false);

  // ==================== TAB 1: REPOSITORY DEBT REVIEW STATE ====================
  const [selectedBranch, setSelectedBranch] = useState(defaultBranch);
  const [isReviewing, setIsReviewing] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [reviewStageLabel, setReviewStageLabel] = useState('Initializing static & AST scan...');
  const [reviewError, setReviewError] = useState(null);
  const [report, setReport] = useState(null);
  const [selectedCritiqueIdx, setSelectedCritiqueIdx] = useState(0);

  // Repo Apply / Continue + Bottom Batch Commit state
  const [repoFileDecisions, setRepoFileDecisions] = useState({}); // { [filePath]: { status: 'applied' | 'skipped', content?: string } }
  const [commitTitle, setCommitTitle] = useState('');
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitFeedback, setCommitFeedback] = useState(null);
  const repoCommitInputRef = useRef(null);

  // ==================== TAB 2: PULL REQUEST DEBT REVIEW STATE ====================
  const [prBranch, setPrBranch] = useState(defaultBranch);
  const [pullRequests, setPullRequests] = useState([]);
  const [isLoadingPrs, setIsLoadingPrs] = useState(false);
  const [prListError, setPrListError] = useState(null);
  const [activePr, setActivePr] = useState(null);

  const [isPrReviewing, setIsPrReviewing] = useState(false);
  const [isPrFadingOut, setIsPrFadingOut] = useState(false);
  const [prStageLabel, setPrStageLabel] = useState('Initializing Pull Request review...');
  const [prReviewError, setPrReviewError] = useState(null);
  const [prReport, setPrReport] = useState(null);
  const [prCritiqueIdx, setPrCritiqueIdx] = useState(0);

  // Apply changes / Continue without applying + Make Pull Request composer state
  const [prFileDecisions, setPrFileDecisions] = useState({}); // { [filePath]: { status: 'applied' | 'skipped', content?: string } }
  const [prInputTitle, setPrInputTitle] = useState('');
  const [prInputContext, setPrInputContext] = useState('');
  const [isCreatingPr, setIsCreatingPr] = useState(false);
  const [makePrFeedback, setMakePrFeedback] = useState(null);

  // ==================== TAB 3: SUMMARY HEALTH INDEX STATE ====================
  const [summaryMode, setSummaryMode] = useState('branch'); // 'branch' | 'pr'
  const [summaryData, setSummaryData] = useState({ branches: [], pullRequests: [] });
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState(null);
  const [selectedSummaryBranchId, setSelectedSummaryBranchId] = useState(defaultBranch);
  const [selectedSummaryPrId, setSelectedSummaryPrId] = useState('');
  const [activeKpi, setActiveKpi] = useState('duplication'); // 'duplication' | 'maintainability' | 'security' | 'oversized'

  const repoPollAbortRef = useRef(false);
  const prPollAbortRef = useRef(false);
  const prMessageInputRef = useRef(null);

  useEffect(() => {
    return () => {
      repoPollAbortRef.current = true;
      prPollAbortRef.current = true;
    };
  }, []);

  // Load all branches for this repository
  const loadBranches = useCallback(async () => {
    if (!repo?.url) return;
    setIsLoadingBranches(true);
    try {
      const qs = new URLSearchParams({
        userKey,
        repoUrl: repo.url,
        defaultBranch: repo.defaultBranch || defaultBranch
      });
      const res = await fetch(
        `/api/repositories/${encodeURIComponent(repoProvider)}/${encodeURIComponent(repoId)}/branches?${qs.toString()}`
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.branches) && data.branches.length > 0) {
        setBranches(data.branches);
        setSelectedBranch((prev) => (data.branches.includes(prev) ? prev : data.branches[0]));
        setPrBranch((prev) => (data.branches.includes(prev) ? prev : data.branches[0]));
      }
    } catch (err) {
      console.warn('[RefactorPilot Branches Warning]', err.message);
    } finally {
      setIsLoadingBranches(false);
    }
  }, [repo?.url, repo?.defaultBranch, repoProvider, repoId, userKey, defaultBranch]);

  useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  // -------------------- TAB 3: SUMMARY HEALTH INDEX LOGIC --------------------
  const loadSummaryMetrics = useCallback(async () => {
    if (!repo?.url) return;
    setIsLoadingSummary(true);
    setSummaryError(null);
    try {
      const qs = new URLSearchParams({
        userKey,
        provider: repoProvider,
        repoId,
        repoFullName: repoTitle,
        repoUrl: repo.url
      });
      const res = await fetch(`/api/refactor-pilot/summary?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load summary health metrics.');
      }
      const branchList = Array.isArray(data.branches) ? data.branches : [];
      const prList = Array.isArray(data.pullRequests) ? data.pullRequests : [];
      setSummaryData({ branches: branchList, pullRequests: prList });

      setSelectedSummaryBranchId((prev) => {
        if (prev && branchList.some((b) => b.id === prev)) return prev;
        const firstReviewed = branchList.find((b) => b.reviewed);
        return (firstReviewed || branchList[0])?.id || '';
      });

      setSelectedSummaryPrId((prev) => {
        if (prev && prList.some((p) => p.id === prev)) return prev;
        const firstReviewed = prList.find((p) => p.reviewed);
        return (firstReviewed || prList[0])?.id || '';
      });
    } catch (err) {
      setSummaryError(err.message || 'Could not load codebase summary metrics.');
    } finally {
      setIsLoadingSummary(false);
    }
  }, [repo?.url, userKey, repoProvider, repoId, repoTitle]);

  useEffect(() => {
    if (activeTab === 'summary') {
      loadSummaryMetrics();
    }
  }, [activeTab, loadSummaryMetrics]);

  const KPI_CONFIG = useMemo(
    () => [
      {
        id: 'duplication',
        label: 'Code Duplication Rate',
        field: 'duplicationPct',
        icon: Copy,
        lowerIsBetter: true,
        benchmarkText: 'Lower is better (< 3%)',
        colorClass: 'text-cyan-600 dark:text-cyan-400',
        strokeHex: '#06b6d4',
        describe: (m) =>
          `${m.duplicatedLinesCount ?? 0} / ${m.totalNormalizedLines ?? 0} normalized lines duplicated • Benchmark < 3%`
      },
      {
        id: 'maintainability',
        label: 'Maintainability',
        field: 'maintainabilityPct',
        icon: Wrench,
        lowerIsBetter: false,
        benchmarkText: 'Higher is better',
        colorClass: 'text-blue-600 dark:text-[#58a6ff]',
        strokeHex: '#3b82f6',
        describe: (m) =>
          `${m.filesLe800 ?? 0} / ${m.totalFiles ?? 0} files ≤ 800 lines • Avg with (100 - ${m.duplicationPct ?? 0}% dup)`
      },
      {
        id: 'security',
        label: 'Security',
        field: 'securityPct',
        icon: ShieldCheck,
        lowerIsBetter: false,
        benchmarkText: 'Higher is better',
        colorClass: 'text-emerald-600 dark:text-emerald-400',
        strokeHex: '#10b981',
        describe: (m) =>
          `Critical: ${m.severityCounts?.critical ?? 0} • High: ${m.severityCounts?.high ?? 0} • Moderate: ${
            m.severityCounts?.moderate ?? 0
          } • Low: ${m.severityCounts?.low ?? 0}`
      },
      {
        id: 'oversized',
        label: 'Oversized files',
        field: 'oversizedSharePct',
        icon: FileWarning,
        lowerIsBetter: false,
        benchmarkText: 'Higher share ≤ 700L is better',
        colorClass: 'text-violet-600 dark:text-violet-400',
        strokeHex: '#8b5cf6',
        describe: (m) =>
          `${m.oversizedCount ?? 0} oversized file(s) (> 700 lines) • ${m.filesLe700 ?? 0} / ${m.totalFiles ?? 0} files ≤ 700 lines`
      }
    ],
    []
  );

  const summaryItemsList = summaryMode === 'branch' ? summaryData.branches : summaryData.pullRequests;
  const activeSummaryId = summaryMode === 'branch' ? selectedSummaryBranchId : selectedSummaryPrId;
  const activeSummaryItem =
    summaryItemsList.find((item) => item.id === activeSummaryId) || summaryItemsList[0] || null;
  const activeKpiMeta = KPI_CONFIG.find((k) => k.id === activeKpi) || KPI_CONFIG[0];

  const resolveKpiDisplay = useCallback((metrics, field) => {
    if (!metrics?.current) return null;
    const curr = metrics.current;
    const prev = metrics.previous || curr;
    const post = metrics.postRefactor || curr;
    const currentRaw = Number(curr[field] ?? 0);

    if (metrics.hasHistoricalRun) {
      const olderPct = Number(prev[field] ?? currentRaw);
      const improvedPct = currentRaw;
      return { olderPct, improvedPct, displayMetrics: curr };
    }

    const olderPct = currentRaw;
    const improvedPct = Number(post[field] ?? currentRaw);
    return { olderPct, improvedPct, displayMetrics: post };
  }, []);

  const gaugeStats = useMemo(() => {
    const resolved = resolveKpiDisplay(activeSummaryItem?.metrics, activeKpiMeta.field);
    if (!resolved) {
      return {
        hasMetrics: false,
        improvedPct: 0,
        olderPct: 0,
        detailText: 'No review has been generated for this item yet.',
        deltaText: 'Run a review first to compute live KPI percentages.'
      };
    }

    const { olderPct, improvedPct, displayMetrics } = resolved;
    const deltaLabel =
      olderPct > improvedPct
        ? `Reduced from ${olderPct}% to ${improvedPct}%`
        : olderPct < improvedPct
        ? `Improved from ${olderPct}% to ${improvedPct}%`
        : `Reduced from ${olderPct}% to ${improvedPct}%`;

    const hasHistoricalRun = Boolean(activeSummaryItem?.metrics?.hasHistoricalRun);

    return {
      hasMetrics: true,
      improvedPct: Math.min(100, Math.max(0, improvedPct)),
      olderPct,
      hasHistoricalRun,
      detailText: activeKpiMeta.describe(displayMetrics),
      deltaText: hasHistoricalRun
        ? `${deltaLabel} (previous review → latest review)`
        : `${deltaLabel}${olderPct !== improvedPct ? ' (previous baseline → after fixes)' : ' (baseline)'}`
    };
  }, [activeSummaryItem, activeKpiMeta, resolveKpiDisplay]);

  // -------------------- TAB 1: REPO DEBT REVIEW LOGIC --------------------
  // Reports in Repository Debt Review are generated freshly only when the user clicks "Begin Review"
  const activeRepoCritique = (report?.critiques || [])[selectedCritiqueIdx] || (report?.critiques || [])[0] || null;

  const appliedRepoFilesList = useMemo(() => {
    return Object.entries(repoFileDecisions)
      .filter(([, v]) => v?.status === 'applied' && typeof v.content === 'string')
      .map(([filePath, v]) => ({ filePath, content: v.content }));
  }, [repoFileDecisions]);

  const handleBeginRepoReview = async () => {
    if (!repo?.url || isReviewing) return;
    repoPollAbortRef.current = true;
    await new Promise((r) => setTimeout(r, 0));
    repoPollAbortRef.current = false;

    setReviewError(null);
    setCommitFeedback(null);
    setRepoFileDecisions({});
    setCommitTitle('');
    setIsFadingOut(false);
    setIsReviewing(true);
    setReviewStageLabel('Stage 1: Fetching branch source files & running local AST/secret scan...');

    try {
      const startRes = await fetch('/api/refactor-pilot/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userKey,
          provider: repoProvider,
          repoId,
          repoUrl: repo.url,
          repoFullName: repoTitle,
          branch: selectedBranch,
          rootDir: repo.rootDir || '/'
        })
      });
      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.reviewId) {
        throw new Error(startData.error || 'Failed to initiate repository review.');
      }

      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (repoPollAbortRef.current) return;
        await new Promise((r) => setTimeout(r, 900));
        if (repoPollAbortRef.current) return;

        const pollRes = await fetch(`/api/refactor-pilot/review/${encodeURIComponent(startData.reviewId)}`);
        const pollData = await pollRes.json().catch(() => ({}));
        if (!pollRes.ok) throw new Error(pollData.error || 'Failed to check review progress.');
        if (pollData.stageLabel) setReviewStageLabel(pollData.stageLabel);

        if (pollData.status === 'completed') {
          setIsFadingOut(true);
          await new Promise((r) => setTimeout(r, 380));
          if (repoPollAbortRef.current) return;
          setReport(pollData.report || null);
          setSelectedCritiqueIdx(0);
          setIsFadingOut(false);
          setIsReviewing(false);
          return;
        }
        if (pollData.status === 'failed') {
          throw new Error(pollData.error || 'Repository review failed.');
        }
      }
      throw new Error('Review timed out waiting for completion.');
    } catch (err) {
      if (!repoPollAbortRef.current) {
        setIsFadingOut(false);
        setIsReviewing(false);
        setReviewError(err.message || 'Failed to complete repository debt review.');
      }
    }
  };

  const advanceFlaggedFileOrFocusCommit = (totalCount) => {
    if (selectedCritiqueIdx + 1 < totalCount) {
      setSelectedCritiqueIdx(selectedCritiqueIdx + 1);
      return;
    }
    setTimeout(() => {
      if (repoCommitInputRef.current) {
        repoCommitInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (!repoCommitInputRef.current.disabled) {
          repoCommitInputRef.current.focus();
        }
      }
    }, 60);
  };

  const handleApplyRepoChange = (critiqueItem) => {
    if (!critiqueItem) return;
    setRepoFileDecisions((prev) => ({
      ...prev,
      [critiqueItem.filePath]: { status: 'applied', content: critiqueItem.refactoredCode }
    }));
    setCommitFeedback(null);
    advanceFlaggedFileOrFocusCommit((report?.critiques || []).length);
  };

  const handleContinueWithoutApplyingRepo = (critiqueItem) => {
    if (!critiqueItem) return;
    setRepoFileDecisions((prev) => ({
      ...prev,
      [critiqueItem.filePath]: { status: 'skipped' }
    }));
    setCommitFeedback(null);
    advanceFlaggedFileOrFocusCommit((report?.critiques || []).length);
  };

  const handleCommitRepoChanges = async () => {
    if (appliedRepoFilesList.length === 0 || !repo?.url || isCommitting) return;
    setIsCommitting(true);
    setCommitFeedback(null);
    try {
      const targetBranchName = report?.branch || selectedBranch;
      const defaultMsg =
        appliedRepoFilesList.length === 1
          ? `Refactor ${appliedRepoFilesList[0].filePath} to resolve technical debt`
          : `Refactor ${appliedRepoFilesList.length} flagged files on ${targetBranchName} to resolve technical debt`;
      const fullMessage = commitTitle.trim() || defaultMsg;

      const res = await fetch('/api/refactor-pilot/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userKey,
          provider: repoProvider,
          repoId,
          repoFullName: repoTitle,
          repoUrl: repo.url,
          branch: targetBranchName,
          fileModifications: appliedRepoFilesList,
          commitMessage: fullMessage
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to commit changes to repository.');

      const committedSet = new Set(appliedRepoFilesList.map((f) => f.filePath));
      setReport((prev) => {
        if (!prev?.critiques) return prev;
        return {
          ...prev,
          critiques: prev.critiques.map((c) =>
            committedSet.has(c.filePath)
              ? { ...c, committedSha: data.commit?.commitSha, committedUrl: data.commit?.commitUrl }
              : c
          )
        };
      });
      setRepoFileDecisions({});
      setCommitTitle('');
      setCommitFeedback({
        type: 'success',
        message: `Committed ${appliedRepoFilesList.length} applied file(s) to branch "${targetBranchName}".`,
        commitSha: data.commit?.commitSha,
        commitUrl: data.commit?.commitUrl
      });
    } catch (err) {
      setCommitFeedback({ type: 'error', message: err.message || 'Commit failed.' });
    } finally {
      setIsCommitting(false);
    }
  };

  // -------------------- TAB 2: PULL REQUEST DEBT REVIEW LOGIC --------------------
  const loadPullRequestsForBranch = useCallback(
    async (branchName) => {
      if (!repo?.url || !branchName) return;
      setIsLoadingPrs(true);
      setPrListError(null);
      try {
        const qs = new URLSearchParams({
          userKey,
          repoUrl: repo.url,
          branch: branchName
        });
        const res = await fetch(
          `/api/repositories/${encodeURIComponent(repoProvider)}/${encodeURIComponent(repoId)}/pull-requests?${qs.toString()}`
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load pull requests for this branch.');
        }
        setPullRequests(Array.isArray(data.pullRequests) ? data.pullRequests : []);
      } catch (err) {
        setPullRequests([]);
        setPrListError(err.message || 'Could not load pull requests.');
      } finally {
        setIsLoadingPrs(false);
      }
    },
    [repo?.url, repoProvider, repoId, userKey]
  );

  useEffect(() => {
    if (activeTab === 'pr-debt-review') {
      loadPullRequestsForBranch(prBranch);
    }
  }, [activeTab, prBranch, loadPullRequestsForBranch]);

  const loadSavedPrReview = useCallback(
    async (prItem) => {
      if (!repoId || !prItem?.number) return;
      setActivePr(prItem);
      setPrReviewError(null);
      setPrFileDecisions({});
      setMakePrFeedback(null);
      setPrInputTitle(`RefactorPilot: Technical Debt Fixes for PR #${prItem.number}`);
      setPrInputContext(
        `Follow-up refactoring addressing technical debt identified during PR #${prItem.number} ("${prItem.title}") review.`
      );
      try {
        const qs = new URLSearchParams({
          userKey,
          provider: repoProvider,
          repoId,
          repoFullName: repoTitle,
          branch: prBranch,
          prNumber: prItem.number
        });
        const res = await fetch(`/api/refactor-pilot/pr-review?${qs.toString()}`);
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.found && data.review?.report) {
          setPrReport(data.review.report);
          setPrCritiqueIdx(0);
        } else {
          setPrReport(null);
        }
      } catch (err) {
        console.warn('[Load Saved PR Review Warning]', err.message);
      }
    },
    [userKey, repoProvider, repoId, repoTitle, prBranch]
  );

  const handleBeginPrReview = async (prItem) => {
    if (!repo?.url || !prItem?.number || isPrReviewing) return;

    prPollAbortRef.current = true;
    await new Promise((r) => setTimeout(r, 0));
    prPollAbortRef.current = false;

    setActivePr(prItem);
    setPrReviewError(null);
    setPrFileDecisions({});
    setMakePrFeedback(null);
    setPrInputTitle(`RefactorPilot: Technical Debt Fixes for PR #${prItem.number}`);
    setPrInputContext(
      `Fixes contract-preserving technical debt findings from PR #${prItem.number} ("${prItem.title}").`
    );
    setIsPrFadingOut(false);
    setIsPrReviewing(true);
    setPrStageLabel(`Stage 1: Fetching PR #${prItem.number} description, diff hunks & source files...`);

    try {
      const startRes = await fetch('/api/refactor-pilot/pr-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userKey,
          provider: repoProvider,
          repoId,
          repoUrl: repo.url,
          repoFullName: repoTitle,
          branch: prBranch,
          prNumber: prItem.number,
          rootDir: repo.rootDir || '/'
        })
      });
      const startData = await startRes.json().catch(() => ({}));
      if (!startRes.ok || !startData.reviewId) {
        throw new Error(startData.error || 'Failed to initiate pull request review.');
      }

      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (prPollAbortRef.current) return;
        await new Promise((r) => setTimeout(r, 900));
        if (prPollAbortRef.current) return;

        const pollRes = await fetch(`/api/refactor-pilot/pr-review/${encodeURIComponent(startData.reviewId)}`);
        const pollData = await pollRes.json().catch(() => ({}));
        if (!pollRes.ok) throw new Error(pollData.error || 'Failed to check pull request review status.');
        if (pollData.stageLabel) setPrStageLabel(pollData.stageLabel);

        if (pollData.status === 'completed') {
          setIsPrFadingOut(true);
          await new Promise((r) => setTimeout(r, 380));
          if (prPollAbortRef.current) return;
          setPrReport(pollData.report || null);
          setPrCritiqueIdx(0);
          setIsPrFadingOut(false);
          setIsPrReviewing(false);
          return;
        }
        if (pollData.status === 'failed') {
          throw new Error(pollData.error || 'Pull request review failed.');
        }
      }
      throw new Error('Pull request review timed out waiting for completion.');
    } catch (err) {
      if (!prPollAbortRef.current) {
        setIsPrFadingOut(false);
        setIsPrReviewing(false);
        setPrReviewError(err.message || 'Failed to complete pull request debt review.');
      }
    }
  };

  const activePrCritique = (prReport?.critiques || [])[prCritiqueIdx] || (prReport?.critiques || [])[0] || null;

  const focusPrMessageInput = () => {
    setTimeout(() => {
      if (prMessageInputRef.current) {
        prMessageInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        prMessageInputRef.current.focus();
      }
    }, 50);
  };

  const handleApplyPrChange = (critiqueItem) => {
    if (!critiqueItem) return;
    setPrFileDecisions((prev) => ({
      ...prev,
      [critiqueItem.filePath]: { status: 'applied', content: critiqueItem.refactoredCode }
    }));
    setMakePrFeedback(null);
    focusPrMessageInput();
  };

  const handleContinueWithoutApplying = (critiqueItem) => {
    if (!critiqueItem) return;
    setPrFileDecisions((prev) => ({
      ...prev,
      [critiqueItem.filePath]: { status: 'skipped' }
    }));
    setMakePrFeedback(null);
    focusPrMessageInput();
  };

  const appliedFilesList = useMemo(() => {
    return Object.entries(prFileDecisions)
      .filter(([, v]) => v?.status === 'applied' && typeof v.content === 'string')
      .map(([filePath, v]) => ({ filePath, content: v.content }));
  }, [prFileDecisions]);

  const handleMakePullRequest = async () => {
    if (!repo?.url || isCreatingPr) return;
    setIsCreatingPr(true);
    setMakePrFeedback(null);
    try {
      const res = await fetch('/api/refactor-pilot/pull-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userKey,
          provider: repoProvider,
          repoId,
          repoFullName: repoTitle,
          repoUrl: repo.url,
          branch: prBranch,
          prNumber: activePr?.number || '',
          sourceBranch: activePr?.headBranch || '',
          title: prInputTitle.trim() || `RefactorPilot Fixes for Branch ${prBranch}`,
          description: prInputContext.trim(),
          fileModifications: appliedFilesList
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create Pull Request.');
      }
      setMakePrFeedback({
        type: 'success',
        message: `Pull Request #${data.pullRequest?.prNumber || ''} created targeting "${data.pullRequest?.baseBranch || prBranch}" (${data.pullRequest?.commitCount ?? 0} applied file commit(s)).`,
        prUrl: data.pullRequest?.prUrl,
        prNumber: data.pullRequest?.prNumber
      });
    } catch (err) {
      setMakePrFeedback({
        type: 'error',
        message: err.message || 'Pull Request creation failed.'
      });
    } finally {
      setIsCreatingPr(false);
    }
  };

  return (
    <div className="flex-1 min-h-[calc(100vh-65px)] bg-white dark:bg-[#0d1117] text-[#24292f] dark:text-[#c9d1d9] p-4 sm:p-6 lg:p-8 overflow-y-auto transition-colors duration-200">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header + Sub-Navigation Block */}
        <div className="border-b border-[#d0d7de] dark:border-[#30363d]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5">
            <div>
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40 mb-2">
                <FolderGit2 className="w-3.5 h-3.5" />
                <span>Refactoring Space</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#24292f] dark:text-white tracking-tight font-sans">
                {repoTitle}
              </h1>
            </div>

            {onBack && (
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] border border-[#d0d7de] dark:border-[#30363d] text-xs font-mono font-medium text-[#24292f] dark:text-slate-200 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Workspaces</span>
                </button>
              </div>
            )}
          </div>

          <nav
            role="tablist"
            aria-label="Refactoring Space Sections"
            className="flex items-center gap-6 overflow-x-auto -mb-px"
          >
            {SUB_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={isActive}
                  aria-controls={`panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative inline-flex items-center gap-2 pb-3 pt-1 text-xs sm:text-sm font-sans whitespace-nowrap transition-colors ${
                    isActive
                      ? 'text-blue-600 dark:text-[#58a6ff] font-semibold'
                      : 'text-[#57606a] dark:text-[#8b949e] hover:text-[#24292f] dark:hover:text-[#c9d1d9] font-medium'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{tab.label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-blue-600 dark:bg-[#58a6ff] rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* ==================== TAB 1: REPOSITORY DEBT REVIEW ==================== */}
        {activeTab === 'repo-debt-review' && (
          <div id="panel-repo-debt-review" role="tabpanel" aria-labelledby="tab-repo-debt-review" className="space-y-6">
            <div className="p-4 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
                <label
                  htmlFor="refactor-branch-select"
                  className="text-xs font-mono font-semibold text-[#57606a] dark:text-[#8b949e] uppercase tracking-wider shrink-0 flex items-center gap-1.5"
                >
                  <GitBranch className="w-3.5 h-3.5 text-blue-600 dark:text-[#58a6ff]" />
                  <span>Target Branch</span>
                </label>

                <div className="relative flex-1 max-w-xs">
                  <select
                    id="refactor-branch-select"
                    value={selectedBranch}
                    onChange={(e) => {
                      setSelectedBranch(e.target.value);
                      setReport(null);
                      setReviewError(null);
                      setRepoFileDecisions({});
                      setCommitTitle('');
                      setCommitFeedback(null);
                    }}
                    disabled={isReviewing}
                    className="w-full appearance-none pl-3 pr-8 py-2 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs sm:text-sm font-mono text-[#24292f] dark:text-[#c9d1d9] focus:outline-none focus:border-blue-500 disabled:opacity-60"
                  >
                    {branches.map((br) => (
                      <option key={br} value={br}>
                        {br}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[#57606a] dark:text-[#8b949e] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <span className="text-[11px] font-mono text-[#57606a] dark:text-[#8b949e] flex items-center gap-1">
                  {isLoadingBranches ? (
                    <>
                      <RefreshCw className="w-3 h-3 animate-spin" />
                      <span>Loading branches...</span>
                    </>
                  ) : (
                    <span>{branches.length} branch{branches.length === 1 ? '' : 'es'} available</span>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={handleBeginRepoReview}
                disabled={isReviewing}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors shrink-0"
              >
                {isReviewing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Reviewing...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Begin Review</span>
                  </>
                )}
              </button>
            </div>

            {reviewError && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs font-mono text-rose-700 dark:text-rose-300 flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{reviewError}</span>
              </div>
            )}

            {isReviewing && <ReviewLoadingCard stageLabel={reviewStageLabel} isFadingOut={isFadingOut} />}

            {!isReviewing && report && (
              <div className="space-y-6">
                <DebtReviewReportView
                  report={report}
                  selectedCritiqueIdx={selectedCritiqueIdx}
                  onSelectCritiqueIdx={setSelectedCritiqueIdx}
                  activeCritique={activeRepoCritique}
                  fileDecisions={repoFileDecisions}
                  renderDiffFooter={(critique) => {
                    const decision = repoFileDecisions[critique.filePath];
                    const totalFlagged = (report.critiques || []).length;
                    return (
                      <div className="px-5 py-3.5 bg-[#f6f8fa] dark:bg-[#161b22] border-t border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs font-mono text-[#57606a] dark:text-[#8b949e] flex flex-wrap items-center gap-2">
                          <span>
                            Target Branch: <strong className="text-[#24292f] dark:text-white">{report.branch}</strong>
                            <span className="ml-2">({selectedCritiqueIdx + 1} / {totalFlagged})</span>
                          </span>
                          {decision?.status === 'applied' && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold">
                              Applied to File ({appliedRepoFilesList.length} queued)
                            </span>
                          )}
                          {decision?.status === 'skipped' && (
                            <span className="px-2 py-0.5 rounded bg-slate-500/15 text-[#57606a] dark:text-slate-300 border border-slate-500/30">
                              Kept Original (Skipped)
                            </span>
                          )}
                          {critique.committedSha && (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              • Committed ({critique.committedSha.slice(0, 7)})
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!critique.hasChanges || isCommitting}
                            onClick={() => handleApplyRepoChange(critique)}
                            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                              decision?.status === 'applied'
                                ? 'bg-[#238636] text-white ring-2 ring-emerald-400/50'
                                : 'bg-[#238636] hover:bg-[#2ea043] text-white'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Apply Changes</span>
                          </button>

                          <button
                            type="button"
                            disabled={isCommitting}
                            onClick={() => handleContinueWithoutApplyingRepo(critique)}
                            className="px-3.5 py-2 rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-semibold text-[#24292f] dark:text-[#c9d1d9] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                          >
                            <span>Continue without applying</span>
                          </button>
                        </div>
                      </div>
                    );
                  }}
                />

                {/* Bottom Commit Bar Below Entire Branch Review Report */}
                {(report.critiques || []).length > 0 && (
                  <section className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <GitCommitHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <h3 className="text-sm font-bold text-[#24292f] dark:text-white font-sans">
                          Commit Applied Changes to <code className="font-mono text-blue-600 dark:text-[#58a6ff]">{report.branch}</code>
                        </h3>
                      </div>
                      <span className="text-xs font-mono text-[#57606a] dark:text-[#8b949e]">
                        {appliedRepoFilesList.length > 0
                          ? `${appliedRepoFilesList.length} file(s) staged: ${appliedRepoFilesList.map((f) => f.filePath).join(', ')}`
                          : 'No files applied yet — click "Apply Changes" on flagged files above'}
                      </span>
                    </div>

                    {commitFeedback && (
                      <div
                        className={`p-3 rounded-lg text-xs font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-2 border ${
                          commitFeedback.type === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700/50 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        <span>{commitFeedback.message}</span>
                        {commitFeedback.commitUrl && (
                          <a
                            href={commitFeedback.commitUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-semibold shrink-0 inline-flex items-center gap-1"
                          >
                            <span>View Commit {commitFeedback.commitSha ? `(${commitFeedback.commitSha.slice(0, 7)})` : ''}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      <input
                        ref={repoCommitInputRef}
                        type="text"
                        value={commitTitle}
                        onChange={(e) => setCommitTitle(e.target.value)}
                        disabled={appliedRepoFilesList.length === 0 || isCommitting}
                        placeholder={
                          appliedRepoFilesList.length === 0
                            ? 'Apply changes to at least one flagged file to enter a commit message...'
                            : `Enter commit message for ${appliedRepoFilesList.length} applied file(s)...`
                        }
                        className="flex-1 px-3.5 py-2 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs font-mono text-[#24292f] dark:text-[#c9d1d9] focus:outline-none focus:border-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                      />

                      <button
                        type="button"
                        onClick={handleCommitRepoChanges}
                        disabled={appliedRepoFilesList.length === 0 || isCommitting}
                        className="px-4 py-2 rounded-lg bg-[#238636] hover:bg-[#2ea043] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-xs shrink-0"
                      >
                        {isCommitting ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Committing...</span>
                          </>
                        ) : (
                          <>
                            <GitCommitHorizontal className="w-3.5 h-3.5" />
                            <span>Commit changes</span>
                          </>
                        )}
                      </button>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 2: PULL REQUEST DEBT REVIEW ==================== */}
        {activeTab === 'pr-debt-review' && (
          <div id="panel-pr-debt-review" role="tabpanel" aria-labelledby="tab-pr-debt-review" className="space-y-6">
            {/* Branch Selector Dropdown */}
            <div className="p-4 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
                <label
                  htmlFor="pr-branch-select"
                  className="text-xs font-mono font-semibold text-[#57606a] dark:text-[#8b949e] uppercase tracking-wider shrink-0 flex items-center gap-1.5"
                >
                  <GitBranch className="w-3.5 h-3.5 text-blue-600 dark:text-[#58a6ff]" />
                  <span>Branch</span>
                </label>

                <div className="relative flex-1 max-w-xs">
                  <select
                    id="pr-branch-select"
                    value={prBranch}
                    onChange={(e) => {
                      setPrBranch(e.target.value);
                      setActivePr(null);
                      setPrReport(null);
                    }}
                    disabled={isPrReviewing}
                    className="w-full appearance-none pl-3 pr-8 py-2 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs sm:text-sm font-mono text-[#24292f] dark:text-[#c9d1d9] focus:outline-none focus:border-blue-500 disabled:opacity-60"
                  >
                    {branches.map((br) => (
                      <option key={br} value={br}>
                        {br}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[#57606a] dark:text-[#8b949e] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <span className="text-[11px] font-mono text-[#57606a] dark:text-[#8b949e]">
                  {isLoadingBranches ? 'Loading branches...' : `${branches.length} branch${branches.length === 1 ? '' : 'es'} available`}
                </span>
              </div>

              <button
                type="button"
                onClick={() => loadPullRequestsForBranch(prBranch)}
                disabled={isLoadingPrs}
                className="px-3.5 py-2 rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-mono text-[#24292f] dark:text-[#c9d1d9] inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingPrs ? 'animate-spin' : ''}`} />
                <span>Refresh PRs</span>
              </button>
            </div>

            {prListError && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs font-mono text-rose-700 dark:text-rose-300 flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{prListError}</span>
              </div>
            )}

            {/* Dynamic Pull Requests List for Selected Branch */}
            <div className="rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#d0d7de] dark:border-[#30363d] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <GitPullRequest className="w-4 h-4 text-blue-600 dark:text-[#58a6ff]" />
                  <h2 className="text-sm font-bold text-[#24292f] dark:text-white font-sans">
                    Pull Requests on <code className="font-mono text-blue-600 dark:text-[#58a6ff]">{prBranch}</code>
                  </h2>
                </div>
                <span className="text-xs font-mono text-[#57606a] dark:text-[#8b949e]">
                  {isLoadingPrs ? 'Fetching...' : `${pullRequests.length} pull request(s)`}
                </span>
              </div>

              {isLoadingPrs ? (
                <div className="p-6 text-center text-xs font-mono text-[#57606a] dark:text-[#8b949e] flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-blue-600 dark:text-[#58a6ff]" />
                  <span>Loading pull requests from {repoProvider.toUpperCase()}...</span>
                </div>
              ) : pullRequests.length === 0 ? (
                <div className="p-6 text-center text-xs font-mono text-[#57606a] dark:text-[#8b949e]">
                  No pull requests found targeting or originating from branch "{prBranch}".
                </div>
              ) : (
                <div className="divide-y divide-[#d0d7de] dark:divide-[#30363d] bg-white dark:bg-[#0d1117]">
                  {pullRequests.map((prItem) => {
                    const isSelectedPr = activePr?.number === prItem.number;
                    const stateStyle = PR_STATE_BADGE[String(prItem.state || 'open').toLowerCase()] || PR_STATE_BADGE.open;
                    return (
                      <div
                        key={prItem.number}
                        className={`p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                          isSelectedPr ? 'bg-blue-50/40 dark:bg-blue-950/20' : 'hover:bg-[#f6f8fa]/70 dark:hover:bg-[#161b22]/50'
                        }`}
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono font-bold text-blue-600 dark:text-[#58a6ff]">
                              #{prItem.number}
                            </span>
                            <button
                              type="button"
                              onClick={() => loadSavedPrReview(prItem)}
                              className="text-sm font-bold text-[#24292f] dark:text-white font-sans text-left hover:text-blue-600 dark:hover:text-[#58a6ff] transition-colors truncate"
                            >
                              {prItem.title}
                            </button>
                            <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${stateStyle}`}>
                              {prItem.state}
                            </span>
                            {prItem.htmlUrl && (
                              <a
                                href={prItem.htmlUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#57606a] dark:text-[#8b949e] hover:text-blue-600 dark:hover:text-[#58a6ff]"
                                title="Open pull request on Git provider"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>

                          <p className="text-xs text-[#57606a] dark:text-[#c9d1d9] font-sans line-clamp-2 leading-relaxed">
                            {prItem.shortDescription}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#57606a] dark:text-[#8b949e]">
                            <span>Author: @{prItem.author}</span>
                            <span>•</span>
                            <span>
                              {prItem.headBranch} → {prItem.baseBranch}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleBeginPrReview(prItem)}
                          disabled={isPrReviewing}
                          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors shrink-0 self-start sm:self-center"
                        >
                          {isPrReviewing && isSelectedPr ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>Reviewing...</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5 fill-white" />
                              <span>Begin Review</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {prReviewError && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs font-mono text-rose-700 dark:text-rose-300 flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{prReviewError}</span>
              </div>
            )}

            {isPrReviewing && <ReviewLoadingCard stageLabel={prStageLabel} isFadingOut={isPrFadingOut} />}

            {/* Generated PR Debt Review Reports + Apply / Continue + Make Pull Request Controls */}
            {!isPrReviewing && prReport && (
              <DebtReviewReportView
                report={prReport}
                selectedCritiqueIdx={prCritiqueIdx}
                onSelectCritiqueIdx={setPrCritiqueIdx}
                activeCritique={activePrCritique}
                renderDiffFooter={(critique) => {
                  const decision = prFileDecisions[critique.filePath];
                  return (
                    <div className="px-5 py-4 bg-[#f6f8fa] dark:bg-[#161b22] border-t border-[#d0d7de] dark:border-[#30363d] space-y-4">
                      {/* Step A: Apply changes vs Continue without applying */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs font-mono text-[#57606a] dark:text-[#8b949e] flex flex-wrap items-center gap-2">
                          <span>
                            Decision for <strong className="text-[#24292f] dark:text-white">{critique.filePath}</strong>:
                          </span>
                          {decision?.status === 'applied' && (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold">
                              Optimized Changes Applied ({appliedFilesList.length} queued)
                            </span>
                          )}
                          {decision?.status === 'skipped' && (
                            <span className="px-2 py-0.5 rounded bg-slate-500/15 text-[#57606a] dark:text-slate-300 border border-slate-500/30">
                              Kept Original Code (Skipped)
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!critique.hasChanges || isCreatingPr}
                            onClick={() => handleApplyPrChange(critique)}
                            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                              decision?.status === 'applied'
                                ? 'bg-[#238636] text-white ring-2 ring-emerald-400/50'
                                : 'bg-[#238636] hover:bg-[#2ea043] text-white'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Apply changes</span>
                          </button>

                          <button
                            type="button"
                            disabled={isCreatingPr}
                            onClick={() => handleContinueWithoutApplying(critique)}
                            className="px-3.5 py-2 rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-semibold text-[#24292f] dark:text-[#c9d1d9] inline-flex items-center gap-1.5 transition-colors"
                          >
                            <span>Continue without applying</span>
                          </button>
                        </div>
                      </div>

                      {/* Step B: Pull Request Message + Context Input Row with Rightmost "Make Pull Request" Button */}
                      <div className="pt-3 border-t border-[#d0d7de] dark:border-[#30363d] space-y-2.5">
                        {makePrFeedback && (
                          <div
                            className={`p-3 rounded-lg text-xs font-mono flex flex-col sm:flex-row sm:items-center justify-between gap-2 border ${
                              makePrFeedback.type === 'success'
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700/50 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            <span>{makePrFeedback.message}</span>
                            {makePrFeedback.prUrl && (
                              <a
                                href={makePrFeedback.prUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline font-semibold shrink-0 inline-flex items-center gap-1"
                              >
                                <span>Open PR #{makePrFeedback.prNumber}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}

                        <div className="flex flex-col lg:flex-row lg:items-end gap-3">
                          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <input
                              ref={prMessageInputRef}
                              type="text"
                              value={prInputTitle}
                              onChange={(e) => setPrInputTitle(e.target.value)}
                              placeholder="Enter pull request message / title..."
                              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs font-mono text-[#24292f] dark:text-[#c9d1d9] focus:outline-none focus:border-blue-500"
                            />
                            <input
                              type="text"
                              value={prInputContext}
                              onChange={(e) => setPrInputContext(e.target.value)}
                              placeholder="Add extra context / short description for the pull request..."
                              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-xs font-mono text-[#24292f] dark:text-[#c9d1d9] focus:outline-none focus:border-blue-500"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={handleMakePullRequest}
                            disabled={isCreatingPr}
                            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors shrink-0 lg:ml-auto"
                          >
                            {isCreatingPr ? (
                              <>
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                <span>Creating PR...</span>
                              </>
                            ) : (
                              <>
                                <GitPullRequest className="w-3.5 h-3.5" />
                                <span>Make Pull Request</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        )}

        {/* ==================== TAB 3: SUMMARY ==================== */}
        {activeTab === 'summary' && (
          <div id="panel-summary" role="tabpanel" aria-labelledby="tab-summary" className="space-y-6">
            {/* Switch Selector (Generate Summary for a Branch vs Generate Summary for a Pull Request) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label
                onClick={() => setSummaryMode('branch')}
                className={`p-4 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  summaryMode === 'branch'
                    ? 'bg-blue-50 dark:bg-blue-600/10 border-blue-400 dark:border-violet-500/50 shadow-sm ring-1 ring-blue-400/30 dark:ring-violet-500/30'
                    : 'bg-[#f6f8fa] dark:bg-[#161b22]/60 border-[#d0d7de] dark:border-[#30363d] hover:border-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="summaryMode"
                  checked={summaryMode === 'branch'}
                  onChange={() => setSummaryMode('branch')}
                  className="mt-1 text-violet-600 focus:ring-violet-500"
                />
                <div>
                  <div className="text-xs sm:text-sm font-semibold text-[#24292f] dark:text-white font-sans flex items-center gap-2">
                    <GitBranch className="w-3.5 h-3.5 text-blue-600 dark:text-[#58a6ff]" />
                    <span>Generate Summary for a Branch</span>
                  </div>
                  <p className="text-[11px] text-[#57606a] dark:text-[#8b949e] font-sans mt-1 leading-relaxed">
                    Evaluate Code Duplication Rate, Maintainability, Security, and Oversized files from the latest branch review.
                  </p>
                </div>
              </label>

              <label
                onClick={() => setSummaryMode('pr')}
                className={`p-4 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                  summaryMode === 'pr'
                    ? 'bg-blue-50 dark:bg-blue-600/10 border-blue-400 dark:border-violet-500/50 shadow-sm ring-1 ring-blue-400/30 dark:ring-violet-500/30'
                    : 'bg-[#f6f8fa] dark:bg-[#161b22]/60 border-[#d0d7de] dark:border-[#30363d] hover:border-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="summaryMode"
                  checked={summaryMode === 'pr'}
                  onChange={() => setSummaryMode('pr')}
                  className="mt-1 text-violet-600 focus:ring-violet-500"
                />
                <div>
                  <div className="text-xs sm:text-sm font-semibold text-[#24292f] dark:text-white font-sans flex items-center gap-2">
                    <GitPullRequest className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                    <span>Generate Summary for a Pull Request</span>
                  </div>
                  <p className="text-[11px] text-[#57606a] dark:text-[#8b949e] font-sans mt-1 leading-relaxed">
                    Inspect codebase health KPIs derived from the most recent technical debt review of each Pull Request.
                  </p>
                </div>
              </label>
            </div>

            {summaryError && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs font-mono text-rose-700 dark:text-rose-300 flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{summaryError}</span>
              </div>
            )}

            {/* Split Screen Health Index Container */}
            <div className="rounded-2xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] overflow-hidden shadow-sm">
              {/* Top Health Header Bar */}
              <div className="px-5 py-4 border-b border-[#d0d7de] dark:border-[#30363d] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white/70 dark:bg-[#0d1117]/60">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[#24292f] dark:text-white font-sans">
                      Repository Health Index • {repoTitle}
                    </h2>
                    <p className="text-[11px] text-[#57606a] dark:text-[#8b949e] font-sans">
                      Select a {summaryMode === 'branch' ? 'branch' : 'pull request'} on the left and click any KPI parameter below for live metrics
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={loadSummaryMetrics}
                  disabled={isLoadingSummary}
                  className="px-3.5 py-2 rounded-lg border border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#161b22] hover:bg-[#eaeef2] dark:hover:bg-[#1c2128] text-xs font-mono text-[#24292f] dark:text-[#c9d1d9] inline-flex items-center gap-2 transition-colors self-start sm:self-auto"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSummary ? 'animate-spin' : ''}`} />
                  <span>{isLoadingSummary ? 'Refreshing...' : 'Refresh Live Metrics'}</span>
                </button>
              </div>

              {/* 2-Column Split Layout */}
              <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* LEFT COLUMN: All Branches or All Pull Requests */}
                <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] p-4 flex flex-col">
                  <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#57606a] dark:text-[#8b949e] pb-3 mb-3 border-b border-[#d0d7de] dark:border-[#30363d]">
                    <span>
                      {summaryMode === 'branch'
                        ? `Branches (${summaryItemsList.length})`
                        : `Pull Requests (${summaryItemsList.length})`}
                    </span>
                    <span>Click to inspect</span>
                  </div>

                  {isLoadingSummary && summaryItemsList.length === 0 ? (
                    <div className="py-12 text-center text-xs font-mono text-[#57606a] dark:text-[#8b949e] flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-blue-600 dark:text-[#58a6ff]" />
                      <span>Loading {summaryMode === 'branch' ? 'branches' : 'pull requests'}...</span>
                    </div>
                  ) : summaryItemsList.length === 0 ? (
                    <div className="py-12 text-center text-xs font-mono text-[#57606a] dark:text-[#8b949e]">
                      {summaryMode === 'branch'
                        ? 'No branches found for this repository.'
                        : 'No pull requests found in this repository.'}
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
                      {summaryItemsList.map((item) => {
                        const isSelected = activeSummaryItem?.id === item.id;
                        const itemResolved = resolveKpiDisplay(item.metrics, activeKpiMeta.field);
                        const itemMetricVal = itemResolved?.improvedPct;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              summaryMode === 'branch'
                                ? setSelectedSummaryBranchId(item.id)
                                : setSelectedSummaryPrId(item.id)
                            }
                            className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                              isSelected
                                ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-500/70 shadow-xs'
                                : 'bg-[#f6f8fa] dark:bg-[#161b22]/70 border-[#d0d7de] dark:border-[#30363d] hover:border-slate-400 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    item.reviewed ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                                  }`}
                                />
                                <span
                                  className={`text-xs sm:text-sm font-bold truncate font-sans ${
                                    isSelected ? 'text-amber-700 dark:text-amber-300' : 'text-[#24292f] dark:text-white'
                                  }`}
                                >
                                  {summaryMode === 'branch' ? item.name : `#${item.number} · ${item.title}`}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                                <span
                                  className={`px-2 py-0.5 rounded border uppercase ${
                                    item.reviewed
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                      : 'bg-slate-500/10 text-[#57606a] dark:text-slate-400 border-[#d0d7de] dark:border-slate-700'
                                  }`}
                                >
                                  {item.reviewed ? 'Reviewed' : 'Not Reviewed'}
                                </span>
                                {summaryMode === 'pr' && item.headBranch && (
                                  <span className="text-[#57606a] dark:text-[#8b949e] truncate">
                                    {item.headBranch} → {item.baseBranch}
                                  </span>
                                )}
                                {summaryMode === 'branch' && item.isDefault && (
                                  <span className="text-blue-600 dark:text-[#58a6ff]">default</span>
                                )}
                                {typeof item.totalIssues === 'number' && (
                                  <span className="text-[#57606a] dark:text-[#8b949e]">
                                    {item.totalIssues} finding{item.totalIssues === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                                  isSelected
                                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                                    : 'bg-white dark:bg-[#0d1117] text-[#24292f] dark:text-[#c9d1d9] border-[#d0d7de] dark:border-[#30363d]'
                                }`}
                              >
                                {typeof itemMetricVal === 'number' ? `${itemMetricVal}%` : '--'}
                              </span>
                              <div className="text-[10px] font-mono text-[#57606a] dark:text-[#8b949e] mt-1">
                                {activeKpi === 'duplication' ? 'dup' : activeKpi === 'oversized' ? '≤700L' : 'score'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* RIGHT COLUMN: Dynamic Round Progress Gauge + KPI Parameter Buttons */}
                <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] p-5 flex flex-col justify-between space-y-6">
                  {/* Gauge Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#57606a] dark:text-[#8b949e]">
                        Active {summaryMode === 'branch' ? 'Branch' : 'Pull Request'} Health Gauge
                      </div>
                      <h3 className="text-base sm:text-lg font-extrabold text-[#24292f] dark:text-white font-sans mt-0.5 truncate">
                        {activeSummaryItem
                          ? summaryMode === 'branch'
                            ? activeSummaryItem.name
                            : `#${activeSummaryItem.number} — ${activeSummaryItem.title}`
                          : 'No item selected'}
                      </h3>
                    </div>

                    <span className="px-3 py-1 rounded-full text-[11px] font-mono bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40 shrink-0 self-start">
                      {activeKpiMeta.benchmarkText}
                    </span>
                  </div>

                  {/* Animated Circular Progress Bar */}
                  <div className="flex flex-col items-center justify-center py-2 space-y-4">
                    <div className="relative w-48 h-48 flex items-center justify-center">
                      <svg className="w-full h-full -rotate-90" viewBox="0 0 180 180">
                        <circle
                          cx="90"
                          cy="90"
                          r="74"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="14"
                          className="text-slate-200 dark:text-[#1f2937]"
                        />
                        <circle
                          cx="90"
                          cy="90"
                          r="74"
                          fill="none"
                          stroke={gaugeStats.hasMetrics ? activeKpiMeta.strokeHex : '#64748b'}
                          strokeWidth="14"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 74}
                          strokeDashoffset={
                            2 * Math.PI * 74 * (1 - (gaugeStats.hasMetrics ? gaugeStats.improvedPct : 0) / 100)
                          }
                          style={{ transition: 'stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1), stroke 300ms ease' }}
                        />
                      </svg>

                      <div className="absolute inset-6 rounded-full bg-[#f6f8fa] dark:bg-[#21262d] border border-[#d0d7de] dark:border-[#30363d] shadow-inner flex flex-col items-center justify-center text-center px-3">
                        <span className="text-3xl sm:text-4xl font-extrabold text-[#24292f] dark:text-white font-sans tracking-tight">
                          {gaugeStats.hasMetrics ? `${gaugeStats.improvedPct}%` : '--'}
                        </span>
                        <span className="text-[11px] font-mono text-[#57606a] dark:text-[#8b949e] mt-1">
                          {activeKpiMeta.label}
                        </span>
                      </div>
                    </div>

                    {/* Reduced From Older % -> Newer/Current % Line + Breakdown Detail */}
                    <div className="text-center space-y-1.5 max-w-md">
                      <p className="text-xs sm:text-sm font-mono font-semibold text-[#24292f] dark:text-slate-200">
                        {gaugeStats.deltaText}
                      </p>
                      <p className="text-xs font-sans text-[#57606a] dark:text-[#8b949e]">
                        {gaugeStats.detailText}
                      </p>

                      {activeSummaryItem && !gaugeStats.hasMetrics && (
                        <button
                          type="button"
                          onClick={() => {
                            if (summaryMode === 'branch') {
                              setSelectedBranch(activeSummaryItem.name);
                              setActiveTab('repo-debt-review');
                            } else {
                              setPrBranch(activeSummaryItem.baseBranch || prBranch);
                              setActiveTab('pr-debt-review');
                            }
                          }}
                          className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                        >
                          <Play className="w-3 h-3 fill-white" />
                          <span>
                            Review in {summaryMode === 'branch' ? 'Repository Debt Review' : 'Pull Request Debt Review'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4 KPI Parameter Buttons Below the Round Progress Bar */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                    {KPI_CONFIG.map((kpi) => {
                      const KpiIcon = kpi.icon;
                      const isActiveKpi = activeKpi === kpi.id;
                      const kpiResolved = resolveKpiDisplay(activeSummaryItem?.metrics, kpi.field);
                      const val = kpiResolved?.improvedPct;
                      const oversizedCount = kpiResolved?.displayMetrics?.oversizedCount;
                      return (
                        <button
                          key={kpi.id}
                          type="button"
                          onClick={() => setActiveKpi(kpi.id)}
                          className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between gap-1 ${
                            isActiveKpi
                              ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-500 ring-1 ring-blue-500/30 shadow-xs'
                              : 'bg-[#f6f8fa] dark:bg-[#161b22] border-[#d0d7de] dark:border-[#30363d] hover:border-slate-400 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#24292f] dark:text-white font-sans">
                            <KpiIcon className={`w-3.5 h-3.5 shrink-0 ${kpi.colorClass}`} />
                            <span className="truncate">{kpi.label}</span>
                          </div>
                          <div className={`text-xs font-mono font-bold ${isActiveKpi ? kpi.colorClass : 'text-[#57606a] dark:text-[#8b949e]'}`}>
                            {typeof val === 'number'
                              ? kpi.id === 'oversized'
                                ? `${val}% (${oversizedCount ?? 0} >700L)`
                                : `${val}%`
                              : '--'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
