// 把网页编辑器写好的文章 / 图片发布到博客：
// - 线上（GitHub Pages）：通过 GitHub REST API 的 Git Data API，在目标分支上创建 1 个 commit，
//   同时包含 posts/<slug>.md 和新增图片，推送后由 GitHub Actions 自动构建部署。
// - 本地开发（npm run dev）：POST 到 Vite 插件提供的 /__editor/publish，直接写入本地
//   posts/ 与 public/images/，无需配置 Token 即可完整测试写作流程。

export interface GithubConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

export const defaultGithubConfig: GithubConfig = {
  token: '',
  owner: 'GONG18598575562',
  repo: 'My-Blog.github.io',
  branch: 'main',
};

const CONFIG_STORAGE_KEY = 'blog-editor-github-config';

export function loadGithubConfig(): GithubConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...defaultGithubConfig };
    const parsed = JSON.parse(raw) as Partial<GithubConfig>;
    return { ...defaultGithubConfig, ...parsed };
  } catch {
    return { ...defaultGithubConfig };
  }
}

export function saveGithubConfig(config: GithubConfig): void {
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function clearGithubConfig(): void {
  try {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export type PublishErrorCode =
  | 'EXISTS'
  | 'AUTH'
  | 'PERMISSION'
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'INVALID'
  | 'UNKNOWN';

export class PublishError extends Error {
  status?: number;
  code: PublishErrorCode;

  constructor(message: string, opts: { status?: number; code?: PublishErrorCode } = {}) {
    super(message);
    this.name = 'PublishError';
    this.status = opts.status;
    this.code = opts.code ?? 'UNKNOWN';
  }
}

export interface PublishImage {
  name: string;
  blob: Blob;
}

export interface PublishInput {
  title: string;
  slug: string;
  markdown: string;
  images: PublishImage[];
  overwrite?: boolean;
  onProgress?: (step: string) => void;
}

export interface PublishResult {
  mode: 'github' | 'local';
  slug: string;
  markdownPath: string;
  imagePaths: string[];
  commitSha?: string;
  commitUrl?: string;
}

export interface WorkflowRunInfo {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
}

// ---------------------------------------------------------------------------
// 编码工具
// ---------------------------------------------------------------------------

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new PublishError('读取图片文件失败，请重试', { code: 'UNKNOWN' }));
    reader.readAsDataURL(blob);
  });
}

// ---------------------------------------------------------------------------
// GitHub REST API
// ---------------------------------------------------------------------------

interface GithubRepoInfo {
  full_name: string;
  default_branch: string;
  permissions?: { push?: boolean; admin?: boolean };
}

export interface VerifyResult {
  fullName: string;
  defaultBranch: string;
  branch: string;
  canPush: boolean;
}

