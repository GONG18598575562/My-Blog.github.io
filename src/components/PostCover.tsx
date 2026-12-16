import { useEffect, useMemo, useState } from 'react';
import type { Post } from '../data/posts';

/**
 * 统一的文章封面组件：
 * 1. 有 cover 用 cover；
 * 2. 没有 cover 时自动取正文第一张图片；
 * 3. 正文也没有图片时，根据文章信息生成一张主题抽象封面（不留空白占位框）。
 * 封面图片加载失败时同样会回退到生成封面。
 */

type PostCoverInput = Pick<Post, 'slug' | 'title' | 'category' | 'content' | 'cover' | 'date'> & {
  tags?: string[];
};

interface PostCoverProps {
  post: PostCoverInput;
  variant?: 'card' | 'hero' | 'thumb';
  /** 传给 <img> 的额外类名（用于悬浮缩放、object-cover 等） */
  imgClassName?: string;
  className?: string;
}

const PALETTES = [
  { from: '#071521', via: '#0b2b3d', accent: '#22d3ee', accent2: '#6366f1' },
  { from: '#100b24', via: '#1d1440', accent: '#a78bfa', accent2: '#ec4899' },
  { from: '#04161a', via: '#0a2f2c', accent: '#2dd4bf', accent2: '#22c55e' },
  { from: '#1b1008', via: '#33200c', accent: '#fbbf24', accent2: '#f97316' },
  { from: '#180a14', via: '#34122a', accent: '#f472b6', accent2: '#fb7185' },
  { from: '#081226', via: '#102a52', accent: '#60a5fa', accent2: '#38bdf8' },
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/** 提取 Markdown / HTML 正文里的第一张图片地址 */
function extractFirstImage(content: string): string {
  const mdMatch = content.match(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/);
  if (mdMatch?.[1]) return mdMatch[1];
  const htmlMatch = content.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i);
  return htmlMatch?.[1] ?? '';
}

export function PostCover({ post, variant = 'card', imgClassName = '', className = '' }: PostCoverProps) {
  const autoSrc = useMemo(() => post.cover || extractFirstImage(post.content) || '', [post.cover, post.content]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [autoSrc]);

  if (autoSrc && !failed) {
    return (
      <img
        src={autoSrc}
        alt={post.title}
        loading={variant === 'hero' ? 'eager' : 'lazy'}
        onError={() => setFailed(true)}
        className={`${variant === 'hero' ? 'w-full aspect-[21/9] object-cover' : variant === 'thumb' ? 'w-full h-full object-cover' : 'w-full h-full object-cover'} ${imgClassName} ${className}`}
      />
    );
  }

  return <GeneratedCover post={post} variant={variant} className={className} />;
}

