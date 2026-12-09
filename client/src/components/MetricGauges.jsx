import React from 'react';
import { Activity, Clock, ShieldAlert } from 'lucide-react';

// Reusable Circular SVG Gauge Component
function CircularGauge({ value, max = 100, label, sublabel, colorScheme = 'violet', unit = '' }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (Math.min(value, max) / max) * circumference;

  const gradientId = `gauge-gradient-${label.replace(/\s+/g, '-').toLowerCase()}`;

  // Gradients for colors
  let startColor = '#0969da';
  let endColor = '#06b6d4';

  if (colorScheme === 'emerald') {
    startColor = '#1a7f37';
    endColor = '#238636';
  } else if (colorScheme === 'amber') {
    startColor = '#d29922';
    endColor = '#cf222e';
  } else if (colorScheme === 'rose') {
    startColor = '#cf222e';
    endColor = '#f85149';
  }

  return (
    <div className="flex flex-col items-center justify-center p-3 relative">
      <div className="relative w-32 h-32 flex items-center justify-center">
        <svg className="w-full h-full transform -rotate-90">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={startColor} />
              <stop offset="100%" stopColor={endColor} />
            </linearGradient>
          </defs>

          {/* Background Track Ring */}
          <circle
            cx="64"
            cy="64"
            r={radius}
            stroke="currentColor"
            className="text-slate-200 dark:text-[#30363d]"
            strokeWidth="9"
            fill="transparent"
            strokeLinecap="round"
          />

          {/* Value Ring */}
          <circle
            cx="64"
            cy="64"
            r={radius}
            stroke={`url(#${gradientId})`}
            strokeWidth="9"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            className="transition-all duration-1000 ease-out"
          />
        </svg>

        {/* Center Value */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-extrabold tracking-tight text-[#24292f] dark:text-white font-sans">
            {value}<span className="text-xs font-mono font-normal text-[#57606a] dark:text-slate-400">{unit}</span>
          </span>
          <span className="text-[10px] uppercase font-mono text-[#57606a] dark:text-slate-400">
            {sublabel}
          </span>
        </div>
      </div>

      <span className="text-xs font-semibold text-[#24292f] dark:text-slate-200 mt-2 font-sans tracking-tight text-center">
        {label}
      </span>
    </div>
  );
}

export default function MetricGauges({ results }) {
  const health = results?.codeHealthIndex ?? 42;
  const complexity = results?.cyclomaticComplexityAvg ?? 16.4;
  const debtHours = results?.technicalDebtHours ?? 36.5;

  return (
    <div className="glass-panel rounded-2xl p-6 border border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22] relative">
      <div className="flex items-center justify-between mb-4 border-b border-[#d0d7de] dark:border-slate-800 pb-3">
        <div>
          <h3 className="text-base font-bold text-[#24292f] dark:text-white flex items-center gap-2 font-sans">
            <Activity className="w-4 h-4 text-blue-600 dark:text-[#58a6ff]" />
            Code Health Index & Telemetry Gauges
          </h3>
          <p className="text-xs text-[#57606a] dark:text-slate-400 font-mono">
            Deterministic AST metrics evaluated against clean architecture baselines.
          </p>
        </div>

        <span className="text-xs px-3 py-1 rounded-full bg-red-50 dark:bg-rose-950/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-rose-900/40 font-mono font-medium">
          Status: High Technical Debt
        </span>
      </div>

      {/* Grid of Minimalist SVG Gauges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
        
        {/* Health Index Ring */}
        <div className="bg-white dark:bg-[#0d1117] rounded-xl p-2 border border-[#d0d7de] dark:border-[#30363d] shadow-sm">
          <CircularGauge
            value={health}
            max={100}
            unit="/100"
            label="Code Health Index"
            sublabel="Health Rating"
            colorScheme={health > 70 ? 'emerald' : health > 50 ? 'amber' : 'rose'}
          />
        </div>

        {/* Cyclomatic Complexity Ring */}
        <div className="bg-white dark:bg-[#0d1117] rounded-xl p-2 border border-[#d0d7de] dark:border-[#30363d] shadow-sm">
          <CircularGauge
            value={complexity}
            max={30}
            unit=" avg"
            label="Cyclomatic Complexity"
            sublabel="Branch Density"
            colorScheme="amber"
          />
        </div>

        {/* Estimated Debt Payoff Time */}
        <div className="bg-white dark:bg-[#0d1117] rounded-xl p-4 border border-[#d0d7de] dark:border-[#30363d] shadow-sm flex flex-col justify-between h-full">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#57606a] dark:text-slate-400 uppercase">Estimated Remediation</span>
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-700/40">
              <Clock className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="text-3xl font-extrabold text-[#24292f] dark:text-white font-sans tracking-tight">
              {debtHours} <span className="text-sm font-mono text-blue-600 dark:text-[#58a6ff]">hours</span>
            </div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 mt-1">
              Estimated engineering time saved through automated AI refactoring.
            </p>
          </div>

          <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="bg-blue-600 dark:bg-[#58a6ff] h-full rounded-full w-3/4"></div>
          </div>
        </div>

        {/* Security & Smells Breakdown */}
        <div className="bg-white dark:bg-[#0d1117] rounded-xl p-4 border border-[#d0d7de] dark:border-[#30363d] shadow-sm flex flex-col justify-between h-full">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-[#57606a] dark:text-slate-400 uppercase">Flaw Breakdown</span>
            <div className="p-2 rounded-lg bg-red-50 dark:bg-rose-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-rose-700/40">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 my-2 text-center">
            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/40">
              <span className="text-lg font-bold text-red-600 dark:text-red-400 font-mono">3</span>
              <p className="text-[10px] font-mono text-[#57606a] dark:text-slate-400 uppercase">Critical</p>
            </div>
            <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40">
              <span className="text-lg font-bold text-amber-700 dark:text-amber-400 font-mono">5</span>
              <p className="text-[10px] font-mono text-[#57606a] dark:text-slate-400 uppercase">Warning</p>
            </div>
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/40">
              <span className="text-lg font-bold text-blue-600 dark:text-blue-400 font-mono">2</span>
              <p className="text-[10px] font-mono text-[#57606a] dark:text-slate-400 uppercase">Info</p>
            </div>
          </div>

          <span className="text-[11px] text-[#57606a] dark:text-slate-400 font-mono">
            OWASP Top 10 • CWE-89 • CWE-798
          </span>
        </div>

      </div>
    </div>
  );
}
