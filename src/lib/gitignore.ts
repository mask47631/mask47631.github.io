/**
 * .gitignore 模板：勾选若干语言 / 工具，合并成一份去重后的文本。
 */

export type GitignoreTemplate = {
  id: string;
  label: string;
  group: string;
  lines: string[];
};

export type GitignoreResult = {
  text: string;
  /** 输出的规则条数 */
  count: number;
  /** 因重复而被去掉的条数 */
  duplicates: number;
};

export const GITIGNORE_GROUPS: string[] = ['语言与框架', '系统', '编辑器', '通用'];

export const GITIGNORE_TEMPLATES: GitignoreTemplate[] = [
  {
    id: 'node',
    label: 'Node',
    group: '语言与框架',
    lines: [
      'node_modules/',
      'dist/',
      'build/',
      'coverage/',
      '.npm/',
      '.yarn/',
      '.pnpm-store/',
      'npm-debug.log*',
      'yarn-debug.log*',
      'yarn-error.log*',
      'pnpm-debug.log*',
      '.env.local',
      '.env.*.local',
      '*.tsbuildinfo'
    ]
  },
  {
    id: 'python',
    label: 'Python',
    group: '语言与框架',
    lines: [
      '__pycache__/',
      '*.py[cod]',
      '*$py.class',
      '*.egg-info/',
      '.eggs/',
      '.venv/',
      'venv/',
      'env/',
      '.pytest_cache/',
      '.mypy_cache/',
      '.ruff_cache/',
      '.tox/',
      'build/',
      'dist/',
      '*.egg',
      '.Python',
      'pip-wheel-metadata/'
    ]
  },
  {
    id: 'java',
    label: 'Java',
    group: '语言与框架',
    lines: [
      '*.class',
      '*.jar',
      '*.war',
      '*.ear',
      'target/',
      'build/',
      '.gradle/',
      '.settings/',
      '.classpath',
      '.project',
      'hs_err_pid*',
      'replay_pid*'
    ]
  },
  {
    id: 'go',
    label: 'Go',
    group: '语言与框架',
    lines: ['*.exe', '*.exe~', '*.dll', '*.so', '*.dylib', '*.test', '*.out', 'vendor/', 'bin/']
  },
  {
    id: 'rust',
    label: 'Rust',
    group: '语言与框架',
    lines: ['target/', '**/*.rs.bk', '*.pdb']
  },
  {
    id: 'macos',
    label: 'macOS',
    group: '系统',
    lines: [
      '.DS_Store',
      '.AppleDouble',
      '.LSOverride',
      '._*',
      '.Spotlight-V100',
      '.Trashes',
      '.fseventsd',
      '.TemporaryItems',
      '.VolumeIcon.icns'
    ]
  },
  {
    id: 'windows',
    label: 'Windows',
    group: '系统',
    lines: [
      'Thumbs.db',
      'Thumbs.db:encryptable',
      'ehthumbs.db',
      'ehthumbs_vista.db',
      '[Dd]esktop.ini',
      '$RECYCLE.BIN/',
      '*.lnk'
    ]
  },
  {
    id: 'linux',
    label: 'Linux',
    group: '系统',
    lines: ['*~', '.fuse_hidden*', '.directory', '.Trash-*', '.nfs*']
  },
  {
    id: 'jetbrains',
    label: 'JetBrains',
    group: '编辑器',
    lines: ['.idea/', '*.iml', '*.ipr', '*.iws', 'out/', 'cmake-build-*/']
  },
  {
    id: 'vscode',
    label: 'VS Code',
    group: '编辑器',
    lines: [
      '.vscode/*',
      '!.vscode/settings.json',
      '!.vscode/tasks.json',
      '!.vscode/launch.json',
      '!.vscode/extensions.json',
      '*.code-workspace',
      '.history/'
    ]
  },
  {
    id: 'logs',
    label: '日志',
    group: '通用',
    lines: [
      '*.log',
      'logs/',
      'npm-debug.log*',
      'yarn-debug.log*',
      'yarn-error.log*',
      'pnpm-debug.log*',
      'pip-log.txt',
      'pip-delete-this-directory.txt'
    ]
  },
  {
    id: 'deps',
    label: '依赖目录',
    group: '通用',
    lines: [
      'node_modules/',
      'vendor/',
      'bower_components/',
      'jspm_packages/',
      '.pnpm-store/',
      '.yarn/cache/',
      '.bundle/',
      '.gradle/'
    ]
  },
  {
    id: 'secrets',
    label: '密钥与 .env',
    group: '通用',
    lines: [
      '.env',
      '.env.*',
      '!.env.example',
      '!.env.template',
      '*.pem',
      '*.key',
      '*.p12',
      '*.pfx',
      '*.keystore',
      'id_rsa',
      'id_ed25519',
      '.netrc',
      '.npmrc',
      'secrets.json',
      'credentials.json'
    ]
  }
];

/** 默认勾选：常见的前端项目 */
export const DEFAULT_TEMPLATE_IDS: string[] = ['node', 'macos', 'vscode', 'secrets'];

/** 合并勾选的模板，按模板顺序输出，重复的规则只保留一条 */
export function buildGitignore(ids: string[]): GitignoreResult {
  const chosen = GITIGNORE_TEMPLATES.filter((template) => ids.includes(template.id));
  const seen = new Set<string>();
  const blocks: string[] = [];
  let count = 0;
  let duplicates = 0;

  for (const template of chosen) {
    const lines: string[] = [];
    for (const line of template.lines) {
      if (seen.has(line)) {
        duplicates += 1;
        continue;
      }
      seen.add(line);
      lines.push(line);
      count += 1;
    }
    if (lines.length === 0) continue;
    blocks.push(`# ${template.label}\n${lines.join('\n')}`);
  }

  const header = '# 由 Mask47631网页工具箱 生成';
  const text = blocks.length === 0 ? '' : `${header}\n\n${blocks.join('\n\n')}\n`;
  return { text, count, duplicates };
}
