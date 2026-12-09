import React from 'react';
import { Sparkles, BrainCircuit } from 'lucide-react';

export default function ComprehensionSummary({ results }) {
  const summary = results?.comprehensionSummary || "The inspected codebase exhibits significant architectural debt...";
  const plan = results?.actionablePlan || [];

  return (
    <div className="glass-panel rounded-2xl p-6 border border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22] relative overflow-hidden">
      <div className="flex flex-col gap-5">
        
        {/* Title */}
        <div className="flex items-center justify-between border-b border-[#d0d7de] dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-700/40">
              <BrainCircuit className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#24292f] dark:text-white font-sans">
                AI Code Comprehension Engine
              </h3>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40">
            <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Intent Verified
          </span>
        </div>

        {/* The Plain-English Explanation Box */}
        <div className="bg-white dark:bg-[#0d1117] rounded-xl p-4 border border-[#d0d7de] dark:border-[#30363d] shadow-sm relative">
          <div className="flex items-start gap-3">
            <span className="text-lg">🤖</span>
            <div className="space-y-1">
              <span className="text-xs uppercase font-mono font-bold tracking-wider text-blue-600 dark:text-blue-400">
                Senior Developer Assessment:
              </span>
              <p className="text-sm text-[#24292f] dark:text-slate-200 leading-relaxed font-sans">
                {summary}
              </p>
            </div>
          </div>
        </div>

        {/* Step-by-Step Remediation Plan */}
        <div>
          <h4 className="text-xs font-mono uppercase tracking-wider text-[#57606a] dark:text-slate-400 mb-3 flex items-center gap-2">
            <span>Actionable Refactoring Roadmap</span>
            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              4 Steps
            </span>
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {plan.map((item) => (
              <div 
                key={item.step} 
                className="p-3.5 rounded-xl bg-white dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] hover:border-blue-500/50 dark:hover:border-blue-500/50 shadow-sm transition-colors"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400">
                    Step 0{item.step}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {item.impact}
                  </span>
                </div>
                <h5 className="text-sm font-semibold text-[#24292f] dark:text-white mb-1">
                  {item.title}
                </h5>
                <p className="text-xs text-[#57606a] dark:text-slate-400 leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}
