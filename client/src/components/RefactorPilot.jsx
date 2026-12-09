import React from 'react';
import { FolderGit2 } from 'lucide-react';

/**
 * RefactorPilot: Dedicated per-repository refactoring space.
 * Accessible from repository cards ("Inspect") and configuration modal
 * ("Launch Technical Debt Inspection"); intentionally omitted from Sidebar.
 */
export default function RefactorPilot({ repo }) {
  const repoTitle = repo?.fullName || repo?.name || 'RefactorPilot';

  return (
    <div className="flex-1 min-h-[calc(100vh-65px)] bg-white dark:bg-[#0d1117] text-[#24292f] dark:text-[#c9d1d9] p-4 sm:p-6 lg:p-8 overflow-y-auto transition-colors duration-200">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#d0d7de] dark:border-[#30363d] pb-6">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/40 mb-2">
              <FolderGit2 className="w-3.5 h-3.5" />
              <span>Refactoring Space</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#24292f] dark:text-white tracking-tight font-sans">
              {repoTitle}
            </h1>
          </div>
        </div>
      </div>
    </div>
  );
}
