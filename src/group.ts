import type MindElixir from './index'
import type { GroupSvg, Topic } from './types/dom'
import type { Uid } from './types/index'
import { deepClone, generateUUID, getObjById, getOffsetLT, setAttributes } from './utils/index'
import { calculatePrecisePosition, createLabel, editSvgText, svgNS } from './utils/svg'

export interface GroupStyle {
  /**
   * Border stroke color of the group frame.
   */
  stroke?: string
  /**
   * Background fill color of the group frame.
   * Defaults to a translucent tint derived from `stroke`.
   */
  fill?: string
  /**
   * Stroke width of the group border.
   */
  strokeWidth?: string | number
  /**
   * Stroke dash array for dashed borders.
   */
  strokeDasharray?: string
  /**
   * Corner radius of the group rectangle.
   */
  borderRadius?: number
  /**
   * Text color of the group title label.
   */
  labelColor?: string
  /**
   * Background color of the group title badge.
   */
  labelBgColor?: string
}

export interface GroupOptions {
  label?: string
  /**
   * When true, each member's entire rendered subtree wrapper is enclosed
   * instead of only the topic element itself.
   * @default false
   */
  includeSubtree?: boolean
  /**
   * Extra padding around the enclosed nodes in pixels.
   */
  padding?: number
  style?: GroupStyle
}

/**
 * A visual frame grouping arbitrary nodes together with a title and color.
 *
 * @public
 */
export interface Group<M = unknown> {
  id: string
  label: string
  /**
   * IDs of the nodes belonging to this group.
   */
  nodeIds: Uid[]
  /**
   * When true, each member's entire rendered subtree wrapper is enclosed
   * instead of only the topic element itself.
   */
  includeSubtree?: boolean
  /**
   * Extra padding around the enclosed nodes in pixels.
   */
  padding?: number
  /**
   * Style properties for the group frame and title.
   */
  style?: GroupStyle
  /**
   * Generic metadata for the group, can be used to store any custom data.
   */
  metadata?: M
}

interface Extent {
  left: number
  top: number
  right: number
  bottom: number
}

const DEFAULT_PADDING = 12
const NESTED_GAP = 10
const TITLE_INSET_X = 10
const TITLE_INSET_Y = 6
const TITLE_NODE_GAP = 6
const DEFAULT_BORDER_RADIUS = 10
const DEFAULT_STROKE_WIDTH = 1.5
const HIGHLIGHT_OFFSET = 2

const getTargetBoxEl = (tpc: Topic, includeSubtree?: boolean): HTMLElement => {
  if (!includeSubtree) return tpc
  const parentEl = tpc.parentElement
  if (parentEl.classList.contains('me-root')) return parentEl
  return parentEl.parentElement
}

const resolveStrokeColor = (group: Group): string => {
  if (group.style?.stroke) return group.style.stroke
  return 'color-mix(in srgb, var(--color) 25%, transparent)'
}

const resolveFillColor = (group: Group): string => {
  if (group.style?.fill) return group.style.fill
  if (group.style?.stroke) {
    return `color-mix(in srgb, ${group.style.stroke} 6%, transparent)`
  }
  return 'color-mix(in srgb, var(--color) 4%, transparent)'
}

const resolveLabelColor = (group: Group): string => {
  if (group.style?.labelColor) return group.style.labelColor
  if (group.style?.stroke) return group.style.stroke
  return 'color-mix(in srgb, var(--color) 65%, transparent)'
}

const isStrictSubset = (inner: Set<string>, outer: Set<string>): boolean => {
  if (inner.size >= outer.size) return false
  for (const id of inner) {
    if (!outer.has(id)) return false
  }
  return true
}

const createGroupSvgElement = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  strokeColor: string,
  fillColor: string,
  style?: GroupStyle
): GroupSvg => {
  const g = document.createElementNS(svgNS, 'g') as GroupSvg
  g.setAttribute('id', 'g-' + id)
  g.setAttribute('class', 'me-group')
  g.dataset.groupid = id

  const radius = style?.borderRadius ?? DEFAULT_BORDER_RADIUS
  const radiusStr = String(radius)
  const strokeWidth = String(style?.strokeWidth ?? DEFAULT_STROKE_WIDTH)

  const rect = document.createElementNS(svgNS, 'rect')
  const rectAttrs: Record<string, string> = {
    x: String(x),
    y: String(y),
    width: String(width),
    height: String(height),
    rx: radiusStr,
    ry: radiusStr,
    fill: fillColor,
    stroke: strokeColor,
    'stroke-width': strokeWidth,
    class: 'me-group-rect',
  }
  if (style?.strokeDasharray) {
    rectAttrs['stroke-dasharray'] = style.strokeDasharray
  }
  setAttributes(rect, rectAttrs)

  // Rounded outer selection ring — replaces CSS outline on <g>, which browsers
  // render as a sharp-cornered rectangle around the SVG bounding box.
  const highlightRadius = String(radius + HIGHLIGHT_OFFSET)
  const highlight = document.createElementNS(svgNS, 'rect')
  setAttributes(highlight, {
    x: String(x - HIGHLIGHT_OFFSET),
    y: String(y - HIGHLIGHT_OFFSET),
    width: String(width + HIGHLIGHT_OFFSET * 2),
    height: String(height + HIGHLIGHT_OFFSET * 2),
    rx: highlightRadius,
    ry: highlightRadius,
    fill: 'none',
    stroke: 'var(--selected)',
    'stroke-width': '2',
    class: 'me-group-highlight',
  })

  // Transparent wider stroke hotzone so clicking the border is easy
  // without blocking pointer events inside the frame.
  const hotzone = document.createElementNS(svgNS, 'rect')
  setAttributes(hotzone, {
    x: String(x),
    y: String(y),
    width: String(width),
    height: String(height),
    rx: radiusStr,
    ry: radiusStr,
    fill: 'none',
    stroke: 'transparent',
    'stroke-width': '15',
    class: 'me-group-hotzone',
  })

  g.appendChild(rect)
  g.appendChild(highlight)
  g.appendChild(hotzone)
  g.rect = rect
  g.highlight = highlight
  g.hotzone = hotzone
  return g
}

