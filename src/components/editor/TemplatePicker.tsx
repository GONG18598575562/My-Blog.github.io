import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import { PostTemplate, postTemplates } from '../../data/templates';

interface TemplatePickerProps {
  open: boolean;
  hasContent: boolean;
  onClose: () => void;
  onApply: (template: PostTemplate) => void;
}

const ICON_PATHS: Record<PostTemplate['icon'], string> = {
  note: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
  tutorial: 'M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4',
  study: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253',
  essay: 'M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732a2.5 2.5 0 013.536 0z',
  blank: 'M12 4v16m8-8H4',
};

export function TemplatePicker({ open, hasContent, onClose, onApply }: TemplatePickerProps) {
  const [pendingId, setPendingId] = useState<string>('');

  useEffect(() => {
    if (open) setPendingId('');
  }, [open]);

  const pending = postTemplates.find((t) => t.id === pendingId) ?? null;

  const confirmApply = () => {
    if (!pending) return;
    onApply(pending);
    setPendingId('');
  };

  return (
    <Modal
      open={open}
      title="选择一篇文章模板"
      onClose={onClose}
      maxWidthClass="max-w-4xl"
      footer={
        <>
          {pending && hasContent && (
            <span className="mr-auto text-xs text-amber-500">
              当前正文不为空，套用模板会覆盖现有正文
            </span>
          )}
          {!pending && (
            <span className="mr-auto text-xs text-muted-foreground">点击卡片选择模板，再点「使用此模板」</span>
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
            disabled={!pending}
            onClick={confirmApply}
            className="btn btn-primary px-4 py-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {hasContent ? '覆盖正文并使用' : '使用此模板'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {postTemplates.map((tpl) => {
          const active = pendingId === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => setPendingId(tpl.id)}
              onDoubleClick={() => {
                setPendingId(tpl.id);
                onApply(tpl);
              }}
              className={`text-left rounded-xl border p-4 transition-all ${
                active
                  ? 'border-primary bg-primary/10 shadow-[0_0_18px_rgba(var(--primary-rgb),0.18)]'
                  : 'border-border/70 bg-background/40 hover:border-primary/40 hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center gap-2.5 mb-1.5">
                <span
                  className={`flex items-center justify-center w-8 h-8 rounded-lg flex-shrink-0 ${
                    active ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={ICON_PATHS[tpl.icon]} />
                  </svg>
                </span>
                <span className="font-semibold text-sm text-foreground">{tpl.name}</span>
                {active && (
                  <span className="ml-auto text-[11px] font-medium text-primary">已选择</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed mb-3">{tpl.description}</p>
              <pre className="text-[11px] leading-relaxed font-mono text-muted-foreground/80 bg-muted/50 rounded-lg px-3 py-2 max-h-28 overflow-hidden whitespace-pre-wrap">
                {tpl.content.trim() ? tpl.content.trim().split('\n').slice(0, 6).join('\n') : '（空正文）'}
              </pre>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
