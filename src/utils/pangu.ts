import pangu from 'pangu/browser'

/**
 * 盘古之白：在中文与英文、数字、符号之间插入空格。
 * 只处理纯文本；Markdown 由解析层对文本节点调用，避免改到代码、公式与标记语法。
 */
export const spaceText = (text: string) => pangu.spaceText(text)
