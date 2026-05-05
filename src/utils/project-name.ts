import { homedir } from 'os'
import path from 'path';
import { logger } from './logger.js';
import { detectWorktree } from './worktree.js';

function expandTilde(p: string): string {
  if (p === '~' || p.startsWith('~/')) {
    return p.replace(/^~/, homedir())
  }
  return p
}

/**
 * Returns the explicit project-name override from CLAUDE_MEM_PROJECT, if any.
 * Whitespace is trimmed. Empty / whitespace-only / unset values fall through
 * to the cwd-based logic.
 *
 * Used by harnesses (CloudDrove Atlas / Paperclip) and multi-tenant setups
 * where every agent process shares a cwd shape that collapses to the same
 * basename. See https://github.com/thedotmack/claude-mem/issues/2252.
 */
function getProjectNameOverride(): string | null {
  const raw = process.env.CLAUDE_MEM_PROJECT;
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed === '' ? null : trimmed;
}

export function getProjectName(cwd: string | null | undefined): string {
  const override = getProjectNameOverride();
  if (override !== null) {
    return override;
  }

  if (!cwd || cwd.trim() === '') {
    logger.warn('PROJECT_NAME', 'Empty cwd provided, using fallback', { cwd });
    return 'unknown-project';
  }

  const expanded = expandTilde(cwd)

  const basename = path.basename(expanded);

  if (basename === '') {
    const isWindows = process.platform === 'win32';
    if (isWindows) {
      const driveMatch = cwd.match(/^([A-Z]):\\/i);
      if (driveMatch) {
        const driveLetter = driveMatch[1].toUpperCase();
        const projectName = `drive-${driveLetter}`;
        logger.info('PROJECT_NAME', 'Drive root detected', { cwd, projectName });
        return projectName;
      }
    }
    logger.warn('PROJECT_NAME', 'Root directory detected, using fallback', { cwd });
    return 'unknown-project';
  }

  return basename;
}

export interface ProjectContext {
  primary: string;
  parent: string | null;
  isWorktree: boolean;
  allProjects: string[];
}

export function getProjectContext(cwd: string | null | undefined): ProjectContext {
  // CLAUDE_MEM_PROJECT override short-circuits worktree composite logic too —
  // harnesses that set the override do so to enforce isolation across agent
  // processes that may or may not happen to live inside a git worktree.
  const override = getProjectNameOverride();
  if (override !== null) {
    return { primary: override, parent: null, isWorktree: false, allProjects: [override] };
  }

  const cwdProjectName = getProjectName(cwd);

  if (!cwd) {
    return { primary: cwdProjectName, parent: null, isWorktree: false, allProjects: [cwdProjectName] };
  }

  const expandedCwd = expandTilde(cwd);
  const worktreeInfo = detectWorktree(expandedCwd);

  if (worktreeInfo.isWorktree && worktreeInfo.parentProjectName) {
    const composite = `${worktreeInfo.parentProjectName}/${cwdProjectName}`;
    return {
      primary: composite,
      parent: worktreeInfo.parentProjectName,
      isWorktree: true,
      allProjects: [worktreeInfo.parentProjectName, composite]
    };
  }

  return { primary: cwdProjectName, parent: null, isWorktree: false, allProjects: [cwdProjectName] };
}
