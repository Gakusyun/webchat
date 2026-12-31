import { domToBlob } from 'modern-screenshot'
import { translate } from '../i18n/index.js'

/** 等待异步内容（字体、代码高亮、Mermaid 图表）就绪的最长时间 */
const READY_TIMEOUT = 8000
const POLL_INTERVAL = 100
/** 默认 3 倍缩放，在高分屏和手机上文字也清晰；超高内容按画布上限逐级降低 */
const TARGET_SCALE = 3
/** 浏览器画布面积与高度上限，超出会导致导出失败或空白 */
const MAX_CANVAS_PIXELS = 16_000_000
const MAX_CANVAS_HEIGHT = 16384

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** 在画布限制内选择尽量高的缩放倍数 */
const getScale = (width: number, height: number) => {
  for (let scale = TARGET_SCALE; scale > 1; scale -= 1) {
    const outputWidth = Math.round(width * scale)
    const outputHeight = Math.round(height * scale)
    if (outputWidth * outputHeight <= MAX_CANVAS_PIXELS && outputHeight <= MAX_CANVAS_HEIGHT) {
      return scale
    }
  }
  return 1
}

/** 卡片里仍在等待异步渲染的内容：高亮语言包未加载完或 Mermaid 图表仍在绘制 */
const hasPendingContent = (node: HTMLElement) => {
  if (node.querySelector('[data-highlight-pending]')) {
    return true
  }
  const loadingText = translate('mermaidLoading')
  return Array.from(node.querySelectorAll('.md-mermaid-status')).some(
    (el) => el.textContent === loadingText
  )
}

/** 等字体与卡片内异步内容就绪，再等一帧让布局稳定 */
const waitUntilReady = async (node: HTMLElement) => {
  if (document.fonts?.ready) {
    await Promise.race([document.fonts.ready, delay(1500)])
  }
  const deadline = Date.now() + READY_TIMEOUT
  while (Date.now() < deadline && hasPendingContent(node)) {
    await delay(POLL_INTERVAL)
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

/** 把 DOM 节点截成高清 PNG；超高内容按画布上限自动降低缩放倍数 */
export const captureElementToPng = async (node: HTMLElement): Promise<Blob> => {
  await waitUntilReady(node)
  const { width, height } = node.getBoundingClientRect()
  return domToBlob(node, {
    scale: getScale(width, height),
    backgroundColor: getComputedStyle(node).backgroundColor,
    timeout: 15000,
    // KaTeX 字体为同源 woff2，嵌入后公式才能在 SVG 图片中正确渲染
    font: { preferredFormat: 'woff2' },
  })
}
