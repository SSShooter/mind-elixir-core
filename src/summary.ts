import type MindElixir from './index'
import type { SummarySvg, Topic } from '.'
import { DirectionClass, type NodeObj } from './types/index'
import { generateUUID, getOffsetLT, setAttributes } from './utils'
import { directionOf } from './utils/dom'
import { createLabel, editSvgText, svgNS } from './utils/svg'
import { calculatePrecisePosition } from './utils/svg'

export interface SummaryStyle {
  /**
   * stroke color of the summary
   */
  stroke?: string
  /**
   * color of the summary label
   */
  labelColor?: string
}

export interface SummaryOptions {
  style?: SummaryStyle
}

/**
 * @public
 */
export interface Summary {
  id: string
  label: string
  /**
   * parent node id of the summary
   */
  parent: string
  /**
   * start index of the summary
   */
  start: number
  /**
   * end index of the summary
   */
  end: number
  /**
   * style of the summary
   */
  style?: SummaryStyle
}

const calcRange = function (nodes: Topic[]) {
  // Returns `null` when the selection has no summarizable range: nothing
  // selected, a root node, or nodes whose closest common parent IS the root
  // (summaries live inside one main topic). The caller decides what to do —
  // these used to be `throw`s, and every caller is a UI action, so the error
  // only ever surfaced as an uncaught console error.
  if (nodes.length === 0) return null
  if (nodes.length === 1) {
    const obj = nodes[0].nodeObj
    const parent = nodes[0].nodeObj.parent
    if (!parent) return null
    const i = parent.children!.findIndex(child => obj === child)
    return {
      parent: parent.id,
      start: i,
      end: i,
    }
  }
  let maxLen = 0
  const parentChains = nodes.map(item => {
    let node = item.nodeObj
    const parentChain = []
    while (node.parent) {
      const parent = node.parent
      const siblings = parent.children
      const index = siblings?.indexOf(node)
      node = parent
      parentChain.unshift({ node, index })
    }
    if (parentChain.length > maxLen) maxLen = parentChain.length
    return parentChain
  })
  let index = 0
  // find minimum common parent
  findMcp: for (; index < maxLen; index++) {
    const base = parentChains[0][index]?.node
    for (let i = 1; i < parentChains.length; i++) {
      const parentChain = parentChains[i]
      if (parentChain[index]?.node !== base) {
        break findMcp
      }
    }
  }
  if (!index) return null
  const range = parentChains.map(chain => chain[index - 1].index as number).sort((a, b) => a - b)
  const min = range[0] || 0
  const max = range[range.length - 1] || 0
  const parent = parentChains[0][index - 1].node
  if (!parent.parent) return null

  return {
    parent: parent.id,
    start: min,
    end: max,
  }
}

const creatGroup = function (id: string) {
  const group = document.createElementNS(svgNS, 'g') as SummarySvg
  group.setAttribute('id', id)
  return group
}

const createPath = function (d: string, color?: string) {
  const path = document.createElementNS(svgNS, 'path')
  setAttributes(path, {
    d,
    stroke: color || '#666',
    fill: 'none',
    'stroke-linecap': 'round',
    'stroke-width': '2',
  })
  return path
}

const getWrapper = (tpc: Topic) => tpc.parentElement.parentElement

/**
 * Space between an enclosing summary's bracket and the bracket/label of the
 * summaries it encloses.
 */
const GAP = 12

/**
 * Vertical offset from the bottom of the nodes to the summary bracket.
 */
const BRACKET_OFFSET = 28

/**
 * Gap between the bracket stem and the top of its label in the
 * top-down layout, giving multi-line labels room to breathe.
 */
const DOWN_LABEL_GAP = 8

/**
 * Rebuild the nesting relationship between summaries with a single traversal
 * of the tree. Returns the summaries ordered so that every summary comes
 * after the ones it encloses, plus the summaries each one directly encloses.
 */
