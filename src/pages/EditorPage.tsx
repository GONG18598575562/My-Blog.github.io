import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import yaml from 'js-yaml';
import 'highlight.js/styles/github-dark.css';
import { SEO } from '../components/SEO';
import { Modal } from '../components/Modal';
import { TemplatePicker } from '../components/editor/TemplatePicker';
import { GithubSettingsDialog } from '../components/editor/GithubSettingsDialog';
import { getCategories, getSubcategories, getTags } from '../data/posts';
import { PostTemplate } from '../data/templates';
import {
  EditorFields,
  StoredImage,
  clearDraftStorage,
  createEmptyFields,
  loadDraftFields,
  loadDraftImages,
  saveDraftFields,
  saveDraftImages,
} from '../utils/draftStore';
import {
  GithubConfig,
  PublishError,
  PublishResult,
  WorkflowRunInfo,
  getLatestWorkflowRun,
  loadGithubConfig,
  publishPost,
} from '../utils/publisher';

interface PendingImage extends StoredImage {
  previewUrl: string;
}

interface Notice {
  type: 'success' | 'error' | 'info';
  text: string;
}

type ViewMode = 'edit' | 'split' | 'preview';

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;

const inputClass =
  'w-full px-3 py-2 text-sm bg-background/60 border border-border rounded-lg text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/60 focus:ring-1 focus:ring-primary/30 transition-colors';
const inputErrorClass = 'border-rose-500/70 focus:border-rose-500/70 focus:ring-rose-500/25';

const chipBase =
  'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors';
const chipActive = 'bg-primary/15 border-primary/50 text-primary font-medium';
const chipIdle = 'bg-muted/50 border-border/70 text-muted-foreground hover:text-foreground hover:border-primary/40';

const toolbarBtn =
  'inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors';

function imagePath(slug: string, name: string): string {
  return `/images/${slug}/${name}`;
}

/** 由标题自动生成文件名 / URL slug：保留中英文、数字、点、下划线、连字符 */
function makeSlug(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, 80)
    .replace(/[-._]+$/g, '');
}

/** 清理上传图片的文件名，避免空格、特殊字符导致的 URL 问题 */
function sanitizeImageName(file: File): string {
  const rawName = file.name || 'image.png';
  const dot = rawName.lastIndexOf('.');
  const rawBase = dot > 0 ? rawName.slice(0, dot) : rawName;
  const rawExt = dot > 0 ? rawName.slice(dot + 1).toLowerCase() : '';
  const base =
    rawBase
      .trim()
      .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '') || 'image';
  let ext = rawExt.replace(/[^a-z0-9]/g, '');
  if (!ext) {
    const fromType = file.type.split('/')[1] ?? '';
    ext = fromType === 'jpeg' ? 'jpg' : fromType.replace(/[^a-z0-9]/g, '') || 'png';
  }
  return `${base}.${ext}`;
}

function buildMarkdown(fields: EditorFields): string {
  const data: Record<string, unknown> = {
    title: fields.title.trim(),
    date: fields.date,
    category: fields.category.trim(),
  };
  if (fields.subcategory.trim()) data.subcategory = fields.subcategory.trim();
  data.tags = fields.tags.map((t) => t.trim()).filter(Boolean);
  if (fields.excerpt.trim()) data.excerpt = fields.excerpt.trim();
  if (fields.cover.trim()) data.cover = fields.cover.trim();

  const frontmatter = yaml.dump(data, { lineWidth: -1, noRefs: true });
  return `---\n${frontmatter}---\n\n${fields.content.trim()}\n`;
}

/** 预览时允许使用 blob: / data: 地址展示尚未上传的本地图片，其余仍走默认安全过滤 */
function previewUrlTransform(url: string): string {
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  return defaultUrlTransform(url);
}