function GeneratedCover({
  post,
  variant,
  className = '',
}: {
  post: PostCoverInput;
  variant: 'card' | 'hero' | 'thumb';
  className?: string;
}) {
  const palette = PALETTES[hashString(`${post.slug}${post.category}`) % PALETTES.length];
  const glyph = (post.category || post.title || '·').trim().charAt(0) || '·';
  const label = post.category || '未分类';
  const tag = post.tags?.[0];

  if (variant === 'thumb') {
    return (
      <div
        role="img"
        aria-label={`${post.title} 封面`}
        className={`relative w-full h-full overflow-hidden flex items-center justify-center ${className}`}
        style={{
          background: `linear-gradient(135deg, ${palette.from} 0%, ${palette.via} 100%)`,
        }}
      >
        <span
          className="font-black leading-none select-none"
          style={{ color: palette.accent, opacity: 0.75, fontSize: '1.05rem' }}
        >
          {glyph}
        </span>
      </div>
    );
  }

  const isHero = variant === 'hero';

  return (
    <div
      role="img"
      aria-label={`${post.title} 封面`}
      className={`relative w-full overflow-hidden select-none ${isHero ? 'aspect-[21/9]' : 'aspect-[2/1]'} ${className}`}
      style={{
        background: `linear-gradient(135deg, ${palette.from} 0%, ${palette.via} 55%, ${palette.from} 100%)`,
        aspectRatio: isHero ? '21 / 9' : '2 / 1',
      }}
    >
      {/* 网格底纹 */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.055) 1px, transparent 1px)',
          backgroundSize: isHero ? '42px 42px' : '30px 30px',
          maskImage: 'radial-gradient(ellipse at 30% 40%, black 20%, transparent 85%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 30% 40%, black 20%, transparent 85%)',
        }}
      />

      {/* 光斑 */}
      <div
        className="absolute rounded-full blur-3xl"
        style={{
          width: isHero ? '420px' : '240px',
          height: isHero ? '420px' : '240px',
          right: isHero ? '6%' : '-12%',
          top: isHero ? '-55%' : '-35%',
          background: palette.accent,
          opacity: 0.28,
        }}
      />
      <div
        className="absolute rounded-full blur-3xl"
        style={{
          width: isHero ? '340px' : '190px',
          height: isHero ? '340px' : '190px',
          left: isHero ? '18%' : '-10%',
          bottom: isHero ? '-65%' : '-45%',
          background: palette.accent2,
          opacity: 0.26,
        }}
      />

      {/* 同心圆装饰 */}
      <div
        className="absolute rounded-full border"
        style={{
          width: isHero ? '300px' : '190px',
          height: isHero ? '300px' : '190px',
          right: isHero ? '10%' : '6%',
          top: '50%',
          transform: 'translateY(-50%)',
          borderColor: `${palette.accent}33`,
        }}
      />
      <div
        className="absolute rounded-full border"
        style={{
          width: isHero ? '220px' : '140px',
          height: isHero ? '220px' : '140px',
          right: isHero ? '12.5%' : '9%',
          top: '50%',
          transform: 'translateY(-50%)',
          borderColor: `${palette.accent2}2e`,
        }}
      />

      {/* 大字形 */}
      <div
        className="absolute font-black italic leading-none select-none"
        style={{
          right: isHero ? '14%' : '10%',
          top: '50%',
          transform: 'translateY(-50%)',
          fontSize: isHero ? '11rem' : '6.5rem',
          color: palette.accent,
          opacity: 0.22,
          textShadow: `0 0 60px ${palette.accent}`,
        }}
      >
        {glyph}
      </div>

      {/* 左上角分类标签 */}
      <div className={`absolute ${isHero ? 'top-6 left-7' : 'top-4 left-5'} flex items-center gap-2`}>
        <span
          className={`inline-flex items-center rounded-full border font-medium tracking-wide backdrop-blur-sm ${
            isHero ? 'text-xs px-3 py-1' : 'text-[10px] px-2 py-0.5'
          }`}
          style={{
            color: palette.accent,
            borderColor: `${palette.accent}55`,
            background: 'rgba(0,0,0,0.25)',
          }}
        >
          {label}
        </span>
        {tag && (
          <span className={`font-mono text-white/45 ${isHero ? 'text-xs' : 'text-[10px]'}`}>#{tag}</span>
        )}
      </div>

      {/* 左下角装饰代码行 */}
      <div
        className={`absolute ${isHero ? 'bottom-6 left-7' : 'bottom-4 left-5'} font-mono tracking-[0.22em] uppercase text-white/40 ${
          isHero ? 'text-[11px]' : 'text-[9px]'
        }`}
      >
        <span style={{ color: palette.accent }}>//</span> {post.date || 'post'} · {post.slug}
      </div>

      {/* 右下角三点装饰 */}
      <div className={`absolute ${isHero ? 'bottom-6 right-7' : 'bottom-4 right-5'} flex items-center gap-1.5`}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: palette.accent, opacity: 0.85 }} />
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: palette.accent2, opacity: 0.7 }} />
        <span className="w-1.5 h-1.5 rounded-full bg-white/30" />
      </div>
    </div>
  );
}