const buildNesting = function (root: NodeObj, summaries: Summary[]) {
  if (summaries.length === 0) return { order: [] as Summary[], contained: new Map<string, Summary[]>() }
  const byParent = new Map<string, Summary[]>()
  for (const summary of summaries) {
    const list = byParent.get(summary.parent)
    if (list) list.push(summary)
    else byParent.set(summary.parent, [summary])
  }
  const nodeById = new Map<string, NodeObj>()
  const indexInParent = new Map<NodeObj, number>()
  const order: Summary[] = []
  const visit = (node: NodeObj) => {
    nodeById.set(node.id, node)
    const children = node.children
    if (children) {
      for (let i = 0; i < children.length; i++) {
        indexInParent.set(children[i], i)
        visit(children[i])
      }
    }
    const list = byParent.get(node.id)
    if (list) {
      // inner ranges first so enclosing summaries are drawn after their inner ones
      list.sort((a, b) => b.start - a.start || a.end - b.end)
      order.push(...list)
    }
  }
  visit(root)
  const isContained = (x: Summary, s: Summary) => {
    const sParent = nodeById.get(s.parent)
    if (!sParent) return false
    let node = nodeById.get(x.parent)
    while (node) {
      if (node === sParent) return x.start >= s.start && x.end <= s.end
      if (node.parent === sParent) {
        const index = indexInParent.get(node)
        return index !== undefined && index >= s.start && index <= s.end
      }
      node = node.parent
    }
    return false
  }
  const contained = new Map<string, Summary[]>()
  const processed: Summary[] = []
  for (const summary of order) {
    const inner: Summary[] = []
    for (const previous of processed) {
      if (isContained(previous, summary)) inner.push(previous)
    }
    contained.set(summary.id, inner)
    processed.push(summary)
  }
  return { order, contained }
}

/**
 * Remove a summary from the data and the DOM without firing any event.
 * Used by the render phase, which must not produce undo history.
 */
const detachSummary = function (mei: MindElixir, id: string) {
  const index = mei.summaries.findIndex(summary => summary.id === id)
  if (index === -1) return false
  mei.summaries.splice(index, 1)
  mei.nodes.querySelector('#s-' + id)?.remove()
  mei.nodes.querySelector('#label-s-' + id)?.remove()
  return true
}

const getDirection = function (mei: MindElixir, { parent, start }: Summary) {
  const parentEl = mei.findEle(parent)
  const parentObj = parentEl.nodeObj
  let side: DirectionClass
  if (parentObj.parent) {
    side = directionOf(parentEl.closest('.me-main')!)
  } else {
    side = directionOf(mei.findEle(parentObj.children![start].id).closest('.me-main')!)
  }
  return side
}

interface Extent {
  top: number
  right: number
  bottom: number
  left: number
}

