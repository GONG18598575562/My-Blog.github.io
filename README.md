# 我的博客

一个基于 React + TypeScript + Vite + Tailwind CSS 的静态个人博客。
**写文章 = 在 `posts/` 下加一个 `.md` 文件，push 到 `main` 分支，其它什么都不用动。**
也可以直接点网站导航栏的 **➕ 写文章**，在浏览器里套模板、选标签、传图片，一键提交到 GitHub 自动部署（见下文「在线写文章」）。

访问地址：<https://gong18598575562.github.io/My-Blog.github.io/>

## 特性

- 纯静态站点，GitHub Pages 免费托管
- Markdown + YAML frontmatter 写文章，无需碰任何代码 / 样式 / 配置
- **内置网页编辑器（`#/write`）**：文章模板、分类 / 标签点选、图片拖拽 / 粘贴上传、实时预览、草稿自动保存、一键提交 GitHub 自动部署
- 响应式布局，支持暗色模式
- 代码块语法高亮（highlight.js）
- 分类 / 子分类 / 标签 / 全文搜索 / 阅读历史

## 目录结构

```
My-Blog/
├── posts/                  # ← 所有文章都在这里，一个 md 一篇文章
│   ├── _TEMPLATE.md        #   模板文件（下划线开头，不会被发布）
│   ├── welcome-to-my-blog.md
│   └── ...
├── public/                 # 静态资源（图片、robots.txt 等）
├── scripts/
│   ├── check-posts.mjs     # 构建前校验 posts/*.md 的 frontmatter
│   └── generate-rss.mjs    # 生成 RSS
├── src/
│   ├── components/
│   │   ├── Modal.tsx       # 通用弹窗
│   │   ├── editor/         # 网页编辑器子组件（模板选择、GitHub 发布设置）
│   │   └── ...             # Header / Footer / 通知栏
│   ├── data/
│   │   ├── config.ts       # 站点全局配置（站名、作者、社交链接等）
│   │   ├── posts.ts        # 自动加载 posts/*.md，一般不用改
│   │   └── templates.ts    # 在线编辑器的文章模板
│   ├── pages/
│   │   ├── EditorPage.tsx  # 网页写文章页面（#/write）
│   │   └── ...             # 首页、文章页、分类页、标签页、搜索页...
│   ├── utils/
│   │   ├── publisher.ts    # 发布到 GitHub（Git Data API）/ 本地开发接口
│   │   ├── draftStore.ts   # 草稿自动保存（localStorage + IndexedDB）
│   │   └── storage.ts      # 阅读历史等本地存储
│   ├── styles/markdown.css # markdown 正文样式
│   └── App.tsx
├── .github/workflows/deploy.yml  # 推送 main 分支后自动构建并部署到 GitHub Pages
├── index.html
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

## 在线写文章（推荐）

点导航栏的 **➕ 写文章**（或直接访问 `/#/write`）进入网页编辑器，全程不用再手动建文件夹、复制模板、改标签。

### 使用步骤

1. **选模板**：首次进入或点「新建」会弹出模板选择：技术笔记 / 实战教程 / 学习笔记 / 生活随笔 / 空白文章，套用后只需替换占位内容；编辑过程中随时可点工具栏「模板」重新套用。
2. **填信息**：
   - 标题：自动根据标题生成文件名（slug），也可以手动改；下方实时显示文章链接与保存路径。
   - 日期：默认今天。
   - 分类 / 子分类：已有分类直接点选，「＋ 自定义」可输入新分类；子分类会给出当前分类下已有的选项。
   - 标签：已有标签点选切换（✓ 表示已选），下方输入框可添加新标签（回车或中文/英文逗号分隔多个）。
   - 摘要：可选，留空时自动从正文提取前 100 字。
   - 封面图：点击上传，或直接填写 `/images/...` 路径。**可以留空**——没有封面时，页面会自动取正文第一张图片作为封面；正文也没有图片时，会按分类自动生成一张主题抽象封面，不会出现空白占位框。
3. **写正文**：Markdown 编辑器支持「编辑 / 分栏 / 预览」三种视图，右侧实时预览与文章页一致；工具栏提供模板、图片、加粗、H2、引用、代码块、链接快捷按钮。
4. **插入图片**（三种方式任选）：
   - 点工具栏「图片」按钮选择文件；
   - 直接**拖拽**图片到正文编辑区；
   - 直接 `Ctrl/⌘ + V` **粘贴**截图。
   
   图片会立即出现在「待上传图片」列表并插入 Markdown 语法（如 `![diagram](/images/<slug>/diagram.png)`），**发布时自动上传到 `public/images/<slug>/`**，不需要手动拷贝文件；多张图片会自动重命名避免重名，单张限制 8MB。
5. **发布**：点右上角「发布文章」→ 确认弹窗 → 自动创建 1 个 commit（`posts/<slug>.md` + 新增图片）推送到 `main` 分支 → GitHub Actions 自动构建部署，通常 1~2 分钟后上线。弹窗内会显示构建状态，完成后可直接打开文章。
6. **草稿**：表单和正文、待上传图片都会自动保存在浏览器本地（localStorage + IndexedDB），刷新 / 关掉页面再回来会自动恢复，不会丢稿。换设备或清除浏览器数据后草稿不可恢复。

> 如果填写的文件名（slug）已存在同名文章，发布会先拦截并二次确认是否覆盖；旧内容可在 Git 提交记录中找回。

