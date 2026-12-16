import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import fs from 'node:fs'

const projectRoot = path.resolve(__dirname)

// 开发模式（npm run dev）下的本地发布接口：
//   POST <base>__editor/publish
//   body: { slug, markdown, images: [{ name, contentBase64 }], overwrite }
// 直接把文章写到 posts/<slug>.md、图片写到 public/images/<slug>/，
// 这样本地不配置 GitHub Token 也能完整测试「写文章 → 发布」流程。
// 只存在于 dev server，不会进入构建产物，也不影响线上通过 GitHub API 发布。
function localEditorPublishPlugin(): Plugin {
  return {
    name: 'local-editor-publish',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || '').split('?')[0]
        if (req.method !== 'POST' || !urlPath.endsWith('/__editor/publish')) return next()

        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }

        const chunks: Buffer[] = []
        let total = 0
        let aborted = false
        req.on('data', (chunk: Buffer) => {
          if (aborted) return
          total += chunk.length
          if (total > 100 * 1024 * 1024) {
            aborted = true
            send(413, { ok: false, error: '请求体过大（超过 100MB）' })
            req.destroy()
            return
          }
          chunks.push(chunk)
        })
        req.on('end', () => {
          if (aborted) return
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
              slug?: string
              markdown?: string
              images?: Array<{ name?: string; contentBase64?: string }>
              overwrite?: boolean
            }
            const slug = String(payload.slug || '').trim()
            if (
              !slug ||
              /[\\/:*?"<>|]/.test(slug) ||
              slug.startsWith('_') ||
              slug.startsWith('.') ||
              slug.includes('..')
            ) {
              send(400, { ok: false, error: '文件名不合法' })
              return
            }

            const postsDir = path.join(projectRoot, 'posts')
            fs.mkdirSync(postsDir, { recursive: true })
            const markdownPath = path.join(postsDir, `${slug}.md`)
            if (fs.existsSync(markdownPath) && !payload.overwrite) {
              send(409, { ok: false, code: 'EXISTS', error: `已存在同名文章 posts/${slug}.md` })
              return
            }
            fs.writeFileSync(markdownPath, String(payload.markdown || ''), 'utf8')

            const imagesDir = path.join(projectRoot, 'public', 'images', slug)
            const imagePaths: string[] = []
            for (const img of Array.isArray(payload.images) ? payload.images : []) {
              const name = path.basename(String(img.name || ''))
              if (!name || name.startsWith('.')) continue
              fs.mkdirSync(imagesDir, { recursive: true })
              fs.writeFileSync(
                path.join(imagesDir, name),
                Buffer.from(String(img.contentBase64 || ''), 'base64')
              )
              imagePaths.push(`/images/${slug}/${name}`)
            }

            send(200, {
              ok: true,
              slug,
              markdownPath: `posts/${slug}.md`,
              imagePaths,
            })
          } catch (err) {
            send(500, { ok: false, error: err instanceof Error ? err.message : '写入本地文件失败' })
          }
        })
        req.on('error', () => {
          if (!aborted) send(500, { ok: false, error: '读取请求体失败' })
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), localEditorPublishPlugin()],
  base: '/My-Blog.github.io/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
})
