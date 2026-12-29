import type MindElixir from '../index'
import type { Topic } from '../types/dom'
import { encodeHTML, isTopic } from '../utils/index'
import './contextMenu.css'
import type { ArrowOptions } from '../arrow'
import type { LangPack } from '../i18n'
import { en } from '../i18n'

export type ContextMenuOption = {
  focus?: boolean
  link?: boolean
  extend?: {
    name: string
    key?: string
    onclick: (e: MouseEvent) => void
  }[]
  locale?: LangPack
}

export default function (mind: MindElixir, option: true | ContextMenuOption) {
  const defaultOption = {
    focus: true,
    link: true,
    locale: en,
  }
  option = option === true ? defaultOption : Object.assign(defaultOption, option)
  const createTips = (words: string) => {
    const div = document.createElement('div')
    div.innerText = words
    div.className = 'tips'
    return div
  }
  const createLi = (id: string, name: string, keyname: string) => {
    const li = document.createElement('li')
    li.id = id
    li.innerHTML = `<span>${encodeHTML(name)}</span><span ${keyname ? 'class="key"' : ''}>${encodeHTML(keyname)}</span>`
    return li
  }
  const lang = option.locale!
  const add_child = createLi('cm-add_child', lang.addChild, 'Tab')
  const add_parent = createLi('cm-add_parent', lang.addParent, 'Ctrl + Enter')
  const add_sibling = createLi('cm-add_sibling', lang.addSibling, 'Enter')
  const remove_child = createLi('cm-remove_child', lang.removeNode, 'Delete')
  const focus = createLi('cm-fucus', lang.focus, '')
  const unfocus = createLi('cm-unfucus', lang.cancelFocus, '')
  const up = createLi('cm-up', lang.moveUp, 'PgUp')
  const down = createLi('cm-down', lang.moveDown, 'Pgdn')
  const link = createLi('cm-link', lang.link, '')
  const linkBidirectional = createLi('cm-link-bidirectional', lang.linkBidirectional, '')
  const summary = createLi('cm-summary', lang.summary, '')
  const group = createLi('cm-group', lang.group || en.group!, '')

  const menuUl = document.createElement('ul')
  menuUl.className = 'menu-list'
  menuUl.appendChild(add_child)
  menuUl.appendChild(add_parent)
  menuUl.appendChild(add_sibling)
  menuUl.appendChild(remove_child)
  if (option.focus) {
    menuUl.appendChild(focus)
    menuUl.appendChild(unfocus)
  }
  menuUl.appendChild(up)
  menuUl.appendChild(down)
  menuUl.appendChild(summary)
  menuUl.appendChild(group)
  if (option.link) {
    menuUl.appendChild(link)
    menuUl.appendChild(linkBidirectional)
  }
  if (option && option.extend) {
    for (let i = 0; i < option.extend.length; i++) {
      const item = option.extend[i]
      const dom = createLi(item.name, item.name, item.key || '')
      menuUl.appendChild(dom)
      dom.onclick = e => {
        item.onclick(e)
      }
    }
  }
  const menuContainer = document.createElement('div')
  menuContainer.className = 'context-menu'
  menuContainer.appendChild(menuUl)
  menuContainer.hidden = true

  mind.container.append(menuContainer)
  let isRoot = true
  // Helper function to actually render and position context menu.
  const showMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (isTopic(target)) {
      if (target.parentElement!.classList.contains('me-root')) {
        isRoot = true
      } else {
        isRoot = false
      }
      if (isRoot) {
        focus.className = 'disabled'
        up.className = 'disabled'
        down.className = 'disabled'
        add_parent.className = 'disabled'
        add_sibling.className = 'disabled'
        remove_child.className = 'disabled'
      } else {
        focus.className = ''
        up.className = ''
        down.className = ''
        add_parent.className = ''
        add_sibling.className = ''
        remove_child.className = ''
      }
      menuContainer.hidden = false

      menuUl.style.top = ''
      menuUl.style.bottom = ''
      menuUl.style.left = ''
      menuUl.style.right = ''
      const height = menuUl.offsetHeight
      const width = menuUl.offsetWidth
      // for transformed container
      const rect = menuUl.getBoundingClientRect()
      const relativeY = e.clientY - rect.top
      const relativeX = e.clientX - rect.left

      if (height + relativeY > window.innerHeight) {
        menuUl.style.top = ''
        menuUl.style.bottom = '0px'
      } else {
        menuUl.style.bottom = ''
        menuUl.style.top = relativeY + 15 + 'px'
      }

      if (width + relativeX > window.innerWidth) {
        menuUl.style.left = ''
        menuUl.style.right = '0px'
      } else {
        menuUl.style.right = ''
        menuUl.style.left = relativeX + 10 + 'px'
      }
    }
  }

  mind.bus.addListener('showContextMenu', showMenu)

  menuContainer.onclick = e => {
    if (e.target === menuContainer) menuContainer.hidden = true
  }

  add_child.onclick = () => {
    mind.addChild()
    menuContainer.hidden = true
  }
  add_parent.onclick = () => {
    mind.insertParent()
    menuContainer.hidden = true
  }
  add_sibling.onclick = () => {
    if (isRoot) return
    mind.insertSibling('after')
    menuContainer.hidden = true
  }
  remove_child.onclick = () => {
    if (isRoot) return
    mind.removeNodes(mind.currentNodes || [])
    menuContainer.hidden = true
  }
  focus.onclick = () => {
    if (isRoot) return
    mind.focusNode(mind.currentNode as Topic)
    menuContainer.hidden = true
  }
  unfocus.onclick = () => {
    mind.cancelFocus()
    menuContainer.hidden = true
  }
  up.onclick = () => {
    if (isRoot) return
    mind.moveUpNode()
    menuContainer.hidden = true
  }
  down.onclick = () => {
    if (isRoot) return
    mind.moveDownNode()
    menuContainer.hidden = true
  }
  // A pending link waits on a document-level capture click: a valid node click
  // creates the arrow, any other click (blank space, menu, outside the map)
  // cancels it. Triggering "link" again before that must cancel the previous
  // listener, otherwise one click fires both and creates two arrows from
  // stale origins.
  let pendingLink: (() => void) | null = null
  const cancelPendingLink = () => {
    if (!pendingLink) return
    const cleanup = pendingLink
    pendingLink = null
    cleanup()
  }
  const linkFunc = (options?: ArrowOptions) => {
    menuContainer.hidden = true
    cancelPendingLink()
    const from = mind.currentNode as Topic
    const tips = createTips(lang.clickTips)
    mind.container.appendChild(tips)
    const handler = (e: MouseEvent) => {
      pendingLink = null
      document.removeEventListener('click', handler, true)
      tips.remove()
      const target = e.target as HTMLElement
      const parent = target.parentElement
      if (parent && (parent.classList.contains('me-parent') || parent.classList.contains('me-root'))) {
        e.preventDefault()
        mind.createArrow(from, target as Topic, options)
      }
    }
    pendingLink = () => {
      document.removeEventListener('click', handler, true)
      tips.remove()
    }
    document.addEventListener('click', handler, true)
  }
  link.onclick = () => linkFunc()
  linkBidirectional.onclick = () => linkFunc({ bidirectional: true })
  summary.onclick = () => {
    menuContainer.hidden = true
    mind.createSummary()
    mind.unselectNodes(mind.currentNodes)
  }
  group.onclick = () => {
    menuContainer.hidden = true
    mind.createGroup()
    mind.unselectNodes(mind.currentNodes)
  }
  return () => {
    // maybe useful?
    add_child.onclick = null
    add_parent.onclick = null
    add_sibling.onclick = null
    remove_child.onclick = null
    focus.onclick = null
    unfocus.onclick = null
    up.onclick = null
    down.onclick = null
    link.onclick = null
    summary.onclick = null
    group.onclick = null
    menuContainer.onclick = null
    mind.container.oncontextmenu = null
    cancelPendingLink()
  }
}