### 首次发布：配置 GitHub Token（只需一次）

网页是纯静态站点，要直接提交代码到 GitHub，需要一个只授权给本博客仓库的 Token：

1. 打开 GitHub 的 [Fine-grained personal access token 创建页](https://github.com/settings/personal-access-tokens/new)，Token name 随便填（如 `my-blog-editor`）。
2. **Repository access** 选 `Only select repositories`，只勾选 `My-Blog.github.io`。
3. **Repository permissions** 中把 **Contents** 设为 `Read and write`；可选把 **Actions** 设为 `Read-only`（用于在发布弹窗里查看构建部署进度，不授权也能发布，只是看不到进度条）。
4. 生成并复制 Token（`github_pat_` 开头），在网站「发布设置」里粘贴，点「验证并保存」。
   - 也可以用 [Classic Token（勾选 `public_repo`）](https://github.com/settings/tokens/new?scopes=public_repo&description=My-Blog-Web-Editor)。
   - Token 只保存在当前浏览器的 localStorage 中，仅用于调用 GitHub API 提交文章，不会发给第三方；公共电脑使用后请点「清除 Token」。

### 本地开发模式（`npm run dev`）

本地开发服务器带了一个本地发布接口：`npm run dev` 时点「保存到本地」会**直接写入本机** `posts/<slug>.md` 与 `public/images/<slug>/`，不提交 GitHub、也不需要 Token，方便先本地预览效果。该接口只在开发服务器存在，不会进入线上构建产物；线上站点始终走 GitHub API 提交。

## 手动写一篇文章（仍可用）

1. 在 `posts/` 下新建一个 `.md` 文件，**文件名就是 URL slug**（比如 `hello-world.md` → `/posts/hello-world`）。可以直接复制 `posts/_TEMPLATE.md` 起手。
2. 按下面的格式填 frontmatter 和正文：

    ```markdown
    ---
    title: 文章标题              # 必填
    date: 2026-09-22             # 必填，YYYY-MM-DD
    category: 技术               # 必填，一级分类
    subcategory: 前端            # 可选，二级分类
    tags: [React, Vite]          # 必填，YAML 数组
    excerpt: 一句话摘要          # 可选，不填会自动从正文提取前 100 字
    cover: /images/xxx.jpg       # 可选，封面图（放 public/ 下；留空自动取正文首图/生成主题封面）
    viewCount: 0                 # 可选
    readingTime: 3               # 可选，单位分钟
    ---

    # 正文标题

    这里写标准 Markdown，支持 GFM（表格、任务列表）、代码块语法高亮、图片、引用等。
    ```

3. `git add posts/xxx.md && git commit -m "post: xxx" && git push`。
4. GitHub Actions 会自动构建并发布，1~2 分钟后刷新页面即可看到新文章。

**必填字段**：`title`、`date`、`category`、`tags`。缺任何一个，构建时控制台会打印警告并跳过这篇文章。

**忽略规则**：文件名以 `_` 开头的 md（比如 `_TEMPLATE.md`、`_draft-xxx.md`）不会被发布，可以用来存草稿或模板。

## 在文章里插入图片

把图片放到项目根目录的 `public/images/` 下，然后在 markdown 里写以 `/images/` 开头的路径即可：

```markdown
![一张示意图](/images/hello-world/diagram.png)

<!-- 也可以用 HTML 控制尺寸 -->
<img src="/images/hello-world/photo.jpg" alt="照片" width="600" />
```

frontmatter 里的 `cover` 字段同理：

```yaml
cover: /images/hello-world/cover.jpg
```

**不需要**手动加 `/My-Blog.github.io/` 前缀 —— 构建时 `src/data/posts.ts` 会自动把 `/images/...` 改写成带 Vite `BASE_URL` 的完整路径，本地开发和线上部署都能正确显示。

推荐按文章建子目录组织图片：

```
public/images/
├── hello-world/
│   ├── cover.jpg
│   └── diagram-1.png
├── react-hooks-guide/
│   └── hook-flow.svg
└── avatar.jpg              # 站点级公共图片直接放在根
```

支持 `.jpg` `.jpeg` `.png` `.gif` `.webp` `.svg` `.avif` 等所有浏览器能识别的静态图片格式。单张图建议控制在 500KB 以内，大图可以先用 [squoosh.app](https://squoosh.app) 压一压。

## 本地开发

```bash
npm install       # 首次或依赖变动后执行
npm run dev       # 启动开发服务器 http://localhost:5173/My-Blog.github.io/
npm run build     # 生产构建到 dist/
npm run preview   # 预览构建产物
```

修改 `posts/*.md` 时开发服务器会自动热更新，无需重启。

## 修改站点信息

站名、副标题、作者、社交链接、每页文章数等在 `src/data/config.ts` 里改，改一次全站生效。

## 部署

推送到 `main` 分支后，`.github/workflows/deploy.yml` 会：

1. `npm ci && npm run build`
2. 上传 `dist/` 作为 GitHub Pages 构建产物并部署
3. GitHub Pages 提供访问

无需手动干预。使用网页编辑器发布时，同样只需等待这次自动部署完成（约 1~2 分钟）。

## 技术栈

React 18 · TypeScript · Vite 7 · Tailwind CSS 3 · React Router 6 · React Markdown + remark-gfm + rehype-highlight · js-yaml

## License

MIT
