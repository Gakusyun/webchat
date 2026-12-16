import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import { defineConfig, type Plugin, type UserConfig } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))
const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as {
  version: string
}
const targets = ['chrome105', 'edge105', 'safari16', 'firefox110']

/** 注入版本号并复制许可证到产物，对应原先 HtmlRspackPlugin / CopyRspackPlugin 的行为 */
const appMetaPlugin = (): Plugin => ({
  name: 'app-meta',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { name: 'application-version', content: version },
      injectTo: 'head',
    },
  ],
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'LICENSE',
      source: readFileSync(path.resolve(root, 'LICENSE'), 'utf8'),
    })
  },
})

/** 去掉 KaTeX 样式里 woff/ttf 旧格式的字体声明；目标浏览器都支持 woff2，避免打包冗余字体 */
const katexWoff2OnlyPlugin = (): Plugin => ({
  name: 'katex-woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!id.replace(/\\/g, '/').includes('katex/dist/katex.min.css')) {
      return null
    }
    return {
      code: code.replace(
        /,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/g,
        ''
      ),
      map: null,
    }
  },
})

type ConfigOptions = {
  /** 公开 API 的地址，注入为 __API_ORIGIN__ */
  apiOrigin?: string
  /** 开发服务器配置，支持本地接口代理 */
  server?: UserConfig['server']
}

/** 创建构建配置，支持自定义 API 地址和开发服务器选项 */
export const createConfig = ({
  apiOrigin = 'https://api.deepseek.com',
  server,
}: ConfigOptions = {}): UserConfig => ({
  // 运行时按当前页面地址推导资源路径，file:// 下异步 chunk、字体都按相对位置加载
  base: './',
  plugins: [preact(), katexWoff2OnlyPlugin(), appMetaPlugin()],
  define: { __API_ORIGIN__: JSON.stringify(apiOrigin) },
  server: { port: 8090, ...server },
  preview: { port: 8090 },
  build: {
    target: targets,
    cssTarget: targets,
  },
})

// eslint-disable-next-line import/no-default-export
export default defineConfig(createConfig())
