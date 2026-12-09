import React from 'react';
import IngestionBar from './IngestionBar';
import MetricGauges from './MetricGauges';
import ComprehensionSummary from './ComprehensionSummary';
import CodeDiffViewer from './CodeDiffViewer';
import DependencyGraph from './DependencyGraph';

export default function Dashboard({
  repoUrl,
  setRepoUrl,
  branch,
  setBranch,
  onStartScan,
  isScanning,
  onLoadDemo,
  activeStep,
  scanResults,
  scanError
}) {
  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      
      {/* Entry Gateway: Ingestion Bar */}
      <IngestionBar
        repoUrl={repoUrl}
        setRepoUrl={setRepoUrl}
        branch={branch}
        setBranch={setBranch}
        onStartScan={onStartScan}
        isScanning={isScanning}
        onLoadDemo={onLoadDemo}
      />

      {scanError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-mono">
          {scanError}
        </div>
      )}

      {/* Minimalist Circular SVG Data Gauges & Telemetry */}
      <MetricGauges results={scanResults} />

      {/* Code Comprehension Engine & Step-by-Step Remediation Plan */}
      <ComprehensionSummary results={scanResults} />

      {/* Monaco-Style Comparative Code Diff View */}
      <CodeDiffViewer diffData={scanResults?.codeDiff} />

      {/* Interactive Dependency Graph Visualizer */}
      <DependencyGraph graphData={scanResults?.dependencyGraph} />

      {/* Clean Sleek Footer */}
      <footer className="border-t border-[#d0d7de] dark:border-[#30363d] bg-white dark:bg-[#0d1117] py-6 text-center text-xs text-[#57606a] dark:text-slate-500 font-mono transition-colors">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <span>AI Technical Debt Inspector • Automated Multi-Agent Code Remediation</span>
          <span>© 2026. Enterprise Code Quality Platform.</span>
        </div>
      </footer>

    </main>
  );
}
