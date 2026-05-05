
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'bun:test';
import { homedir } from 'os';
import { getProjectName, getProjectContext } from '../../src/utils/project-name.js';

describe('getProjectName', () => {
  describe('tilde expansion', () => {
    it('resolves bare ~ to home directory basename', () => {
      const home = homedir();
      const expected = home.split('/').pop() || home.split('\\').pop() || '';
      expect(getProjectName('~')).toBe(expected);
    });

    it('resolves ~/subpath to subpath', () => {
      expect(getProjectName('~/projects/my-app')).toBe('my-app');
    });

    it('resolves ~/ to home directory basename', () => {
      const home = homedir();
      const expected = home.split('/').pop() || home.split('\\').pop() || '';
      expect(getProjectName('~/')).toBe(expected);
    });
  });

  describe('normal paths', () => {
    it('extracts basename from absolute path', () => {
      expect(getProjectName('/home/user/my-project')).toBe('my-project');
    });

    it('extracts basename from nested path', () => {
      expect(getProjectName('/Users/test/work/deep/nested/project')).toBe('project');
    });

    it('handles trailing slash', () => {
      expect(getProjectName('/home/user/my-project/')).toBe('my-project');
    });
  });

  describe('edge cases', () => {
    it('returns unknown-project for null', () => {
      expect(getProjectName(null)).toBe('unknown-project');
    });

    it('returns unknown-project for undefined', () => {
      expect(getProjectName(undefined)).toBe('unknown-project');
    });

    it('returns unknown-project for empty string', () => {
      expect(getProjectName('')).toBe('unknown-project');
    });

    it('returns unknown-project for whitespace', () => {
      expect(getProjectName('   ')).toBe('unknown-project');
    });
  });

  describe('realistic scenarios from #1478', () => {
    it('handles ~ the same as full home path', () => {
      const home = homedir();
      expect(getProjectName('~')).toBe(getProjectName(home));
    });

    it('handles ~/projects/app the same as /full/path/projects/app', () => {
      const home = homedir();
      expect(getProjectName('~/projects/app')).toBe(
        getProjectName(`${home}/projects/app`)
      );
    });
  });
});

describe('getProjectContext', () => {
  it('returns primary project name for normal path', () => {
    const ctx = getProjectContext('/home/user/my-project');
    expect(ctx.primary).toBe('my-project');
    expect(ctx.parent).toBeNull();
    expect(ctx.isWorktree).toBe(false);
    expect(ctx.allProjects).toEqual(['my-project']);
  });

  it('resolves ~ path correctly', () => {
    const home = homedir();
    const ctx = getProjectContext('~');
    const ctxHome = getProjectContext(home);
    expect(ctx.primary).toBe(ctxHome.primary);
  });

  it('returns unknown-project context for null', () => {
    const ctx = getProjectContext(null);
    expect(ctx.primary).toBe('unknown-project');
    expect(ctx.parent).toBeNull();
  });

  describe('worktree isolation', () => {
    let tmp: string;
    let mainRepo: string;
    let worktreeCheckout: string;

    beforeAll(async () => {
      const { mkdtempSync, mkdirSync, writeFileSync } = await import('fs');
      const { join } = await import('path');
      const { tmpdir } = await import('os');

      tmp = mkdtempSync(join(tmpdir(), 'cm-wt-'));
      mainRepo = join(tmp, 'main-repo');
      const worktreeGitDir = join(mainRepo, '.git', 'worktrees', 'my-worktree');
      worktreeCheckout = join(tmp, 'my-worktree');

      mkdirSync(worktreeGitDir, { recursive: true });
      mkdirSync(worktreeCheckout, { recursive: true });
      writeFileSync(
        join(worktreeCheckout, '.git'),
        `gitdir: ${worktreeGitDir}\n`
      );
    });

    afterAll(async () => {
      const { rmSync } = await import('fs');
      rmSync(tmp, { recursive: true, force: true });
    });

    it('uses parent/worktree composite as primary when in a worktree', () => {
      const ctx = getProjectContext(worktreeCheckout);
      expect(ctx.isWorktree).toBe(true);
      expect(ctx.primary).toBe('main-repo/my-worktree');
      expect(ctx.parent).toBe('main-repo');
      expect(ctx.allProjects).toEqual(['main-repo', 'main-repo/my-worktree']);
    });

    it('write-path call sites resolve to composite name in worktrees', () => {
      const project = getProjectContext(worktreeCheckout).primary;
      expect(project).toBe('main-repo/my-worktree');
      expect(project).not.toBe('main-repo');
      expect(project).not.toBe('my-worktree');
    });
  });
});