const drawSummary = function (mei: MindElixir, summary: Summary, inner: Summary[] = [], extents?: Map<string, Extent>) {
  const { id, label: summaryText, parent, start, end, style } = summary
  const { nodes, theme, summarySvg } = mei
  const parentEl = mei.findEle(parent)
  const parentObj = parentEl.nodeObj
  const side = getDirection(mei, summary)
  let left = Infinity
  let right = 0
  let startTop = 0
  let endBottom = 0
  let maxBottom = 0
  let startLeft = Infinity
  let endRight = 0
  for (let i = start; i <= end; i++) {
    const child = parentObj.children?.[i]
    if (!child) {
      // the range is stale, let the caller decide when to clean it up
      console.warn('Child not found')
      return null
    }
    const wrapper = getWrapper(mei.findEle(child.id))
    const { offsetLeft, offsetTop } = getOffsetLT(nodes, wrapper)
    const offset = start === end ? 10 : 20
    if (i === start) startTop = offsetTop + offset
    if (i === end) endBottom = offsetTop + wrapper.offsetHeight - offset
    if (i === start) startLeft = offsetLeft + offset
    if (i === end) endRight = offsetLeft + wrapper.offsetWidth - offset
    if (offsetTop + wrapper.offsetHeight > maxBottom) maxBottom = offsetTop + wrapper.offsetHeight
    if (offsetLeft < left) left = offsetLeft
    if (wrapper.offsetWidth + offsetLeft > right) right = wrapper.offsetWidth + offsetLeft
  }
  // shift the bracket outward so it doesn't overlap the summaries it encloses
  // the curve of the bracket extends 10px from the bracket line towards the nodes
  let push = 0
  if (inner.length > 0 && extents) {
    if (side === DirectionClass.DOWN) {
      let innerBottom = -Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.bottom > innerBottom) innerBottom = e.bottom
      }
      if (innerBottom !== -Infinity) push = Math.max(0, innerBottom - maxBottom + GAP)
    } else if (side === DirectionClass.LHS) {
      let innerLeft = Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.left < innerLeft) innerLeft = e.left
      }
      if (innerLeft !== Infinity) push = Math.max(0, left + 10 - innerLeft + GAP)
    } else {
      let innerRight = -Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.right > innerRight) innerRight = e.right
      }
      if (innerRight !== -Infinity) push = Math.max(0, innerRight - right + 10 + GAP)
    }
  }
  let path
  let text
  const strokeColor = style?.stroke || theme.cssVar['--color']
  const labelColor = style?.labelColor || theme.cssVar['--color']
  const groupId = 's-' + id
  // Render label with markdown if available
  const renderedLabel = mei.markdown ? mei.markdown(summaryText, summary) : summaryText
  if (side === DirectionClass.DOWN) {
    // top-down layout: horizontal bracket below the sibling group
    const y = maxBottom + BRACKET_OFFSET + push
    const mid = (startLeft + endRight) / 2
    path = createPath(`M ${startLeft} ${y - 10} c 0 5 5 10 10 10 L ${endRight - 10} ${y} c 5 0 10 -5 10 -10 M ${mid} ${y} v 10`, strokeColor)
    // top-align the label at the stem end so multi-line labels grow downwards
    // instead of covering the bracket
    text = createLabel(renderedLabel, mid, y + 10 + DOWN_LABEL_GAP, {
      anchor: 'middle',
      valign: 'top',
      color: labelColor,
      dataType: 'summary',
      svgId: groupId,
      html: !!mei.markdown,
    })
  } else {
    const offset = !parentObj.parent ? 0 : 10
    const top = startTop + offset
    const bottom = endBottom + offset
    const md = (top + bottom) / 2
    if (side === DirectionClass.LHS) {
      path = createPath(
        `M ${left + 10 - push} ${top} c -5 0 -10 5 -10 10 L ${left - push} ${bottom - 10} c 0 5 5 10 10 10 M ${left - push} ${md} h -10`,
        strokeColor
      )
      text = createLabel(renderedLabel, left - 20 - push, md, {
        anchor: 'end',
        color: labelColor,
        dataType: 'summary',
        svgId: groupId,
        html: !!mei.markdown,
      })
    } else {
      path = createPath(
        `M ${right - 10 + push} ${top} c 5 0 10 5 10 10 L ${right + push} ${bottom - 10} c 0 5 -5 10 -10 10 M ${right + push} ${md} h 10`,
        strokeColor
      )
      text = createLabel(renderedLabel, right + 20 + push, md, {
        anchor: 'start',
        color: labelColor,
        dataType: 'summary',
        svgId: groupId,
        html: !!mei.markdown,
      })
    }
  }
  const group = creatGroup(groupId)
  group.appendChild(path)
  // Add label to the label container instead of SVG group
  mei.labelContainer.appendChild(text)
  calculatePrecisePosition(text)
  group.summaryObj = summary
  group.labelEl = text // Store reference to label element
  summarySvg.appendChild(group)
  // record the visual extent (bracket + label) for enclosing summaries
  const labelW = text.offsetWidth
  const labelH = text.offsetHeight
  let extent: Extent
  if (side === DirectionClass.DOWN) {
    const y = maxBottom + BRACKET_OFFSET + push
    const mid = (startLeft + endRight) / 2
    extent = {
      top: y - 10,
      bottom: y + 10 + DOWN_LABEL_GAP + labelH,
      left: Math.min(startLeft, mid - labelW / 2),
      right: Math.max(endRight, mid + labelW / 2),
    }
  } else if (side === DirectionClass.LHS) {
    const offset = !parentObj.parent ? 0 : 10
    const md = (startTop + offset + endBottom + offset) / 2
    extent = {
      left: left - 20 - push - labelW,
      right: left - push + 10,
      top: Math.min(startTop + offset, md - labelH / 2),
      bottom: Math.max(endBottom + offset, md + labelH / 2),
    }
  } else {
    const offset = !parentObj.parent ? 0 : 10
    const md = (startTop + offset + endBottom + offset) / 2
    extent = {
      left: right + push - 10,
      right: right + 20 + push + labelW,
      top: Math.min(startTop + offset, md - labelH / 2),
      bottom: Math.max(endBottom + offset, md + labelH / 2),
    }
  }
  extents?.set(id, extent)
  return group
}