async function ghRequest<T>(cfg: GithubConfig, path: string, init: RequestInit = {}): Promise<T> {
  if (!cfg.token.trim()) {
    throw new PublishError('请先填写 GitHub Token', { code: 'AUTH' });
  }

  let res: Response;
  try {
    res = await fetch(`https://api.github.com${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${cfg.token.trim()}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new PublishError('无法连接 GitHub API，请检查网络连接后重试。', { code: 'NETWORK' });
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let payload: { message?: string } | null = null;
  try {
    payload = text ? (JSON.parse(text) as { message?: string }) : null;
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const detail = payload?.message ?? text ?? res.statusText;
    if (res.status === 401) {
      throw new PublishError('GitHub Token 无效或已过期，请在「发布设置」中重新填写。', {
        status: 401,
        code: 'AUTH',
      });
    }
    if (res.status === 403) {
      if (/rate limit/i.test(detail)) {
        throw new PublishError('GitHub API 访问频率超限，请稍后再试。', { status: 403, code: 'PERMISSION' });
      }
      throw new PublishError('Token 权限不足：需要对该仓库拥有 Contents（读写）权限。', {
        status: 403,
        code: 'PERMISSION',
      });
    }
    if (res.status === 404) {
      throw new PublishError(`未找到资源：仓库 / 分支不存在，或 Token 没有访问该仓库的权限（${detail}）。`, {
        status: 404,
        code: 'NOT_FOUND',
      });
    }
    throw new PublishError(`GitHub API 请求失败（${res.status}）：${detail}`, { status: res.status });
  }

  return payload as T;
}

const repoPath = (cfg: GithubConfig) =>
  `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;

/** 校验 Token / 仓库 / 分支是否可用 */
export async function verifyGithubConfig(cfg: GithubConfig): Promise<VerifyResult> {
  const repo = await ghRequest<GithubRepoInfo>(cfg, repoPath(cfg));
  await ghRequest(cfg, `${repoPath(cfg)}/branches/${encodeURIComponent(cfg.branch)}`);
  return {
    fullName: repo.full_name,
    defaultBranch: repo.default_branch,
    branch: cfg.branch,
    canPush: repo.permissions?.push !== false,
  };
}

function buildCommitMessage(input: PublishInput): string {
  const prefix = input.overwrite ? 'docs: 更新文章' : 'feat: 新增文章';
  return `${prefix}「${input.title.trim()}」`;
}

async function publishToGithub(cfg: GithubConfig, input: PublishInput): Promise<PublishResult> {
  const { slug, overwrite = false } = input;
  const base = repoPath(cfg);
  const branchRefPath = `${base}/git/ref/heads/${encodeURIComponent(cfg.branch)}`;
  const progress = input.onProgress ?? (() => undefined);

  progress('正在检查是否已有同名文章…');
  let exists = false;
  try {
    await ghRequest(
      cfg,
      `${base}/contents/posts/${encodeURIComponent(slug)}.md?ref=${encodeURIComponent(cfg.branch)}`
    );
    exists = true;
  } catch (err) {
    if (!(err instanceof PublishError && err.status === 404)) throw err;
  }
  if (exists && !overwrite) {
    throw new PublishError(`已存在同名文章 posts/${slug}.md`, { code: 'EXISTS' });
  }

  progress('正在读取最新分支状态…');
  const ref = await ghRequest<{ object: { sha: string } }>(cfg, branchRefPath);
  const baseCommit = await ghRequest<{ tree: { sha: string } }>(
    cfg,
    `${base}/git/commits/${ref.object.sha}`
  );

  // 待提交的文件：文章 + 所有待上传图片
  const files: { path: string; contentBase64: string }[] = [
    { path: `posts/${slug}.md`, contentBase64: utf8ToBase64(input.markdown) },
  ];
  for (const img of input.images) {
    files.push({
      path: `public/images/${slug}/${img.name}`,
      contentBase64: await blobToBase64(img.blob),
    });
  }

  progress('正在上传文件（blob）…');
  const blobs = await Promise.all(
    files.map(async (file) => {
      const blob = await ghRequest<{ sha: string }>(cfg, `${base}/git/blobs`, {
        method: 'POST',
        body: JSON.stringify({ content: file.contentBase64, encoding: 'base64' }),
      });
      return { path: file.path, mode: '100644', type: 'blob', sha: blob.sha };
    })
  );

  progress('正在创建 Git 树…');
  const tree = await ghRequest<{ sha: string }>(cfg, `${base}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree: blobs }),
  });

  progress('正在创建提交…');
  const commit = await ghRequest<{ sha: string; html_url: string }>(cfg, `${base}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: buildCommitMessage(input),
      tree: tree.sha,
      parents: [ref.object.sha],
    }),
  });

  progress(`正在推送到 ${cfg.branch} 分支…`);
  await ghRequest(cfg, `${base}/git/refs/heads/${encodeURIComponent(cfg.branch)}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: commit.sha, force: false }),
  });

  return {
    mode: 'github',
    slug,
    markdownPath: `posts/${slug}.md`,
    imagePaths: input.images.map((img) => `/images/${slug}/${img.name}`),
    commitSha: commit.sha,
    commitUrl: commit.html_url,
  };
}

async function publishToLocal(input: PublishInput): Promise<PublishResult> {
  const progress = input.onProgress ?? (() => undefined);
  progress('正在写入本地文件…');

  const images = await Promise.all(
    input.images.map(async (img) => ({
      name: img.name,
      contentBase64: await blobToBase64(img.blob),
    }))
  );

  let res: Response;
  try {
    res = await fetch(`${import.meta.env.BASE_URL}__editor/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: input.slug,
        markdown: input.markdown,
        images,
        overwrite: Boolean(input.overwrite),
      }),
    });
  } catch {
    throw new PublishError('无法连接本地开发服务器，请确认 npm run dev 仍在运行。', {
      code: 'NETWORK',
    });
  }

  type LocalResponse = {
    ok?: boolean;
    error?: string;
    code?: string;
    markdownPath?: string;
    imagePaths?: string[];
  };
  let payload: LocalResponse | null = null;
  try {
    payload = (await res.json()) as LocalResponse;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload?.ok) {
    if (payload?.code === 'EXISTS') {
      throw new PublishError(`已存在同名文章 posts/${input.slug}.md`, { code: 'EXISTS' });
    }
    throw new PublishError(payload?.error ?? `本地写入失败（HTTP ${res.status}）`);
  }

  return {
    mode: 'local',
    slug: input.slug,
    markdownPath: payload.markdownPath ?? `posts/${input.slug}.md`,
    imagePaths: payload.imagePaths ?? [],
  };
}

/** 统一发布入口：开发模式写本地文件，线上模式提交 GitHub */
export async function publishPost(cfg: GithubConfig, input: PublishInput): Promise<PublishResult> {
  if (import.meta.env.DEV) return publishToLocal(input);
  return publishToGithub(cfg, input);
}

/**
 * 查询某次提交对应的 GitHub Actions 运行状态。
 * 获取失败（例如 Token 没有 Actions 读取权限）时返回 null，页面会降级为给出 Actions 链接。
 */
export async function getLatestWorkflowRun(
  cfg: GithubConfig,
  commitSha: string
): Promise<WorkflowRunInfo | null> {
  try {
    const data = await ghRequest<{
      workflow_runs?: Array<{
        id: number;
        name?: string;
        status?: string;
        conclusion?: string | null;
        html_url?: string;
      }>;
    }>(cfg, `${repoPath(cfg)}/actions/runs?head_sha=${encodeURIComponent(commitSha)}&per_page=10`);
    const runs = data.workflow_runs ?? [];
    if (runs.length === 0) return null;
    const run = runs.find((r) => /deploy/i.test(r.name ?? '')) ?? runs[0];
    if (!run.id) return null;
    return {
      id: run.id,
      name: run.name ?? 'Deploy',
      status: run.status ?? 'queued',
      conclusion: run.conclusion ?? null,
      htmlUrl: run.html_url ?? `https://github.com/${cfg.owner}/${cfg.repo}/actions`,
    };
  } catch {
    return null;
  }
}