const applySelectedVisual = (el: GroupSvg) => {
  el.classList.add('selected')
  el.labelEl?.classList.add('selected')
}

const clearSelectedVisual = (el: GroupSvg | null) => {
  if (!el) return
  el.classList.remove('selected')
  el.labelEl?.classList.remove('selected')
}

export const renderGroup = function (this: MindElixir) {
  const selectedId = this.currentGroup?.groupObj.id ?? null
  clearSelectedVisual(this.currentGroup)

  this.groupSvg.innerHTML = ''
  this.labelContainer.querySelectorAll('.svg-label[data-type="group"]').forEach(el => el.remove())

  if (this.groups.length === 0) {
    this.nodes.insertAdjacentElement('afterbegin', this.groupSvg)
    if (selectedId) this.currentGroup = null
    return
  }

  // Phase 1: measure every group's visible member boxes before mutating the DOM.
  type MeasuredGroup = {
    group: Group
    index: number
    visibleIds: Set<string>
    box: Extent
  }

  const measured: MeasuredGroup[] = []
  for (let i = 0; i < this.groups.length; i++) {
    const group = this.groups[i]
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const visibleIds = new Set<string>()

    for (const id of group.nodeIds) {
      let tpc: Topic
      try {
        tpc = this.findEle(id)
      } catch {
        continue
      }
      const boxEl = getTargetBoxEl(tpc, group.includeSubtree)
      const { offsetLeft, offsetTop } = getOffsetLT(this.nodes, boxEl)
      const w = boxEl.offsetWidth
      const h = boxEl.offsetHeight
      if (w === 0 && h === 0) continue

      visibleIds.add(id)
      if (offsetLeft < minX) minX = offsetLeft
      if (offsetTop < minY) minY = offsetTop
      if (offsetLeft + w > maxX) maxX = offsetLeft + w
      if (offsetTop + h > maxY) maxY = offsetTop + h
    }

    if (visibleIds.size === 0) continue
    measured.push({
      group,
      index: i,
      visibleIds,
      box: { left: minX, top: minY, right: maxX, bottom: maxY },
    })
  }

  // Draw smaller (inner) groups before larger (enclosing) groups so enclosing
  // frames can expand around nested frames and their labels.
  measured.sort((a, b) => a.visibleIds.size - b.visibleIds.size || a.index - b.index)

  const extents = new Map<string, Extent>()
  const drawn: MeasuredGroup[] = []

  // Phase 2: draw frames and labels.
  for (const item of measured) {
    const { group, visibleIds, box } = item
    const pad = group.padding ?? DEFAULT_PADDING
    let contentLeft = box.left
    let contentTop = box.top
    let contentRight = box.right
    let contentBottom = box.bottom

    for (const prev of drawn) {
      if (!isStrictSubset(prev.visibleIds, visibleIds)) continue
      const innerExtent = extents.get(prev.group.id)
      if (!innerExtent) continue
      if (innerExtent.left - NESTED_GAP < contentLeft) contentLeft = innerExtent.left - NESTED_GAP
      if (innerExtent.top - NESTED_GAP < contentTop) contentTop = innerExtent.top - NESTED_GAP
      if (innerExtent.right + NESTED_GAP > contentRight) contentRight = innerExtent.right + NESTED_GAP
      if (innerExtent.bottom + NESTED_GAP > contentBottom) contentBottom = innerExtent.bottom + NESTED_GAP
    }

    const strokeColor = resolveStrokeColor(group)
    const fillColor = resolveFillColor(group)
    const labelColor = resolveLabelColor(group)
    const groupId = 'g-' + group.id

    const left = contentLeft - pad
    const baseRight = contentRight + pad
    const baseWidth = Math.max(0, baseRight - left)

    // Constrain wrappable labels to the frame width so long text wraps inside
    // instead of pushing the right edge outward. Unbreakable content like KaTeX
    // keeps its natural width and expands the frame just enough to enclose it.
    const renderedLabel = this.markdown ? this.markdown(group.label, group) : group.label
    const label = createLabel(renderedLabel, 0, 0, {
      anchor: 'start',
      valign: 'top',
      color: labelColor,
      dataType: 'group',
      svgId: groupId,
      html: !!this.markdown,
    })
    if (group.style?.labelBgColor) {
      label.style.backgroundColor = group.style.labelBgColor
    }
    if (!label.querySelector('.katex')) {
      label.style.maxWidth = `${Math.max(40, baseWidth - TITLE_INSET_X * 2)}px`
    }
    this.labelContainer.appendChild(label)

    const labelW = label.offsetWidth
    const labelH = label.offsetHeight
    const right = Math.max(baseRight, left + TITLE_INSET_X * 2 + labelW)
    const width = Math.max(0, right - left)
    const top = Math.min(contentTop - pad, contentTop - TITLE_NODE_GAP - labelH - TITLE_INSET_Y)
    const bottom = contentBottom + pad

    label.dataset.x = String(left + TITLE_INSET_X)
    label.dataset.y = String(top + TITLE_INSET_Y)
    calculatePrecisePosition(label)

    const height = Math.max(0, bottom - top)
    const g = createGroupSvgElement(group.id, left, top, width, height, strokeColor, fillColor, group.style)

    g.groupObj = group
    g.labelEl = label
    this.groupSvg.appendChild(g)

    extents.set(group.id, { left, top, right, bottom })
    drawn.push(item)
  }

  this.nodes.insertAdjacentElement('afterbegin', this.groupSvg)

  if (selectedId) {
    const fresh = this.groupSvg.querySelector<GroupSvg>(`#g-${CSS.escape(selectedId)}`)
    this.currentGroup = fresh
    if (fresh) applySelectedVisual(fresh)
  }
}

