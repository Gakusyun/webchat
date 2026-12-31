import { createPortal } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { UserMessage } from '../../services/chat/types.js'
import type { Source } from '../../services/chat/view.js'
import { captureElementToPng } from '../../utils/captureElement.js'
import { spaceText } from '../../utils/pangu.js'
import { Button } from '../base/Button.js'
import {
  IconCopyOutline16,
  IconDownloadOutline16,
  IconLoadingOutline16,
  IconPaperclipOutline16,
  IconShareOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { Markdown } from '../markdown/Markdown.js'
import styles from './ShareImageDialog.module.css'

type GenerationStatus = 'rendering' | 'ready' | 'failed'

const pad = (value: number) => String(value).padStart(2, '0')

const createFileName = () => {
  const now = new Date()
  return [
    'webchat',
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
  ]
    .join('-')
    .concat('.png')
}

/** 卡片左上角的品牌标识：蓝色圆角方块加星芒 */
const BrandMark = () => (
  <svg
    className={styles.brandMark}
    width={24}
    height={24}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <rect width="24" height="24" rx="7" fill="#4D6BFE" />
    <path
      d="M12 4.8C12.9 8.3 13.8 9.2 17.2 10.1C13.8 11 12.9 11.9 12 15.4C11.1 11.9 10.2 11 6.8 10.1C10.2 9.2 11.1 8.3 12 4.8Z"
      fill="#fff"
    />
    <circle cx="16.7" cy="15.6" r="1.5" fill="#fff" fillOpacity="0.85" />
  </svg>
)

/**
 * 截图分享弹窗：离屏渲染提问 + 回答的卡片，生成 PNG 后在弹窗中预览，
 * 支持保存、复制到剪贴板以及系统分享（移动端）。
 */
export const ShareImageDialog = ({
  messageId,
  content,
  sources,
  question,
  onClose,
}: {
  messageId: string
  /** 回答正文 markdown，引用标记会按 sources 渲染成角标 */
  content: string
  sources: Source[]
  /** 触发这条回答的用户提问 */
  question: UserMessage | null
  onClose: () => void
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const cardRef = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<GenerationStatus>('rendering')
  const [image, setImage] = useState<{ url: string; file: File } | null>(null)

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    setStatus('rendering')
    setImage(null)
    const node = cardRef.current
    if (!node) {
      setStatus('failed')
      return
    }
    const fileName = createFileName()
    captureElementToPng(node).then(
      (blob) => {
        if (cancelled) {
          return
        }
        objectUrl = URL.createObjectURL(blob)
        setImage({ url: objectUrl, file: new File([blob], fileName, { type: 'image/png' }) })
        setStatus('ready')
      },
      () => {
        if (!cancelled) {
          setStatus('failed')
        }
      }
    )
    return () => {
      cancelled = true
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [attempt])

  const canCopyImage =
    typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function'
  const canShare =
    image !== null &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function' &&
    navigator.canShare({ files: [image.file] })

  const saveImage = () => {
    if (!image) {
      return
    }
    const link = document.createElement('a')
    link.href = image.url
    link.download = image.file.name
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const copyImage = async () => {
    if (!image) {
      return
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image.file })])
      showToast({ key: 'shareImageCopied' })
    } catch {
      showToast({ key: 'shareImageCopyFailed' })
    }
  }

  const shareImage = async () => {
    if (!image) {
      return
    }
    try {
      await navigator.share({ files: [image.file], title: t('appName') })
    } catch (error) {
      // 用户取消系统分享时不提示
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      showToast({ key: 'shareImageShareFailed' })
    }
  }

  const card = createPortal(
    <div className={styles.cardHost} aria-hidden="true" inert>
      <div ref={cardRef} className={styles.card}>
        <div className={styles.brand}>
          <BrandMark />
          <span className={styles.brandName}>{t('appName')}</span>
        </div>
        {question ? (
          <div className={styles.question}>
            {question.content ? (
              <div className={styles.questionText}>{spaceText(question.content)}</div>
            ) : null}
            {question.files.length > 0 ? (
              <div className={styles.questionFiles}>
                {question.files.map((file) => (
                  <span key={file.id} className={styles.fileChip}>
                    <IconPaperclipOutline16 />
                    <span className={styles.fileName}>{file.name}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className={styles.answer}>
          <Markdown
            content={content}
            loading={false}
            cacheKey={`share-${messageId}`}
            disableLink={false}
            sources={sources}
          />
        </div>
        <div className={styles.cardFooter}>
          <span>{t('contentCaveat')}</span>
          <span className={styles.footerBrand}>{t('appName')}</span>
        </div>
      </div>
    </div>,
    document.body
  )

  return (
    <>
      <Modal
        title={t('shareImage')}
        closable
        className={styles.dialog}
        mainClassName={styles.main}
        onClose={onClose}
        footer={
          status === 'ready' && image ? (
            <div className={styles.actions}>
              {canCopyImage ? (
                <Button variant="outlined" size="m" onClick={() => void copyImage()}>
                  <IconCopyOutline16 />
                  {t('shareImageCopy')}
                </Button>
              ) : null}
              <Button variant="outlined" size="m" onClick={saveImage}>
                <IconDownloadOutline16 />
                {t('shareImageSave')}
              </Button>
              {canShare ? (
                <Button size="m" onClick={() => void shareImage()}>
                  <IconShareOutline16 />
                  {t('shareImageShare')}
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      >
        <div className={styles.previewBox}>
          {status === 'rendering' ? (
            <div className={styles.placeholder}>
              <span className={styles.spinner}>
                <IconLoadingOutline16 />
              </span>
              <span>{t('shareImageGenerating')}</span>
            </div>
          ) : status === 'failed' ? (
            <div className={styles.placeholder}>
              <span>{t('shareImageFailed')}</span>
              <Button variant="outlined" size="s" onClick={() => setAttempt((value) => value + 1)}>
                {t('retry')}
              </Button>
            </div>
          ) : image ? (
            <img className={styles.preview} src={image.url} alt={t('shareImage')} />
          ) : null}
        </div>
        {status === 'ready' && isMobile ? (
          <div className={styles.hint}>{t('shareImageLongPressHint')}</div>
        ) : null}
      </Modal>
      {card}
    </>
  )
}