describe('CLAUDE_MEM_PROJECT env var override (#2252)', () => {
  let originalEnv: string | undefined;

  beforeEach(() => {
    originalEnv = process.env.CLAUDE_MEM_PROJECT;
    delete process.env.CLAUDE_MEM_PROJECT;
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.CLAUDE_MEM_PROJECT;
    } else {
      process.env.CLAUDE_MEM_PROJECT = originalEnv;
    }
  });

  describe('getProjectName', () => {
    it('uses CLAUDE_MEM_PROJECT verbatim when set', () => {
      process.env.CLAUDE_MEM_PROJECT = 'my-tenant';
      expect(getProjectName('/some/cwd')).toBe('my-tenant');
    });

    it('takes precedence over basename(cwd)', () => {
      process.env.CLAUDE_MEM_PROJECT = 'tenant-a';
      expect(
        getProjectName(
          '/paperclip/instances/default/projects/COMPANY-UUID/PROJECT-UUID/_default'
        )
      ).toBe('tenant-a');
    });

    it('takes precedence even when cwd is null/undefined/empty', () => {
      process.env.CLAUDE_MEM_PROJECT = 'tenant-a';
      expect(getProjectName(null)).toBe('tenant-a');
      expect(getProjectName(undefined)).toBe('tenant-a');
      expect(getProjectName('')).toBe('tenant-a');
      expect(getProjectName('   ')).toBe('tenant-a');
    });

    it('trims surrounding whitespace from the env var', () => {
      process.env.CLAUDE_MEM_PROJECT = '  spaces-around  ';
      expect(getProjectName('/some/cwd')).toBe('spaces-around');
    });

    it('falls through to basename when env var is empty string', () => {
      process.env.CLAUDE_MEM_PROJECT = '';
      expect(getProjectName('/some/cwd')).toBe('cwd');
    });

    it('falls through to basename when env var is whitespace only', () => {
      process.env.CLAUDE_MEM_PROJECT = '   ';
      expect(getProjectName('/some/cwd')).toBe('cwd');
    });

    it('falls through to basename when env var is unset', () => {
      delete process.env.CLAUDE_MEM_PROJECT;
      expect(getProjectName('/some/cwd')).toBe('cwd');
    });
  });

  describe('getProjectContext', () => {
    it('honors CLAUDE_MEM_PROJECT for primary, with no parent and not a worktree', () => {
      process.env.CLAUDE_MEM_PROJECT = 'my-tenant';
      const ctx = getProjectContext('/some/cwd');
      expect(ctx.primary).toBe('my-tenant');
      expect(ctx.parent).toBeNull();
      expect(ctx.isWorktree).toBe(false);
      expect(ctx.allProjects).toEqual(['my-tenant']);
    });

    it('skips worktree composite logic when override is set', async () => {
      const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('fs');
      const { join } = await import('path');
      const { tmpdir } = await import('os');

      const tmp = mkdtempSync(join(tmpdir(), 'cm-wt-override-'));
      const mainRepo = join(tmp, 'main-repo');
      const worktreeGitDir = join(mainRepo, '.git', 'worktrees', 'my-worktree');
      const worktreeCheckout = join(tmp, 'my-worktree');
      mkdirSync(worktreeGitDir, { recursive: true });
      mkdirSync(worktreeCheckout, { recursive: true });
      writeFileSync(
        join(worktreeCheckout, '.git'),
        `gitdir: ${worktreeGitDir}\n`
      );

      try {
        process.env.CLAUDE_MEM_PROJECT = 'tenant-a';
        const ctx = getProjectContext(worktreeCheckout);
        expect(ctx.primary).toBe('tenant-a');
        expect(ctx.parent).toBeNull();
        expect(ctx.isWorktree).toBe(false);
        expect(ctx.allProjects).toEqual(['tenant-a']);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('falls through to cwd-based logic when env var is unset', () => {
      delete process.env.CLAUDE_MEM_PROJECT;
      const ctx = getProjectContext('/some/cwd');
      expect(ctx.primary).toBe('cwd');
    });
  });
});