export const createGroup = function (this: MindElixir, nodes?: Topic[], options: GroupOptions = {}) {
  const targetNodes = nodes ?? this.currentNodes
  if (!targetNodes || targetNodes.length === 0) return

  const nodeIds = Array.from(new Set(targetNodes.map(n => n.nodeObj.id)))
  const group: Group = {
    id: generateUUID(),
    label: options.label ?? 'Group',
    nodeIds,
    ...(options.includeSubtree !== undefined ? { includeSubtree: options.includeSubtree } : {}),
    ...(options.padding !== undefined ? { padding: options.padding } : {}),
    ...(options.style ? { style: { ...options.style } } : {}),
  }

  this.groups.push(group)
  this.renderGroup()
  const g = this.groupSvg.querySelector<GroupSvg>(`#g-${CSS.escape(group.id)}`)
  if (g) this.editGroup(g)

  this.bus.fire('operation', {
    name: 'createGroup',
    target: group,
  })
}

export const createGroupFrom = function (this: MindElixir, group: Omit<Group, 'id'>) {
  const newGroup: Group = {
    ...group,
    id: generateUUID(),
    nodeIds: Array.from(new Set(group.nodeIds)),
  }
  this.groups.push(newGroup)
  this.renderGroup()
  this.bus.fire('operation', {
    name: 'createGroup',
    target: newGroup,
  })
}

export const removeGroup = function (this: MindElixir, id?: string) {
  const targetId = id ?? this.currentGroup?.groupObj.id
  if (!targetId) return

  const index = this.groups.findIndex(group => group.id === targetId)
  if (index === -1) return

  const [target] = this.groups.splice(index, 1)
  if (this.currentGroup?.groupObj.id === targetId) {
    this.unselectGroup()
  }
  this.renderGroup()
  this.bus.fire('operation', {
    name: 'removeGroup',
    target,
  })
}

export const selectGroup = function (this: MindElixir, el: GroupSvg) {
  if (this.currentGroup && this.currentGroup !== el) {
    clearSelectedVisual(this.currentGroup)
  }
  this.currentGroup = el
  applySelectedVisual(el)
  this.bus.fire('selectGroup', el.groupObj)
}

export const unselectGroup = function (this: MindElixir) {
  if (!this.currentGroup) return
  clearSelectedVisual(this.currentGroup)
  this.currentGroup = null
  this.bus.fire('unselectGroup')
}

export const editGroup = function (this: MindElixir, el: GroupSvg) {
  if (!el || !el.labelEl) return
  editSvgText(this, el.labelEl, el.groupObj)
}

export const reshapeGroup = function (this: MindElixir, group: Group, patchData: Partial<Group>) {
  const origin = deepClone(group)
  if (origin.style && patchData.style) {
    patchData = {
      ...patchData,
      style: Object.assign({}, origin.style, patchData.style),
    }
  }
  if (patchData.nodeIds) {
    patchData = {
      ...patchData,
      nodeIds: Array.from(new Set(patchData.nodeIds)),
    }
  }
  Object.assign(group, patchData)
  this.renderGroup()
  this.bus.fire('operation', {
    name: 'reshapeGroup',
    target: group,
    origin,
  })
}

export const tidyGroup = function (this: MindElixir) {
  this.groups = this.groups
    .map(group => ({
      ...group,
      nodeIds: group.nodeIds.filter(id => Boolean(getObjById(id, this.nodeData))),
    }))
    .filter(group => group.nodeIds.length > 0)
}
