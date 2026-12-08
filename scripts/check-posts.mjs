// 构建前校验 posts/*.md 的 frontmatter。
// 目的：文章写坏了（YAML 语法错误 / 关键字段缺失）时在构建阶段就报出来，
// 而不是像以前那样被静默跳过、站点上看不到文章还以为"没提交上去"。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const postsDir = path.join(root, 'posts');

const REQUIRED = ['title', 'date', 'category', 'tags'];

let hasHardError = false;
const files = fs
  .readdirSync(postsDir)
  .filter((f) => f.toLowerCase().endsWith('.md') && !f.startsWith('_'))
  .sort();

for (const file of files) {
  const raw = fs.readFileSync(path.join(postsDir, file), 'utf8');
  const match = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    console.error(`✗ ${file}: 找不到 --- ... --- 包裹的 frontmatter，构建会失败`);
    hasHardError = true;
    continue;
  }

  let data;
  try {
    data = yaml.load(match[1]) ?? {};
  } catch (err) {
    console.error(`✗ ${file}: frontmatter YAML 语法错误 —— ${err.message.split('\n')[0]}`);
    console.error(`   常见原因：tags: [知识，学习 少了右括号，或用了中文逗号当分隔符`);
    hasHardError = true;
    continue;
  }

  if (typeof data !== 'object' || Array.isArray(data)) {
    console.error(`✗ ${file}: frontmatter 不是键值对结构`);
    hasHardError = true;
    continue;
  }

  const missing = REQUIRED.filter((k) => !data[k]);
  if (missing.length > 0) {
    console.warn(`! ${file}: 缺少字段 ${missing.join(', ')}（会用兜底值，建议补上）`);
  }

  if (data.cover && typeof data.cover === 'string') {
    const coverPath = path.join(root, 'public', data.cover.replace(/^\//, ''));
    if (!fs.existsSync(coverPath)) {
      console.warn(`! ${file}: cover 指向的图片不存在 —— ${data.cover}`);
    }
  }

  if (!data.cover) {
    console.warn(`! ${file}: 没有 cover 字段，列表页会缺封面图`);
  }
}

if (hasHardError) {
  console.error('\n[check-posts] 存在无法解析的 frontmatter，已终止构建。');
  process.exit(1);
}

console.log(`[check-posts] ${files.length} 篇文章 frontmatter 校验通过`);
