import React from 'react';
import { 
  Terminal, 
  ArrowRight, 
  Database, 
  SearchCode, 
  ShieldCheck, 
  Wrench, 
  Check, 
  X,
  BookOpen
} from 'lucide-react';
import ThemeToggle from './ThemeToggle';

export default function LandingPage({ onOpenLogin, onOpenSignup, onOpenDocs, onDirectAccess }) {
  const agents = [
    {
      name: 'Repository Scanner',
      alias: 'The Fetcher',
      color: 'emerald',
      icon: Database,
      badge: 'AST & Embeddings',
      description: 'Ingests repositories via webhooks, maps AST call trees, and indexes code into pgvector for semantic retrieval.'
    },
    {
      name: 'Static Analysis Agent',
      alias: 'The Code Reviewer',
      color: 'cyan',
      icon: SearchCode,
      badge: 'Quality & DRY',
      description: 'Identifies monolithic God Classes, calculates cyclomatic complexity spikes, and flags duplicate logic patterns.'
    },
    {
      name: 'Security Agent',
      alias: 'The Guard',
      color: 'amber',
      icon: ShieldCheck,
      badge: 'Vulnerabilities',
      description: 'Detects hardcoded API keys, plaintext secrets, and OWASP Top 10 injection vectors like CWE-89.'
    },
    {
      name: 'Refactoring Planner',
      alias: 'The Fixer',
      color: 'violet',
      icon: Wrench,
      badge: 'Autonomous PRs',
      description: 'Translates code intent into clean, decoupled architecture and publishes ready-to-merge GitHub Pull Requests.'
    }
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-[#0d1117] text-[#24292f] dark:text-[#c9d1d9] flex flex-col font-sans transition-colors duration-200">
      
      {/* ========================================================= */}
      {/* 1. Header / Navbar                                        */}
      {/* ========================================================= */}
      <nav className="sticky top-0 z-40 border-b border-[#d0d7de] dark:border-[#30363d] bg-white/90 dark:bg-[#0d1117]/90 backdrop-blur-md px-6 py-4 transition-colors duration-200">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          
          {/* Brand */}
          <div className="flex items-center space-x-3 cursor-pointer" onClick={onDirectAccess}>
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 shadow-md border border-blue-500/20">
              <Terminal className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight text-[#24292f] dark:text-white font-sans">
                AI Technical Debt <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-400 dark:to-cyan-400">Inspector</span>
              </span>
              <p className="text-[11px] text-[#57606a] dark:text-slate-400 font-mono hidden sm:block">
                Multi-Agent Code Remediation
              </p>
            </div>
          </div>

          {/* Navigation Links & Theme Toggle */}
          <div className="flex items-center space-x-5 text-xs font-mono text-slate-600 dark:text-slate-400">
            <a href="#agents" className="hover:text-blue-600 dark:hover:text-white transition-colors">Agents</a>
            <a href="#comparison" className="hover:text-blue-600 dark:hover:text-white transition-colors">Why It Matters</a>
            <ThemeToggle />
          </div>

        </div>
      </nav>

      {/* ========================================================= */}
      {/* 2. Hero Section                                           */}
      {/* ========================================================= */}
      <section className="relative px-6 pt-16 pb-20 max-w-7xl mx-auto w-full text-center flex flex-col items-center overflow-hidden">
        
        {/* Subtle Backdrop Accent */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[350px] bg-gradient-to-tr from-blue-500/5 via-indigo-500/5 to-cyan-500/5 dark:from-blue-600/10 dark:via-indigo-600/10 dark:to-cyan-500/10 rounded-full blur-3xl pointer-events-none"></div>

        {/* Feature Pill */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] text-xs text-slate-700 dark:text-slate-300 font-mono mb-6 shadow-sm">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          <span>Orchestrator-Worker Multi-Agent System</span>
          <span className="text-blue-600 dark:text-blue-400">v1.0</span>
        </div>

        {/* Headline */}
        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-[#24292f] dark:text-white tracking-tight max-w-4xl font-sans leading-[1.15]">
          Autonomous AI that Finds, Explains, and <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 dark:from-blue-400 dark:via-indigo-300 dark:to-cyan-400">Refactors Technical Debt</span>
        </h1>

        {/* Subhead */}
        <p className="mt-6 text-base sm:text-lg text-[#57606a] dark:text-slate-400 max-w-2xl font-sans leading-relaxed">
          Traditional linters throw errors and walk away. The AI Technical Debt Inspector acts like a senior engineer inside your GitHub repo — comprehending functional intent and generating ready-to-merge clean code.
        </p>

        {/* Action Buttons: Sign Up, Log In & Docs */}
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-lg">
          <button
            onClick={onOpenSignup}
            className="w-full sm:w-auto px-7 py-3 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 shadow-md shadow-blue-600/20 transition-all flex items-center justify-center gap-2 active:scale-95"
          >
            <span>Sign Up</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            onClick={onOpenLogin}
            className="w-full sm:w-auto px-7 py-3 rounded-xl font-semibold text-sm text-[#24292f] dark:text-slate-200 bg-[#f6f8fa] dark:bg-[#161b22] hover:bg-[#eaeef2] dark:hover:bg-[#21262d] border border-[#d0d7de] dark:border-[#30363d] transition-all flex items-center justify-center gap-2 active:scale-95"
          >
            <span>Log In</span>
          </button>

          <button
            onClick={onOpenDocs}
            className="w-full sm:w-auto px-7 py-3 rounded-xl font-semibold text-sm text-[#24292f] dark:text-slate-200 bg-[#f6f8fa] dark:bg-[#161b22] hover:bg-[#eaeef2] dark:hover:bg-[#21262d] border border-[#d0d7de] dark:border-[#30363d] transition-all flex items-center justify-center gap-2 active:scale-95 group"
          >
            <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 transition-colors" />
            <span>Docs</span>
          </button>
        </div>

        {/* Quick telemetry indicators */}
        <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4 w-full max-w-4xl lg:max-w-5xl text-left">
          <div className="p-4 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col justify-between">
            <div className="text-xl sm:text-2xl font-bold font-mono text-blue-600 dark:text-blue-400 tracking-tight whitespace-nowrap">25%</div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans mt-1">Developer time lost to legacy tech debt</p>
          </div>
          <div className="p-4 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col justify-between">
            <div className="text-xl sm:text-2xl font-bold font-mono text-cyan-600 dark:text-cyan-400 tracking-tight whitespace-nowrap">4 Agents</div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans mt-1">Orchestrated worker pipeline</p>
          </div>
          <div className="p-4 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col justify-between">
            <div className="text-xl sm:text-2xl font-bold font-mono text-green-700 dark:text-green-500 tracking-tight whitespace-nowrap">AST + SAST</div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans mt-1">Deterministic parsing before LLM call</p>
          </div>
          <div className="p-4 rounded-xl bg-[#f6f8fa] dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] flex flex-col justify-between">
            <div className="text-base sm:text-lg lg:text-xl font-bold font-mono text-amber-600 dark:text-amber-400 tracking-tight whitespace-nowrap">Zero Hallucination</div>
            <p className="text-xs text-[#57606a] dark:text-slate-400 font-sans mt-1">Ground-truth code refactoring diffs</p>
          </div>
        </div>

      </section>

      {/* ========================================================= */}
      {/* 3. The 4 Autonomous Agents Section                        */}
      {/* ========================================================= */}
      <section id="agents" className="px-6 py-16 border-t border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa]/50 dark:bg-[#0d1117]/50">
        <div className="max-w-7xl mx-auto">
          
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-xs font-mono uppercase tracking-widest text-blue-600 dark:text-blue-400 mb-2">
              Autonomous Architecture
            </h2>
            <h3 className="text-2xl sm:text-3xl font-extrabold text-[#24292f] dark:text-white font-sans">
              The 4 Specialized AI Worker Agents
            </h3>
            <p className="text-sm text-[#57606a] dark:text-slate-400 mt-2 font-sans">
              Instead of one monolithic AI, specialized agents collaborate through a central coordinator using the Orchestrator-Worker pattern.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {agents.map((agent, idx) => {
              const Icon = agent.icon;
              return (
                <div
                  key={idx}
                  className="rounded-2xl p-6 bg-white dark:bg-[#161b22] border border-[#d0d7de] dark:border-[#30363d] hover:border-blue-500/50 dark:hover:border-blue-500/50 shadow-sm transition-all flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div className="p-3 rounded-xl bg-[#f6f8fa] dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-slate-700 dark:text-slate-300 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-[#f6f8fa] dark:bg-[#0d1117] border border-[#d0d7de] dark:border-[#30363d] text-slate-600 dark:text-slate-400">
                        {agent.badge}
                      </span>
                    </div>

                    <h4 className="text-base font-bold text-[#24292f] dark:text-white font-sans">
                      {agent.name}
                    </h4>
                    <span className="text-xs font-mono text-blue-600 dark:text-blue-400 block mb-2">
                      {agent.alias}
                    </span>

                    <p className="text-xs text-[#57606a] dark:text-slate-400 leading-relaxed font-sans">
                      {agent.description}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-[#d0d7de] dark:border-[#30363d] flex items-center text-[11px] font-mono text-[#57606a] dark:text-slate-500">
                    <span>Autonomous Worker #{idx + 1}</span>
                  </div>
                </div>
              );
            })}
          </div>

        </div>
      </section>

      {/* ========================================================= */}
      {/* 4. Comparison Table (The Gap in Existing Tools)           */}
      {/* ========================================================= */}
      <section id="comparison" className="px-6 py-16 border-t border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117]">
        <div className="max-w-5xl mx-auto">
          
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-xs font-mono uppercase tracking-widest text-cyan-600 dark:text-cyan-400 mb-2">
              The Industry Gap
            </h2>
            <h3 className="text-2xl sm:text-3xl font-extrabold text-[#24292f] dark:text-white font-sans">
              Traditional Static Analysis vs. AI Technical Debt Inspector
            </h3>
            <p className="text-sm text-[#57606a] dark:text-slate-400 mt-2 font-sans">
              Why traditional rule-based tools and manual code reviews leave developers with alert fatigue.
            </p>
          </div>

          <div className="rounded-2xl border border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22] overflow-hidden shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#d0d7de] dark:divide-[#30363d]">
              
              {/* Feature column */}
              <div className="p-6 bg-white/50 dark:bg-[#0d1117]/50">
                <span className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-4">
                  Feature / Capability
                </span>
                <ul className="space-y-4 text-xs font-medium text-[#24292f] dark:text-slate-300">
                  <li className="py-1">Detection Logic</li>
                  <li className="py-1">Intent Comprehension</li>
                  <li className="py-1">Actionable Resolution</li>
                  <li className="py-1">Duplication Detection</li>
                  <li className="py-1">False Positives</li>
                  <li className="py-1">Autonomous Pull Requests</li>
                </ul>
              </div>

              {/* Traditional Tools */}
              <div className="p-6 bg-[#f6f8fa]/80 dark:bg-[#0d1117]/30">
                <span className="text-xs font-mono uppercase tracking-wider text-red-600 dark:text-red-400 block mb-4 flex items-center gap-1.5">
                  <X className="w-4 h-4 text-red-500 shrink-0" />
                  <span>Present Technical Debt Tools Available</span>
                </span>
                <ul className="space-y-4 text-xs text-[#57606a] dark:text-slate-400">
                  <li className="py-1">Rigid regex pattern matching</li>
                  <li className="py-1">None (Flags without context)</li>
                  <li className="py-1">Manual rewrite required</li>
                  <li className="py-1">Exact text matching only</li>
                  <li className="py-1">High (causes alert fatigue)</li>
                  <li className="py-1 text-red-600 dark:text-red-400">Not supported</li>
                </ul>
              </div>

              {/* AI Technical Debt Inspector */}
              <div className="p-6 bg-blue-50/50 dark:bg-blue-950/20 border-l border-blue-200 dark:border-blue-900/30">
                <span className="text-xs font-mono uppercase tracking-wider text-green-700 dark:text-green-400 block mb-4 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
                  <span>AI Technical Debt Inspector</span>
                </span>
                <ul className="space-y-4 text-xs text-[#24292f] dark:text-slate-200">
                  <li className="py-1 text-green-700 dark:text-green-300">AST parsing + LLM reasoning</li>
                  <li className="py-1 text-green-700 dark:text-green-300">Plain-English intent summary</li>
                  <li className="py-1 text-green-700 dark:text-green-300">Generates clean refactored code</li>
                  <li className="py-1 text-green-700 dark:text-green-300">Semantic pgvector embeddings</li>
                  <li className="py-1 text-green-700 dark:text-green-300">Minimized by context validation</li>
                  <li className="py-1 text-green-700 dark:text-green-300 font-bold">1-Click Automated PR generation</li>
                </ul>
              </div>

            </div>
          </div>

        </div>
      </section>

      {/* ========================================================= */}
      {/* 5. Interactive Teaser & CTA                               */}
      {/* ========================================================= */}
      <section className="px-6 py-20 border-t border-[#d0d7de] dark:border-[#30363d] bg-[#f6f8fa] dark:bg-[#161b22] text-center">
        <div className="max-w-4xl mx-auto flex flex-col items-center">
          
          <h2 className="text-3xl sm:text-4xl font-extrabold text-[#24292f] dark:text-white tracking-tight font-sans">
            Ready to inspect your codebase?
          </h2>
          <p className="mt-4 text-sm sm:text-base text-[#57606a] dark:text-slate-400 max-w-xl font-sans">
            Connect any repository or explore the built-in Express & PostgreSQL monolithic debt benchmark.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center gap-4">
            <button
              onClick={onOpenSignup}
              className="px-6 py-3 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md transition-all flex items-center gap-2"
            >
              <span>Sign Up for Access</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={onOpenLogin}
              className="px-6 py-3 rounded-xl font-semibold text-sm text-[#24292f] dark:text-slate-200 bg-white dark:bg-[#0d1117] hover:bg-[#f6f8fa] dark:hover:bg-[#21262d] border border-[#d0d7de] dark:border-[#30363d] transition-all"
            >
              <span>Existing Developer Log In</span>
            </button>
          </div>

        </div>
      </section>

      {/* ========================================================= */}
      {/* 6. Professional Footer                                    */}
      {/* ========================================================= */}
      <footer className="border-t border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] py-8 px-6 text-xs text-slate-500 font-mono">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-2">
            <span className="font-bold text-[#24292f] dark:text-slate-300">AI Technical Debt Inspector</span>
            <span>•</span>
            <span>Autonomous Multi-Agent Platform</span>
          </div>

          <div>
            <span>© 2026. All rights reserved.</span>
          </div>
        </div>
      </footer>

    </div>
  );
}
