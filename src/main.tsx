import { render } from 'preact'
import { App } from './app/App.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
// 中文字体：聊天正文只用到 400（常规）和 600（加粗/标题）两个字重；包内按 unicode-range 切片，浏览器只下载页面用到的字形分片
import '@fontsource/noto-serif-sc/400.css'
import '@fontsource/noto-serif-sc/600.css'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupTheme()

render(<App />, document.getElementById('root') as HTMLElement)
