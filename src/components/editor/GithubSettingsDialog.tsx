import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import {
  GithubConfig,
  PublishError,
  clearGithubConfig,
  saveGithubConfig,
  verifyGithubConfig,
} from '../../utils/publisher';

interface GithubSettingsDialogProps {
  open: boolean;
  config: GithubConfig;
  onClose: () => void;
  onSaved: (config: GithubConfig) => void;
}

const inputClass =
  'w-full px-3 py-2 text-sm bg-background/60 border border-border rounded-lg text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/60 focus:ring-1 focus:ring-primary/30 transition-colors';

const FINE_GRAINED_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const CLASSIC_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=public_repo&description=My-Blog-Web-Editor';

export function GithubSettingsDialog({ open, config, onClose, onSaved }: GithubSettingsDialogProps) {
  const [draft, setDraft] = useState<GithubConfig>(config);
  const [showToken, setShowToken] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (open) {
      setDraft(config);
      setError('');
      setSuccess('');
      setShowToken(false);
    }
  }, [open, config]);

  const update = <K extends keyof GithubConfig>(key: K, value: GithubConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError('');
    setSuccess('');
  };

  const handleVerifyAndSave = async () => {
    const next: GithubConfig = {
      token: draft.token.trim(),
      owner: draft.owner.trim(),
      repo: draft.repo.trim(),
      branch: draft.branch.trim() || 'main',
    };
    if (!next.token) {
      setError('请先填写 GitHub Token');
      return;
    }
    if (!next.owner || !next.repo) {
      setError('请填写 GitHub 用户名和仓库名');
      return;
    }
    setVerifying(true);
    setError('');
    setSuccess('');
    try {
      const info = await verifyGithubConfig(next);
      saveGithubConfig(next);
      onSaved(next);
      setSuccess(
        `连接成功：${info.fullName} @ ${info.branch}${info.canPush ? '' : '（注意：该 Token 可能没有写入权限）'}`
      );
      setTimeout(() => onClose(), 700);
    } catch (err) {
      setError(err instanceof PublishError ? err.message : '验证失败，请检查配置后重试');
    } finally {
      setVerifying(false);
    }
  };

  const handleClearToken = () => {
    clearGithubConfig();
    const next: GithubConfig = { ...draft, token: '' };
    setDraft(next);
    onSaved({ ...config, token: '' });
    setError('');
    setSuccess('已清除保存在本机的 Token');
  };

  return (
    <Modal
      open={open}
      title="发布设置（GitHub）"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          {config.token && (
            <button
              type="button"
              onClick={handleClearToken}
              className="mr-auto px-3 py-2 rounded-lg text-sm text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              清除 Token
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            disabled={verifying}
            onClick={handleVerifyAndSave}
            className="btn btn-primary px-4 py-2 text-sm disabled:opacity-50"
          >
            {verifying ? '正在验证…' : '验证并保存'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-xs sm:text-sm text-muted-foreground leading-relaxed">
          <p className="font-medium text-foreground mb-1.5">3 步生成发布用的 Token（只需配置一次）</p>
          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              打开 GitHub 的{' '}
              <a
                href={FINE_GRAINED_TOKEN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                Fine-grained personal access token 创建页
              </a>
              ，Token name 随便填（如 <code className="font-mono">my-blog-editor</code>）。
            </li>
            <li>
              Repository access 选 <b className="text-foreground">Only select repositories</b>，只勾选本博客仓库{' '}
              <code className="font-mono text-foreground">My-Blog.github.io</code>。
            </li>
            <li>
              Repository permissions 里把 <b className="text-foreground">Contents</b> 设为{' '}
              <b className="text-foreground">Read and write</b>
              ；想让页面显示部署进度，再把 <b className="text-foreground">Actions</b> 设为 Read-only。
            </li>
          </ol>
          <p className="mt-2">
            也可以使用{' '}
            <a
              href={CLASSIC_TOKEN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
            >
              Classic Token（勾选 public_repo）
            </a>
            。
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1.5">
            GitHub Token <span className="text-rose-400">*</span>
          </label>
          <div className="relative">
            <input
              type={showToken ? 'text' : 'password'}
              value={draft.token}
              onChange={(e) => update('token', e.target.value)}
              placeholder="github_pat_... 或 ghp_..."
              autoComplete="off"
              spellCheck={false}
              className={`${inputClass} pr-16 font-mono`}
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-muted transition-colors"
            >
              {showToken ? '隐藏' : '显示'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">仓库所有者</label>
            <input
              type="text"
              value={draft.owner}
              onChange={(e) => update('owner', e.target.value)}
              spellCheck={false}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">仓库名</label>
            <input
              type="text"
              value={draft.repo}
              onChange={(e) => update('repo', e.target.value)}
              spellCheck={false}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">分支</label>
            <input
              type="text"
              value={draft.branch}
              onChange={(e) => update('branch', e.target.value)}
              spellCheck={false}
              className={inputClass}
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-400">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-400">
            {success}
          </div>
        )}

        <p className="text-xs text-muted-foreground leading-relaxed">
          安全提示：Token 只保存在当前浏览器的 localStorage 中，仅用于直接调用 GitHub API 提交文章，不会上传到任何第三方。
          请使用仅授权本仓库的 Token；在公共电脑上使用后请点击「清除 Token」。
        </p>
      </div>
    </Modal>
  );
}