function formatClock(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function Spinner({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={`${className} animate-spin`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
      <path className="opacity-90" d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function EditorPage() {
  const [fields, setFields] = useState<EditorFields>(createEmptyFields);
  const [images, setImages] = useState<PendingImage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saved'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [templateOpen, setTemplateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ghConfig, setGhConfig] = useState<GithubConfig>(loadGithubConfig);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [customCategory, setCustomCategory] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [overwriteOpen, setOverwriteOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishStep, setPublishStep] = useState('');
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [workflowRun, setWorkflowRun] = useState<WorkflowRunInfo | null>(null);
  const [workflowChecked, setWorkflowChecked] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef({ start: 0, end: 0 });
  const savedRangeRef = useRef({ start: 0, end: 0 });

  const isDev = import.meta.env.DEV;
  const slug = fields.slug.trim();
  const categories = useMemo(() => getCategories(), []);
  const existingTags = useMemo(() => getTags().map((t) => t.name), []);
  const subcategorySuggestions = useMemo(
    () => getSubcategories(fields.category).map((s) => s.name),
    [fields.category]
  );

  const isCustomCategory =
    customCategory || (fields.category !== '' && !categories.includes(fields.category));

  // 初始加载：恢复上次未发布的草稿；没有草稿时自动弹出模板选择
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = loadDraftFields();
      const storedImages = await loadDraftImages();
      if (cancelled) return;

      const nextFields = stored ? stored.fields : createEmptyFields();
      const pending: PendingImage[] = storedImages.map((img) => ({
        ...img,
        previewUrl: URL.createObjectURL(img.blob),
      }));
      setFields(nextFields);
      setImages(pending);
      if (nextFields.category && !getCategories().includes(nextFields.category)) {
        setCustomCategory(true);
      }
      if (stored) {
        setSaveState('saved');
        setLastSavedAt(stored.updatedAt ? formatClock(new Date(stored.updatedAt)) : '');
      }
      setLoaded(true);

      const isEmpty =
        !nextFields.title.trim() && !nextFields.content.trim() && pending.length === 0;
      if (isEmpty) setTemplateOpen(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 表单字段自动保存（防抖 500ms）
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => {
      saveDraftFields(fields);
      setSaveState('saved');
      setLastSavedAt(formatClock(new Date()));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [fields, loaded]);

  // 待上传图片自动保存到 IndexedDB
  useEffect(() => {
    if (!loaded) return;
    const stripped: StoredImage[] = images.map(({ previewUrl: _previewUrl, ...img }) => img);
    void saveDraftImages(stripped);
  }, [images, loaded]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // 发布成功后轮询 GitHub Actions 部署进度
  useEffect(() => {
    setWorkflowRun(null);
    setWorkflowChecked(false);
    if (!resultOpen || !publishResult || publishResult.mode !== 'github' || !publishResult.commitSha) {
      return;
    }
    const sha = publishResult.commitSha;
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      const run = await getLatestWorkflowRun(ghConfig, sha);
      if (cancelled) return;
      if (run) {
        setWorkflowRun(run);
        setWorkflowChecked(true);
        if (run.status === 'completed') return;
      } else if (attempts >= 3) {
        setWorkflowChecked(true);
        return;
      }
      if (attempts < 30) {
        timer = window.setTimeout(poll, 5000);
      } else {
        setWorkflowChecked(true);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [resultOpen, publishResult, ghConfig]);

  const updateField = useCallback(
    <K extends keyof EditorFields>(key: K, value: EditorFields[K]) => {
      setFields((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const handleTitleChange = (value: string) => {
    setFields((prev) => {
      if (prev.slugTouched) return { ...prev, title: value };
      return { ...prev, title: value, slug: makeSlug(value) };
    });
  };

  // slug 变化时同步改写正文 / 封面里已插入的图片路径
  const handleSlugChange = (value: string) => {
    const nextSlug = value.trim().replace(/\s+/g, '-');
    setFields((prev) => {
      const prevSlug = prev.slug.trim();
      let content = prev.content;
      let cover = prev.cover;
      if (prevSlug && prevSlug !== nextSlug) {
        const from = `/images/${prevSlug}/`;
        const to = `/images/${nextSlug}/`;
        content = content.split(from).join(to);
        if (cover.startsWith(from)) cover = to + cover.slice(from.length);
      }
      return { ...prev, slug: nextSlug, slugTouched: true, content, cover };
    });
  };

  const selectCategory = (cat: string) => {
    setCustomCategory(false);
    setFields((prev) => {
      if (prev.category === cat) return prev;
      return { ...prev, category: cat, subcategory: '' };
    });
  };

  const toggleTag = (tag: string) => {
    setFields((prev) => ({
      ...prev,
      tags: prev.tags.includes(tag) ? prev.tags.filter((t) => t !== tag) : [...prev.tags, tag],
    }));
  };

  const addNewTags = () => {
    const parts = newTagInput
      .split(/[,，、;；]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setFields((prev) => {
      const next = [...prev.tags];
      for (const part of parts) {
        if (!next.includes(part)) next.push(part);
      }
      return { ...prev, tags: next };
    });
    setNewTagInput('');
  };

  const focusTextarea = (start: number, end: number) => {
    window.setTimeout(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    }, 30);
  };

  const applyContentChange = (
    start: number,
    end: number,
    text: string,
    select?: [number, number]
  ) => {
    const content = fields.content;
    const s = Math.max(0, Math.min(start, content.length));
    const e = Math.max(s, Math.min(end, content.length));
    const next = content.slice(0, s) + text + content.slice(e);
    setFields((prev) => ({ ...prev, content: next }));
    if (viewMode === 'preview') setViewMode('split');
    const caretStart = select ? select[0] : s + text.length;
    const caretEnd = select ? select[1] : caretStart;
    cursorRef.current = { start: caretStart, end: caretEnd };
    focusTextarea(caretStart, caretEnd);
  };

  const wrapSelection = (before: string, after: string, placeholder: string) => {
    const ta = textareaRef.current;
    const start = ta ? ta.selectionStart : cursorRef.current.start;
    const end = ta ? ta.selectionEnd : cursorRef.current.end;
    const selected = fields.content.slice(start, end);
    const inner = selected || placeholder;
    applyContentChange(start, end, before + inner + after, [
      start + before.length,
      start + before.length + inner.length,
    ]);
  };

  const prefixLines = (prefix: string, placeholder: string) => {
    const ta = textareaRef.current;
    const start = ta ? ta.selectionStart : cursorRef.current.start;
    const end = ta ? ta.selectionEnd : cursorRef.current.end;
    const content = fields.content;
    const lineStart = start === 0 ? 0 : content.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = content.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = content.length;
    const block = content.slice(lineStart, lineEnd);
    if (!block.trim() && start === end) {
      applyContentChange(lineStart, lineEnd, prefix + placeholder);
      return;
    }
    const prefixed = block
      .split('\n')
      .map((line) => (line ? prefix + line : prefix.trimEnd()))
      .join('\n');
    applyContentChange(lineStart, lineEnd, prefixed);
  };

  const insertImageMarkdown = (markdown: string, range?: { start: number; end: number }) => {
    const content = fields.content;
    const r =
      range ??
      (textareaRef.current
        ? { start: textareaRef.current.selectionStart, end: textareaRef.current.selectionEnd }
        : cursorRef.current);
    const s = Math.max(0, Math.min(r.start, content.length));
    const before = content.slice(0, s);
    const after = content.slice(s);
    const lead = before === '' ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const tail =
      after === '' ? '\n' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    applyContentChange(s, s, `${lead}${markdown}${tail}`);
  };

  const addImages = (files: File[], mode: 'insert' | 'cover', range?: { start: number; end: number }) => {
    const currentSlug = fields.slug.trim();
    if (!currentSlug) {
      setNotice({ type: 'error', text: '请先填写文章标题（用于生成文件名）后再添加图片' });
      return;
    }
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setNotice({ type: 'error', text: '只支持图片文件（png / jpg / webp / gif / svg）' });
      return;
    }

    const usedNames = new Set(images.map((img) => img.name));
    const created: PendingImage[] = [];
    for (const file of imageFiles) {
      if (mode === 'cover' && created.length >= 1) break;
      if (file.size > MAX_IMAGE_SIZE) {
        setNotice({ type: 'error', text: `「${file.name}」超过 8MB，已跳过，建议先压缩再上传` });
        continue;
      }
      const baseName = sanitizeImageName(file);
      let name = baseName;
      let counter = 1;
      while (usedNames.has(name)) {
        const dot = baseName.lastIndexOf('.');
        name = `${baseName.slice(0, dot)}-${counter}${baseName.slice(dot)}`;
        counter += 1;
      }
      usedNames.add(name);
      created.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        type: file.type,
        size: file.size,
        blob: file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    if (created.length === 0) return;

    setImages((prev) => [...prev, ...created]);

    if (mode === 'cover') {
      const coverPath = imagePath(currentSlug, created[0].name);
      setFields((prev) => ({ ...prev, cover: coverPath }));
      setNotice({ type: 'success', text: `已设置封面：${created[0].name}（发布时一并上传）` });
      return;
    }

    const markdown = created
      .map((img) => `![${img.name.replace(/\.[^.]+$/, '')}](${imagePath(currentSlug, img.name)})`)
      .join('\n\n');
    insertImageMarkdown(markdown, range);
    setNotice({
      type: 'success',
      text: `已添加 ${created.length} 张图片，发布时自动上传到 public/images/${currentSlug}/`,
    });
  };

  const removeImage = (id: string) => {
    const target = images.find((img) => img.id === id);
    if (!target) return;
    URL.revokeObjectURL(target.previewUrl);
    setImages((prev) => prev.filter((img) => img.id !== id));
    setFields((prev) => {
      const cover = prev.cover === imagePath(prev.slug.trim(), target.name) ? '' : prev.cover;
      return { ...prev, cover };
    });
  };

  const insertExistingImage = (img: PendingImage) => {
    if (!slug) return;
    insertImageMarkdown(`![${img.name.replace(/\.[^.]+$/, '')}](${imagePath(slug, img.name)})`);
  };

  const handleImageButtonClick = () => {
    const ta = textareaRef.current;
    savedRangeRef.current = ta
      ? { start: ta.selectionStart, end: ta.selectionEnd }
      : cursorRef.current;
    fileInputRef.current?.click();
  };

  const handleInsertFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) addImages(files, 'insert', savedRangeRef.current);
  };

  const handleCoverFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 0) addImages(files.slice(0, 1), 'cover');
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      const ta = e.currentTarget;
      addImages(files, 'insert', { start: ta.selectionStart, end: ta.selectionEnd });
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) {
      addImages(files, 'insert', {
        start: e.currentTarget.selectionStart,
        end: e.currentTarget.selectionEnd,
      });
    }
  };

  const handleApplyTemplate = (template: PostTemplate) => {
    setFields((prev) => ({ ...prev, content: template.content }));
    setTemplateOpen(false);
    setNotice({
      type: 'success',
      text: template.content ? `已套用模板「${template.name}」` : '已切换到空白正文',
    });
    window.setTimeout(() => textareaRef.current?.focus(), 50);
  };

  const resetEditorForNewPost = async (): Promise<void> => {
    images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    setImages([]);
    setFields(createEmptyFields());
    await clearDraftStorage();
    setErrors([]);
    setSaveState('idle');
    setLastSavedAt('');
    setCustomCategory(false);
    setNewTagInput('');
  };

  const handleNewPost = async () => {
    if (!window.confirm('清空当前内容并开始一篇新文章？（当前草稿会被清除）')) return;
    await resetEditorForNewPost();
    setTemplateOpen(true);
  };

  const validate = (): string[] => {
    const list: string[] = [];
    if (!fields.title.trim()) list.push('请填写文章标题');
    const slugValue = fields.slug.trim();
    if (!slugValue) {
      list.push('请填写文件名（slug）');
    } else if (
      /[\\/:*?"<>|]/.test(slugValue) ||
      slugValue.startsWith('_') ||
      slugValue.startsWith('.')
    ) {
      list.push('文件名不能以 _ 或 . 开头，也不能包含 / \\ : * ? " < > |');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date)) list.push('请选择有效的日期');
    if (!fields.category.trim()) list.push('请选择或填写分类');
    if (fields.tags.length === 0) list.push('请至少选择一个标签');
    if (!fields.content.trim()) list.push('正文不能为空');
    return list;
  };

  const handlePublishClick = () => {
    const list = validate();
    setErrors(list);
    if (list.length > 0) return;
    if (!isDev && !ghConfig.token.trim()) {
      setNotice({ type: 'info', text: '首次发布需要先配置 GitHub Token（只需配置一次）' });
      setSettingsOpen(true);
      return;
    }
    setConfirmPublishOpen(true);
  };

  const doPublish = async (overwrite: boolean) => {
    setPublishing(true);
    setPublishStep('准备发布…');
    setNotice(null);
    try {
      const markdown = buildMarkdown(fields);
      const result = await publishPost(ghConfig, {
        title: fields.title.trim(),
        slug: fields.slug.trim(),
        markdown,
        images: images.map((img) => ({ name: img.name, blob: img.blob })),
        overwrite,
        onProgress: (step) => setPublishStep(step),
      });
      setPublishResult(result);
      setOverwriteOpen(false);
      setResultOpen(true);
      await clearDraftStorage();
      setSaveState('idle');
      setLastSavedAt('');
    } catch (err) {
      if (err instanceof PublishError && err.code === 'EXISTS') {
        setOverwriteOpen(true);
      } else {
        setNotice({
          type: 'error',
          text: err instanceof Error ? err.message : '发布失败，请稍后重试',
        });
        if (err instanceof PublishError && (err.code === 'AUTH' || err.code === 'PERMISSION')) {
          setSettingsOpen(true);
        }
      }
    } finally {
      setPublishing(false);
      setPublishStep('');
    }
  };

  const handlePublishSuccessNewPost = async () => {
    setResultOpen(false);
    await resetEditorForNewPost();
    setPublishResult(null);
    setTemplateOpen(true);
  };

  const wordCount = useMemo(() => fields.content.replace(/\s/g, '').length, [fields.content]);

  const deferredContent = useDeferredValue(fields.content);
  const previewContent = useMemo(() => {
    let out = deferredContent;
    if (slug) {
      for (const img of images) {
        out = out.split(imagePath(slug, img.name)).join(img.previewUrl);
      }
    }
    return out;
  }, [deferredContent, images, slug]);

  const coverPreview = useMemo(() => {
    const cover = fields.cover.trim();
    if (!cover) return '';
    const pending = images.find((img) => cover === imagePath(slug, img.name));
    if (pending) return pending.previewUrl;
    if (/^(https?:)?\/\//i.test(cover) || cover.startsWith('blob:') || cover.startsWith('data:')) {
      return cover;
    }
    if (cover.startsWith('/images/')) return `${import.meta.env.BASE_URL}${cover.slice(1)}`;
    return cover;
  }, [fields.cover, images, slug]);

  const postUrl = (slugValue: string) =>
    `${window.location.origin}${import.meta.env.BASE_URL}#/posts/${encodeURIComponent(slugValue)}`;
  const actionsUrl = `https://github.com/${ghConfig.owner}/${ghConfig.repo}/actions`;
  const repoUrl = `https://github.com/${ghConfig.owner}/${ghConfig.repo}`;

  const renderWorkflowStatus = () => {
    if (!publishResult || publishResult.mode !== 'github') return null;
    if (!workflowRun && !workflowChecked) {
      return (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          正在查询 GitHub Actions 部署进度…
        </div>
      );
    }
    if (!workflowRun) {
      return (
        <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
          暂时获取不到 Actions 进度（可能 Token 未授予 Actions 读取权限）。部署通常需要 1~2
          分钟，可前往{' '}
          <a
            href={actionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            Actions 页面
          </a>{' '}
          查看。
        </div>
      );
    }
    if (workflowRun.status === 'completed') {
      if (workflowRun.conclusion === 'success') {
        return (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-400">
            部署完成，文章已上线！现在可以打开文章链接查看了。
          </div>
        );
      }
      return (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-400">
          部署未成功（{workflowRun.conclusion ?? '未知原因'}），请{' '}
          <a
            href={workflowRun.htmlUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            查看构建日志
          </a>
          。
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-2 text-primary">
          <Spinner />
          {workflowRun.status === 'in_progress' ? '正在构建并部署…' : '排队等待构建…'}
        </span>
        <span>通常 1~2 分钟</span>
        <a
          href={workflowRun.htmlUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline ml-auto"
        >
          查看日志
        </a>
      </div>
    );
  };

  const noticeStyles: Record<Notice['type'], string> = {
    success: 'border-emerald-500/40 text-emerald-300',
    error: 'border-rose-500/50 text-rose-300',
    info: 'border-primary/40 text-foreground',
  };

  return (
    <div className="min-h-screen bg-background">
      <SEO title="写文章" description="在线编写并发布博客文章" />

      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
        {/* 顶部操作栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="p-2 rounded-lg border border-border/70 bg-card text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors"
              aria-label="返回首页"
              title="返回首页"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            </Link>
            <h1 className="text-lg sm:text-xl font-bold text-foreground">写文章</h1>
            <span className="text-xs text-muted-foreground hidden sm:inline">
              {!loaded
                ? ''
                : saveState === 'saved' && lastSavedAt
                  ? `草稿已保存 ${lastSavedAt}`
                  : loaded
                    ? '草稿会自动保存在本机浏览器'
                    : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDev && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/30">
                开发模式 · 发布直接写入本地文件
              </span>
            )}
            <button
              type="button"
              onClick={handleNewPost}
              className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted border border-border/70 transition-colors"
            >
              新建
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted border border-border/70 transition-colors"
              title="GitHub 发布设置"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              发布设置
              {!isDev && ghConfig.token && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={handlePublishClick}
              className="btn btn-primary px-4 py-2 text-sm gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
              {isDev ? '保存到本地' : '发布文章'}
            </button>
          </div>
        </div>

        {/* 校验错误汇总 */}
        {errors.length > 0 && (
          <div className="mb-4 rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 animate-fade-in">
            <p className="text-sm font-medium text-rose-400 mb-1">发布前请先完善以下内容：</p>
            <ul className="list-disc pl-5 text-sm text-rose-300/90 space-y-0.5">
              {errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 左侧：文章信息 */}
          <aside className="lg:col-span-4 xl:col-span-3">
            <div className="lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto rounded-xl border border-border bg-card p-4 space-y-4">
              {/* 标题 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  文章标题 <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={fields.title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="输入标题，例如：DDS、TCP 与 UDP"
                  className={`${inputClass} ${errors.length > 0 && !fields.title.trim() ? inputErrorClass : ''}`}
                />
              </div>

              {/* 文件名 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  文件名（slug） <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={fields.slug}
                  onChange={(e) => handleSlugChange(e.target.value)}
                  placeholder="post-file-name"
                  spellCheck={false}
                  className={`${inputClass} font-mono ${
                    errors.length > 0 && !slug ? inputErrorClass : ''
                  }`}
                />
                <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed break-all">
                  链接：<span className="text-primary">#/posts/{slug || 'slug'}</span>
                  <br />
                  保存为：<code className="font-mono">posts/{slug || 'slug'}.md</code>
                </p>
              </div>

              {/* 日期 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  发布日期 <span className="text-rose-400">*</span>
                </label>
                <input
                  type="date"
                  value={fields.date}
                  onChange={(e) => updateField('date', e.target.value)}
                  className={inputClass}
                />
              </div>

              {/* 分类 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  分类 <span className="text-rose-400">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => selectCategory(cat)}
                      className={`${chipBase} ${
                        !isCustomCategory && fields.category === cat ? chipActive : chipIdle
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setCustomCategory(true);
                      setFields((prev) => ({ ...prev, category: '' }));
                    }}
                    className={`${chipBase} ${isCustomCategory ? chipActive : chipIdle}`}
                  >
                    ＋ 自定义
                  </button>
                </div>
                {isCustomCategory && (
                  <input
                    type="text"
                    value={fields.category}
                    onChange={(e) => updateField('category', e.target.value)}
                    placeholder="输入新分类名称，例如：技术"
                    className={`${inputClass} mt-2 ${
                      errors.length > 0 && !fields.category.trim() ? inputErrorClass : ''
                    }`}
                  />
                )}
              </div>

              {/* 子分类 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  子分类 <span className="text-muted-foreground/60 font-normal">（可选）</span>
                </label>
                {subcategorySuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {subcategorySuggestions.map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => updateField('subcategory', sub)}
                        className={`${chipBase} ${fields.subcategory === sub ? chipActive : chipIdle}`}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={fields.subcategory}
                  onChange={(e) => updateField('subcategory', e.target.value)}
                  placeholder={fields.category ? '如：学习、前端、日常' : '先选择分类'}
                  className={inputClass}
                />
              </div>

              {/* 标签 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  标签 <span className="text-rose-400">*</span>
                  <span className="ml-1 font-normal text-muted-foreground/70">
                    已选 {fields.tags.length} 个
                  </span>
                </label>

                {fields.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {fields.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full text-xs font-medium bg-primary/15 border border-primary/40 text-primary"
                      >
                        #{tag}
                        <button
                          type="button"
                          onClick={() => toggleTag(tag)}
                          className="p-0.5 rounded-full hover:bg-primary/20 transition-colors"
                          aria-label={`移除标签 ${tag}`}
                        >
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {existingTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto mb-2 pr-1">
                    {existingTags.map((tag) => {
                      const selected = fields.tags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleTag(tag)}
                          className={`${chipBase} ${selected ? chipActive : chipIdle} ${
                            errors.length > 0 && fields.tags.length === 0 ? 'border-rose-500/50' : ''
                          }`}
                        >
                          {selected ? '✓ ' : '+ '}
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
                        e.preventDefault();
                        addNewTags();
                      }
                    }}
                    placeholder="输入新标签，回车添加"
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={addNewTags}
                    className="px-3 py-2 rounded-lg text-sm font-medium border border-border/70 text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors flex-shrink-0"
                  >
                    添加
                  </button>
                </div>
              </div>

              {/* 摘要 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  摘要 <span className="text-muted-foreground/60 font-normal">（可选）</span>
                </label>
                <textarea
                  value={fields.excerpt}
                  onChange={(e) => updateField('excerpt', e.target.value)}
                  rows={2}
                  maxLength={120}
                  placeholder="留空则自动从正文提取前 100 字"
                  className={`${inputClass} resize-none leading-relaxed`}
                />
                <p className="mt-1 text-[11px] text-muted-foreground text-right">
                  {fields.excerpt.length}/120
                </p>
              </div>

              {/* 封面 */}
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  封面图 <span className="text-muted-foreground/60 font-normal">（可选）</span>
                </label>
                {coverPreview ? (
                  <div className="relative rounded-lg overflow-hidden border border-border/70 mb-2 aspect-[2/1] bg-muted/30">
                    <img src={coverPreview} alt="封面预览" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => updateField('cover', '')}
                      className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/60 text-white hover:bg-black/80 transition-colors"
                      aria-label="移除封面"
                      title="移除封面"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="w-full aspect-[2/1] rounded-lg border border-dashed border-border hover:border-primary/50 bg-muted/20 hover:bg-muted/40 transition-colors flex flex-col items-center justify-center gap-1.5 text-muted-foreground hover:text-primary"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <span className="text-xs">点击上传封面图</span>
                  </button>
                )}
                <input
                  type="text"
                  value={fields.cover}
                  onChange={(e) => updateField('cover', e.target.value)}
                  placeholder="/images/文章目录/cover.jpg"
                  spellCheck={false}
                  className={`${inputClass} font-mono text-xs`}
                />
                <p className="mt-1 text-[11px] text-muted-foreground/80 leading-relaxed">
                  可留空：发布后自动使用正文第一张图片作为封面；正文也没图时会生成主题封面。
                </p>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleCoverFilesSelected}
                />
              </div>
            </div>
          </aside>

          {/* 右侧：Markdown 编辑 + 实时预览 */}
          <section className="lg:col-span-8 xl:col-span-9 min-w-0">
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              {/* 工具栏 */}
              <div className="flex flex-wrap items-center gap-1 px-3 py-2 border-b border-border/70 bg-muted/30">
                <button
                  type="button"
                  onClick={() => setTemplateOpen(true)}
                  className={toolbarBtn}
                  title="选择文章模板"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z" />
                  </svg>
                  模板
                </button>
                <button
                  type="button"
                  onClick={handleImageButtonClick}
                  className={toolbarBtn}
                  title="插入图片（也可以直接粘贴 / 拖拽图片到正文）"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  图片
                </button>
                <span className="w-px h-4 bg-border/80 mx-1" />
                <button
                  type="button"
                  onClick={() => wrapSelection('**', '**', '加粗文字')}
                  className={toolbarBtn}
                  title="加粗"
                >
                  <span className="font-bold text-[13px]">B</span>
                </button>
                <button
                  type="button"
                  onClick={() => prefixLines('## ', '小标题')}
                  className={toolbarBtn}
                  title="二级标题"
                >
                  H2
                </button>
                <button
                  type="button"
                  onClick={() => prefixLines('> ', '引用内容')}
                  className={toolbarBtn}
                  title="引用"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                  </svg>
                  引用
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelection('```\n', '\n```', '在这里输入代码')}
                  className={toolbarBtn}
                  title="代码块"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
                  </svg>
                  代码
                </button>
                <button
                  type="button"
                  onClick={() => wrapSelection('[', '](https://)', '链接文字')}
                  className={toolbarBtn}
                  title="链接"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                  链接
                </button>

                <div className="ml-auto flex items-center gap-0.5 p-0.5 rounded-lg bg-muted/60">
                  {(
                    [
                      { id: 'edit', label: '编辑' },
                      { id: 'split', label: '分栏' },
                      { id: 'preview', label: '预览' },
                    ] as { id: ViewMode; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setViewMode(item.id)}
                      className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                        viewMode === item.id
                          ? 'bg-primary/20 text-primary font-medium'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 编辑 / 预览区域 */}
              <div
                className={
                  viewMode === 'split' ? 'grid grid-cols-1 lg:grid-cols-2' : 'grid grid-cols-1'
                }
              >
                {(viewMode === 'edit' || viewMode === 'split') && (
                  <div
                    className={`relative flex ${
                      viewMode === 'split'
                        ? 'h-[55vh] lg:h-[calc(100vh-14rem)] lg:min-h-[540px]'
                        : 'h-[65vh] lg:h-[calc(100vh-14rem)] lg:min-h-[540px]'
                    }`}
                  >
                    <textarea
                      ref={textareaRef}
                      value={fields.content}
                      onChange={(e) => updateField('content', e.target.value)}
                      onSelect={(e) =>
                        (cursorRef.current = {
                          start: e.currentTarget.selectionStart,
                          end: e.currentTarget.selectionEnd,
                        })
                      }
                      onKeyUp={(e) =>
                        (cursorRef.current = {
                          start: e.currentTarget.selectionStart,
                          end: e.currentTarget.selectionEnd,
                        })
                      }
                      onPaste={handlePaste}
                      onDragOver={(e) => {
                        if (e.dataTransfer?.types?.includes('Files')) {
                          e.preventDefault();
                          setDragActive(true);
                        }
                      }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={handleDrop}
                      placeholder="在这里用 Markdown 写正文……&#10;可以直接把图片拖进来，或者 Ctrl/⌘+V 粘贴截图。"
                      spellCheck={false}
                      className="flex-1 w-full resize-none bg-transparent px-5 py-4 font-mono text-sm leading-7 text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
                    />
                    {dragActive && (
                      <div className="pointer-events-none absolute inset-2 rounded-lg border-2 border-dashed border-primary bg-primary/10 flex items-center justify-center">
                        <span className="px-4 py-2 rounded-lg bg-card border border-primary/40 text-sm text-primary font-medium">
                          松开鼠标即可添加图片
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {(viewMode === 'preview' || viewMode === 'split') && (
                  <div
                    className={`overflow-y-auto px-5 sm:px-6 py-5 border-border/70 ${
                      viewMode === 'split' ? 'border-t lg:border-t-0 lg:border-l' : ''
                    } ${
                      viewMode === 'split'
                        ? 'h-[55vh] lg:h-[calc(100vh-14rem)] lg:min-h-[540px]'
                        : 'h-[65vh] lg:h-[calc(100vh-14rem)] lg:min-h-[540px]'
                    }`}
                  >
                    {/* 预览头部（模拟文章页） */}
                    <div className="mb-5 pb-4 border-b border-border/70">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mb-2">
                        <span className="text-primary font-medium">
                          {fields.category || '未分类'}
                        </span>
                        {fields.subcategory && (
                          <>
                            <span>/</span>
                            <span>{fields.subcategory}</span>
                          </>
                        )}
                        <span>·</span>
                        <time>{fields.date}</time>
                      </div>
                      <h2 className="text-xl sm:text-2xl font-bold text-foreground leading-snug mb-2.5">
                        {fields.title.trim() || '文章标题预览'}
                      </h2>
                      {fields.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {fields.tags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted text-muted-foreground"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {previewContent.trim() ? (
                      <div className="markdown-body">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          rehypePlugins={[rehypeHighlight]}
                          urlTransform={previewUrlTransform}
                        >
                          {previewContent}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      <div className="text-sm text-muted-foreground py-10 text-center">
                        正文还是空的。
                        <br />
                        点工具栏的「模板」快速套用框架，或直接在左侧开始写。
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 待上传图片列表 */}
              {images.length > 0 && (
                <div className="border-t border-border/70 px-4 py-3">
                  <p className="text-xs font-medium text-muted-foreground mb-2">
                    待上传图片（{images.length}）· 发布时自动上传到{' '}
                    <code className="font-mono">public/images/{slug || 'slug'}/</code>
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {images.map((img) => (
                      <div
                        key={img.id}
                        className="flex items-center gap-2 pl-1.5 pr-1.5 py-1.5 rounded-lg border border-border/70 bg-background/50 flex-shrink-0"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.name}
                          className="w-10 h-10 rounded object-cover flex-shrink-0 border border-border/50"
                        />
                        <div className="min-w-0">
                          <p
                            className="text-xs text-foreground truncate max-w-[150px]"
                            title={img.name}
                          >
                            {img.name}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {(img.size / 1024).toFixed(0)} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => insertExistingImage(img)}
                          className="p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                          title="再次插入到正文光标处"
                          aria-label="再次插入到正文"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeImage(img.id)}
                          className="p-1.5 rounded-md text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          title="移除（不会删除正文里已插入的引用）"
                          aria-label="移除图片"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 底部状态栏 */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-border/70 text-[11px] text-muted-foreground">
                <span>
                  正文约 {wordCount} 字 · 支持把图片拖拽 / 粘贴到正文，或点工具栏「图片」
                </span>
                <span className="hidden sm:inline">Markdown · GFM</span>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* 隐藏的文件选择器：正文插入图片 */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleInsertFilesSelected}
      />

      {/* 模板选择 */}
      <TemplatePicker
        open={templateOpen}
        hasContent={fields.content.trim().length > 0}
        onClose={() => setTemplateOpen(false)}
        onApply={handleApplyTemplate}
      />

      {/* GitHub 发布设置 */}
      <GithubSettingsDialog
        open={settingsOpen}
        config={ghConfig}
        onClose={() => setSettingsOpen(false)}
        onSaved={(cfg) => setGhConfig(cfg)}
      />

      {/* 发布确认 */}
      <Modal
        open={confirmPublishOpen}
        title={isDev ? '确认保存到本地？' : '确认发布到 GitHub？'}
        onClose={() => setConfirmPublishOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmPublishOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmPublishOpen(false);
                void doPublish(false);
              }}
              className="btn btn-primary px-4 py-2 text-sm"
            >
              {isDev ? '确认写入本地' : '确认发布'}
            </button>
          </>
        }
      >
        <dl className="space-y-3 text-sm">
          <div className="flex gap-3">
            <dt className="w-16 flex-shrink-0 text-muted-foreground">标题</dt>
            <dd className="text-foreground font-medium break-all">{fields.title.trim()}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 flex-shrink-0 text-muted-foreground">文件</dt>
            <dd className="text-foreground font-mono text-xs break-all pt-0.5">
              posts/{slug}.md
              {images.length > 0 && ` + ${images.length} 张图片（public/images/${slug}/）`}
            </dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 flex-shrink-0 text-muted-foreground">分类</dt>
            <dd className="text-foreground">
              {fields.category}
              {fields.subcategory.trim() ? ` / ${fields.subcategory.trim()}` : ''}
            </dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 flex-shrink-0 text-muted-foreground">标签</dt>
            <dd className="text-foreground break-all">{fields.tags.map((t) => `#${t}`).join(' ')}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 flex-shrink-0 text-muted-foreground">日期</dt>
            <dd className="text-foreground">{fields.date}</dd>
          </div>
        </dl>

        <div className="mt-5 rounded-lg border border-border/70 bg-muted/30 px-3.5 py-3 text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {isDev ? (
            <>
              当前是<b className="text-foreground">本地开发模式</b>：将直接写入本机{' '}
              <code className="font-mono text-foreground">posts/{slug}.md</code>
              {images.length > 0 && (
                <>
                  {' '}
                  与 <code className="font-mono text-foreground">public/images/{slug}/</code>
                </>
              )}
              ，不会提交到 GitHub。
            </>
          ) : (
            <>
              将一次性提交到{' '}
              <b className="text-foreground">
                {ghConfig.owner}/{ghConfig.repo}
              </b>{' '}
              的 <b className="text-foreground">{ghConfig.branch}</b> 分支（1 个 commit，包含文章
              {images.length > 0 ? ` + ${images.length} 张图片` : ''}），随后 GitHub Actions
              会自动构建并部署，通常 1~2 分钟后上线。
            </>
          )}
        </div>
      </Modal>

      {/* 同名文章覆盖确认 */}
      <Modal
        open={overwriteOpen}
        title="已存在同名文章"
        onClose={() => setOverwriteOpen(false)}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setOverwriteOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void doPublish(true)}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-rose-500 text-white hover:bg-rose-600 transition-colors"
            >
              覆盖并发布
            </button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground leading-relaxed">
          <code className="font-mono text-foreground">posts/{slug}.md</code>{' '}
          已经存在。继续发布会覆盖原文章内容（旧内容仍可在 GitHub 提交记录或 Git 历史中找回）。
        </p>
      </Modal>

      {/* 发布中 */}
      <Modal
        open={publishing}
        title={isDev ? '正在保存到本地…' : '正在发布到 GitHub…'}
        onClose={() => undefined}
        maxWidthClass="max-w-md"
        closable={false}
      >
        <div className="flex items-center gap-3 py-2">
          <Spinner className="w-5 h-5 text-primary" />
          <div>
            <p className="text-sm text-foreground font-medium">{publishStep || '处理中…'}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              请不要关闭页面，操作完成前请稍候。
            </p>
          </div>
        </div>
      </Modal>

      {/* 发布结果 */}
      <Modal
        open={resultOpen && Boolean(publishResult)}
        title={publishResult?.mode === 'local' ? '已保存到本地' : '已推送到 GitHub'}
        onClose={() => setResultOpen(false)}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => void handlePublishSuccessNewPost()}
              className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors mr-auto"
            >
              再写一篇
            </button>
            <button
              type="button"
              onClick={() => setResultOpen(false)}
              className="px-4 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              关闭
            </button>
            {publishResult && (
              <a
                href={postUrl(publishResult.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary px-4 py-2 text-sm"
              >
                查看文章
              </a>
            )}
          </>
        }
      >
        {publishResult && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex items-center justify-center w-8 h-8 rounded-full flex-shrink-0 ${
                  publishResult.mode === 'local'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-emerald-500/15 text-emerald-400'
                }`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                </svg>
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground break-all">
                  {publishResult.mode === 'local'
                    ? `已写入 ${publishResult.markdownPath}`
                    : `已提交「${fields.title.trim()}」`}
                </p>
                {publishResult.mode === 'local' ? (
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    本地开发服务器会自动热更新，新文章可直接打开查看。
                    {publishResult.imagePaths.length > 0 &&
                      ` 同时写入 ${publishResult.imagePaths.length} 张图片：${publishResult.imagePaths.join('、')}`}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed break-all">
                    提交{' '}
                    {publishResult.commitUrl ? (
                      <a
                        href={publishResult.commitUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-primary hover:underline"
                      >
                        {publishResult.commitSha?.slice(0, 7)}
                      </a>
                    ) : (
                      <span className="font-mono">{publishResult.commitSha?.slice(0, 7)}</span>
                    )}{' '}
                    已推送到 {ghConfig.owner}/{ghConfig.repo} @ {ghConfig.branch}
                    {publishResult.imagePaths.length > 0 &&
                      `，包含 ${publishResult.imagePaths.length} 张图片`}
                    。文章地址：{postUrl(publishResult.slug)}
                  </p>
                )}
              </div>
            </div>

            {publishResult.mode === 'github' && renderWorkflowStatus()}

            {publishResult.mode === 'github' && (
              <p className="text-xs text-muted-foreground">
                部署完成后即可在{' '}
                <a
                  href={repoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  GitHub 仓库
                </a>{' '}
                或{' '}
                <a
                  href={actionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  Actions
                </a>{' '}
                中查看；在部署完成前打开文章链接可能仍是旧版本。
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* 轻提示 */}
      {notice && (
        <div
          className={`fixed bottom-5 right-5 z-[120] max-w-sm px-4 py-3 rounded-xl border bg-card shadow-xl animate-fade-in text-sm leading-relaxed ${noticeStyles[notice.type]}`}
          role="status"
        >
          <div className="flex items-start gap-2">
            <span className="flex-1">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
              aria-label="关闭提示"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