export const createSummary = function (this: MindElixir, options: SummaryOptions = {}) {
  const { currentNodes: nodes, summaries, bus } = this
  // `currentNodes` is `[]` (not null) when nothing is selected, so the range —
  // not the array — decides whether there is anything to summarize.
  const range = calcRange(nodes)
  if (!range) return
  const { parent, start, end } = range
  const summary = { id: generateUUID(), parent, start, end, label: 'summary', style: options.style }
  summaries.push(summary)
  // full re-render so enclosing summaries make room for the new one
  this.renderSummary()
  const g = this.nodes.querySelector('#s-' + summary.id) as SummarySvg | null
  if (g) this.editSummary(g)
  bus.fire('operation', {
    name: 'createSummary',
    target: summary,
  })
}

export const createSummaryFrom = function (this: MindElixir, summary: Omit<Summary, 'id'>) {
  // now I know the goodness of overloading
  const id = generateUUID()
  const newSummary = { ...summary, id }
  this.summaries.push(newSummary)
  this.renderSummary()
  this.bus.fire('operation', {
    name: 'createSummary',
    target: newSummary,
  })
}

export const removeSummary = function (this: MindElixir, id: string) {
  const target = this.summaries.find(summary => summary.id === id)
  if (!target || !detachSummary(this, id)) return
  // clear stale selection so a following Delete/F2 won't act on the removed summary
  if (this.currentSummary?.summaryObj.id === id) this.unselectSummary()
  // re-render so enclosing summaries pull their brackets/labels back inward
  // after the removed summary no longer occupies space (nested summary case)
  this.renderSummary()
  this.bus.fire('operation', {
    name: 'removeSummary',
    target,
  })
}

export const selectSummary = function (this: MindElixir, el: SummarySvg) {
  const label = el.labelEl
  if (label) {
    label.classList.add('selected')
  }
  this.currentSummary = el
  this.bus.fire('selectSummary', el.summaryObj)
}

export const unselectSummary = function (this: MindElixir) {
  this.currentSummary?.labelEl?.classList.remove('selected')
  this.currentSummary = null
  this.bus.fire('unselectSummary')
}

export const renderSummary = function (this: MindElixir) {
  this.summarySvg.innerHTML = ''
  // remove stale summary labels, keep arrow labels intact
  this.labelContainer.querySelectorAll('.svg-label[data-type="summary"]').forEach(el => el.remove())
  if (this.summaries.length === 0) {
    this.nodes.insertAdjacentElement('beforeend', this.summarySvg)
    return
  }
  const staleIds: string[] = []
  const { order, contained } = buildNesting(this.nodeData, this.summaries)
  const extents = new Map<string, Extent>()
  // draw innermost summaries first so enclosing ones can account for their extents
  for (const summary of order) {
    try {
      const g = drawSummary(this, summary, contained.get(summary.id) || [], extents)
      if (g === null) staleIds.push(summary.id)
    } catch (e) {
      // a collapsed node can't be measured; keep the summary in the data
      console.warn('Node may not be expanded')
    }
  }
  // clean up after the iteration, mutating `summaries` inside it would skip summaries
  staleIds.forEach(id => detachSummary(this, id))
  this.nodes.insertAdjacentElement('beforeend', this.summarySvg)
}

export const editSummary = function (this: MindElixir, el: SummarySvg) {
  if (!el) return
  if (!el.labelEl) return
  editSvgText(this, el.labelEl, el.summaryObj)
}
