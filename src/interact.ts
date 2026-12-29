import type MindElixir from './index'
import { DOWN } from './const'
import { rmSubline } from './nodeOperation'
import type { Topic, Wrapper } from './types/dom'
import type { ExpandNodeOptions, MindElixirData, NodeObj } from './types/index'
import { fillParent, getTranslate, setExpand } from './utils/index'

function collectData(instance: MindElixir) {
  return {
    nodeData: instance.isFocusMode ? instance.nodeDataBackup : instance.nodeData,
    arrows: instance.arrows,
    summaries: instance.summaries,
    groups: instance.groups,
    direction: instance.isFocusMode ? (instance.tempDirection ?? instance.direction) : instance.direction,
    theme: instance.theme,
    compact: instance.compact,
    meta: instance.meta,
  }
}

export const scrollIntoView = function (this: MindElixir, el: HTMLElement, forceCenter = false) {
  // scrollIntoView needs to be implemented manually because native scrollIntoView behaves incorrectly after transform
  const container = this.container
  const rect = el.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  const isOutOfView =
    forceCenter ||
    rect.top > containerRect.bottom - 50 ||
    rect.bottom < containerRect.top + 50 ||
    rect.left > containerRect.right - 50 ||
    rect.right < containerRect.left + 50
  if (isOutOfView) {
    // Calculate the offset between container center and element center
    const elCenterX = rect.left + rect.width / 2
    const elCenterY = rect.top + rect.height / 2
    const containerCenterX = containerRect.left + containerRect.width / 2
    const containerCenterY = containerRect.top + containerRect.height / 2
    const offsetX = elCenterX - containerCenterX
    const offsetY = elCenterY - containerCenterY
    // While an inline editor is open, skip the 0.3s transform transition so iOS
    // WebKit's native selection overlay doesn't linger at pre-move coordinates
    // during the animation before being re-synced.
    const isEditing = !!this.nodes.querySelector('#input-box')
    this.move(-offsetX, -offsetY, !isEditing)
  }
}

export const selectNode = function (this: MindElixir, tpc: Topic, isNewNode?: boolean, e?: MouseEvent): void {
  // selectNode clears all selected nodes by default
  this.clearSelection()
  this.scrollIntoView(tpc)
  this.selection?.select(tpc)
  if (isNewNode) {
    this.bus.fire('selectNewNode', tpc.nodeObj)
  }
}

export const selectNodes = function (this: MindElixir, tpcs: Topic[]): void {
  // update currentNodes in selection.ts to keep sync with SelectionArea cache
  this.selection?.select(tpcs)
}

export const unselectNodes = function (this: MindElixir, tpcs: Topic[]) {
  // no selection if editable === false
  this.selection?.deselect(tpcs)
}

export const clearSelection = function (this: MindElixir) {
  this.unselectNodes(this.currentNodes)
  this.unselectSummary()
  this.unselectArrow()
  this.unselectGroup()
}

export const stringifyData = function (data: object) {
  return JSON.stringify(data, (k, v) => {
    if (k === 'parent' && typeof v !== 'string') return undefined
    return v
  })
}

/**
 * @function
 * @instance
 * @name getDataString
 * @description Get all node data as string.
 * @memberof MapInteraction
 * @return {string}
 */
export const getDataString = function (this: MindElixir) {
  const data = collectData(this)
  return stringifyData(data)
}
/**
 * @function
 * @instance
 * @name getData
 * @description Get all node data as object.
 * @memberof MapInteraction
 * @return {Object}
 */
export const getData = function (this: MindElixir) {
  return JSON.parse(this.getDataString()) as MindElixirData
}

/**
 * @function
 * @instance
 * @name enableEdit
 * @memberof MapInteraction
 */
export const enableEdit = function (this: MindElixir) {
  this.editable = true
}

/**
 * @function
 * @instance
 * @name disableEdit
 * @memberof MapInteraction
 */
export const disableEdit = function (this: MindElixir) {
  this.editable = false
}

/**
 * @function
 * @instance
 * @name scale
 * @description Change the scale of the mind map.
 * @memberof MapInteraction
 * @param {number}
 */
export const scale = function (this: MindElixir, scaleVal: number, offset: { x: number; y: number } = { x: 0, y: 0 }) {
  if ((scaleVal < this.scaleMin && scaleVal < this.scaleVal) || (scaleVal > this.scaleMax && scaleVal > this.scaleVal)) return
  const rect = this.container.getBoundingClientRect()
  // refer to /refs/scale-calc.excalidraw for the process
  // remove coordinate system influence and calculate quantities directly
  // cursor xy
  const xc = offset.x ? offset.x - rect.left - rect.width / 2 : 0
  const yc = offset.y ? offset.y - rect.top - rect.height / 2 : 0

  const { dx, dy } = getCenterDefault(this)
  const oldTransform = this.map.style.transform
  const { x: xCurrent, y: yCurrent } = getTranslate(oldTransform) // current offset
  // before xy
  const xb = xCurrent - dx
  const yb = yCurrent - dy

  const oldScale = this.scaleVal
  // Note: cursor needs to be reversed, probably because transform itself is reversed
  const xres = (-xc + xb) * (1 - scaleVal / oldScale)
  const yres = (-yc + yb) * (1 - scaleVal / oldScale)

  this.map.style.transform = `translate3d(${xCurrent - xres}px, ${yCurrent - yres}px, 0) scale(${scaleVal})`
  this.scaleVal = scaleVal
  this.bus.fire('scale', scaleVal)
}

/**
 * Better to use with option `alignment: 'nodes'`.
 */
export const scaleFit = function (this: MindElixir) {
  const heightPercent = this.nodes.offsetHeight / this.container.offsetHeight
  const widthPercent = this.nodes.offsetWidth / this.container.offsetWidth
  const scale = 1 / Math.max(1, Math.max(heightPercent, widthPercent))
  this.scaleVal = scale
  const { dx, dy } = getCenterDefault(this, true)
  this.map.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`
  this.bus.fire('scale', scale)
}

/**
 * Move the map by `dx` and `dy`.
 *
 * Returns whether the map actually moved, so callers (e.g. wheel handler)
 * can let the event bubble when the map is stuck at the edge.
 */
export const move = function (this: MindElixir, dx: number, dy: number, smooth = false): boolean {
  const { map, scaleVal, bus, container, nodes } = this
  if (smooth && map.style.transition === 'transform 0.3s') {
    // Prevent consecutive smooth moves
    return false
  }
  const transform = map.style.transform
  let { x, y } = getTranslate(transform)

  const cRect = container.getBoundingClientRect()
  const nRect = nodes.getBoundingClientRect()

  // Clamp the delta so the nodes' edge never passes the container center,
  // leaving at most half of the viewport blank on any side
  const centerX = (cRect.left + cRect.right) / 2
  const centerY = (cRect.top + cRect.bottom) / 2

  if (dx > 0) {
    dx = Math.min(dx, Math.max(0, centerX - nRect.left))
  } else if (dx < 0) {
    dx = Math.max(dx, Math.min(0, centerX - nRect.right))
  }
  if (dy > 0) {
    dy = Math.min(dy, Math.max(0, centerY - nRect.top))
  } else if (dy < 0) {
    dy = Math.max(dy, Math.min(0, centerY - nRect.bottom))
  }

  if (dx === 0 && dy === 0) return false

  x += dx
  y += dy

  if (smooth) {
    map.style.transition = 'transform 0.3s'
    setTimeout(() => {
      map.style.transition = 'none'
    }, 300)
  }
  map.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scaleVal})`

  bus.fire('move', { dx, dy })
  return true
}

/**
 * 获取默认居中的偏移
 */
const getCenterDefault = (mei: MindElixir, forceAlignNodes = false) => {
  const { container, map, nodes } = mei

  let dx, dy
  // Top-down layout content extends asymmetrically below the root, so centering
  // on the root node would misplace the map. Center the whole content box instead.
  if (mei.alignment === 'nodes' || forceAlignNodes || mei.direction === DOWN) {
    dx = (container.offsetWidth - nodes.offsetWidth) / 2
    dy = (container.offsetHeight - nodes.offsetHeight) / 2
    map.style.transformOrigin = `50% 50%`
  } else {
    const root = map.querySelector('.me-root') as HTMLElement
    const pT = root.offsetTop
    const pL = root.offsetLeft
    const pW = root.offsetWidth
    const pH = root.offsetHeight
    dx = container.offsetWidth / 2 - pL - pW / 2
    dy = container.offsetHeight / 2 - pT - pH / 2
    map.style.transformOrigin = `${pL + pW / 2}px 50%`
  }
  return { dx, dy }
}

/**
 * @function
 * @instance
 * @name toCenter
 * @description Reset position of the map to center.
 * @memberof MapInteraction
 */
export const toCenter = function (this: MindElixir) {
  const { map, container } = this
  const { dx, dy } = getCenterDefault(this)
  container.scrollTop = 0
  container.scrollLeft = 0
  map.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${this.scaleVal})`
}

/**
 * @function
 * @instance
 * @name install
 * @description Install plugin.
 * @memberof MapInteraction
 */
export const install = function (this: MindElixir, plugin: (instance: MindElixir) => void) {
  plugin(this)
}

/**
 * @function
 * @instance
 * @name focusNode
 * @description Enter focus mode, set the target element as root. Focus mode is a
 * history boundary: the undo/redo stack is cleared, because the rendered
 * document changes while `getData()` keeps reporting the whole diagram.
 * @memberof MapInteraction
 * @param {TargetElement} el - Target element return by E('...'), default value: currentTarget.
 */
export const focusNode = function (this: MindElixir, el: Topic) {
  if (!el.nodeObj.parent) return
  this.clearSelection()
  if (this.tempDirection === null) {
    this.tempDirection = this.direction
  }
  if (!this.isFocusMode) {
    this.nodeDataBackup = this.nodeData // help reset focus mode
    this.isFocusMode = true
  }
  this.nodeData = el.nodeObj
  this.initRight()
  // Focus mode swaps the visible document: the map now renders the focused
  // subtree while `getData()` keeps reporting the backup tree (see
  // `collectData`). Entries recorded against the previous view are therefore
  // not replayable, so drop the stack and re-baseline on the focused document.
  this.clearHistory?.()
  this.toCenter()
}
/**
 * @function
 * @instance
 * @name cancelFocus
 * @description Exit focus mode. Restores the pre-focus document and, like
 * `focusNode`, clears the undo/redo stack.
 * @memberof MapInteraction
 */
export const cancelFocus = function (this: MindElixir) {
  this.isFocusMode = false
  if (this.tempDirection !== null) {
    // Capture the focused node BEFORE restoring the full tree: after
    // `refresh()` it lives somewhere in the restored layout and may be far
    // off-screen, so `toCenter()` alone would lose the user's target.
    const focusedNode = this.nodeData
    this.nodeData = this.nodeDataBackup
    this.direction = this.tempDirection
    this.tempDirection = null
    this.refresh()
    // Restoring the full tree is another document swap — same reasoning as
    // `focusNode`: undo must not travel across the focus boundary. Cleared
    // AFTER `refresh()` so the re-baseline snapshot is the restored tree.
    this.clearHistory?.()
    const el = focusedNode?.id ? this.findEle(focusedNode.id) : null
    if (el) this.scrollIntoView(el, true)
    else this.toCenter()
  }
}
/**
 * @function
 * @instance
 * @name initLeft
 * @description Child nodes will distribute on the left side of the root node.
 * @memberof MapInteraction
 */
export const initLeft = function (this: MindElixir) {
  this.direction = 0
  this.refresh()
  this.toCenter()
  this.bus.fire('changeDirection', this.direction)
}
/**
 * @function
 * @instance
 * @name initRight
 * @description Child nodes will distribute on the right side of the root node.
 * @memberof MapInteraction
 */
export const initRight = function (this: MindElixir) {
  this.direction = 1
  this.refresh()
  this.toCenter()
  this.bus.fire('changeDirection', this.direction)
}
/**
 * @function
 * @instance
 * @name initSide
 * @description Child nodes will distribute on both left and right side of the root node.
 * @memberof MapInteraction
 */
export const initSide = function (this: MindElixir) {
  this.direction = 2
  this.refresh()
  this.toCenter()
  this.bus.fire('changeDirection', this.direction)
}

/**
 * @function
 * @instance
 * @name initDown
 * @description Child nodes will distribute below the root node (top-down layout).
 * @memberof MapInteraction
 */
export const initDown = function (this: MindElixir) {
  this.direction = 3
  this.refresh()
  this.toCenter()
  this.bus.fire('changeDirection', this.direction)
}

/** Any node in the subtree that is not explicitly collapsed. */
const hasAnyExpanded = (node: NodeObj): boolean => node.expanded !== false || (node.children ?? []).some(hasAnyExpanded)

/**
 * Would `setExpand` actually move something? Mirrors its walk (level === 0 forces
 * every descendant closed) so batch calls that change nothing record no history.
 */
const wouldExpandChange = (node: NodeObj, target: boolean, level?: number): boolean => {
  if ((node.expanded !== false) !== target) return true
  const children = node.children ?? []
  if (!children.length) return false
  if (level !== undefined && level <= 0) return children.some(hasAnyExpanded)
  const nextLevel = level !== undefined ? level - 1 : undefined
  return children.some(child => wouldExpandChange(child, target, nextLevel))
}

export const expandNode = function (this: MindElixir, el: Topic, isExpand?: boolean, options?: ExpandNodeOptions) {
  const node = el.nodeObj
  // No children — nothing to fold (no expander is rendered either), so there is
  // neither DOM work nor history to record. Guards direct API calls on leaves.
  if (!node.children?.length) return
  const wasExpanded = node.expanded !== false
  const expanded = typeof isExpand === 'boolean' ? isExpand : !wasExpanded
  // Already in the requested state: skip both the DOM work and the history
  // entry, so a stray click cannot record a step that changes nothing.
  if (expanded === wasExpanded) return
  node.expanded = expanded

  // Calculate position before expansion
  const expanderRect = el.getBoundingClientRect()
  const beforePosition = {
    x: expanderRect.left,
    y: expanderRect.top,
  }

  const parent = el.parentNode
  const expander = parent.children[1]!
  expander.expanded = node.expanded
  expander.className = 'me-epd' + (node.expanded ? ' minus' : '')

  rmSubline(el)
  if (node.expanded) {
    const children = this.createChildren(
      node.children!.map(child => {
        const wrapper = this.createWrapper(child)
        return wrapper.grp
      })
    )
    parent.parentNode.appendChild(children)
  } else {
    const children = parent.parentNode.children[1]
    children.remove()
  }

  this.linkDiv(el.closest('.me-main > .me-wrapper') as Wrapper)

  // Calculate position after expansion and compensate for drift
  const afterRect = el.getBoundingClientRect()
  const afterPosition = {
    x: afterRect.left,
    y: afterRect.top,
  }

  // Calculate the drift and move to compensate
  const driftX = beforePosition.x - afterPosition.x
  const driftY = beforePosition.y - afterPosition.y

  this.move(driftX, driftY)

  // `expanded` is part of the node data (`getData()` exports it), so folding is a
  // tracked operation like any other edit and must be undoable. `silent` is for
  // internal callers that already record an operation of their own.
  this.bus.fire('operation', {
    name: expanded ? 'expandNode' : 'collapseNode',
    target: node,
    silent: options?.silent,
  })
}

export const expandNodeAll = function (this: MindElixir, el: Topic, isExpand?: boolean, options?: ExpandNodeOptions) {
  const node = el.nodeObj
  const expanded = isExpand ?? !node.expanded
  // Every level already sits in the requested state — skip both the re-render
  // and the history entry.
  if (!wouldExpandChange(node, expanded)) return
  const beforeRect = el.getBoundingClientRect()
  const beforePosition = {
    x: beforeRect.left,
    y: beforeRect.top,
  }
  setExpand(node, expanded)
  this.refresh()
  const afterRect = this.findEle(node.id).getBoundingClientRect()
  const afterPosition = {
    x: afterRect.left,
    y: afterRect.top,
  }
  const driftX = beforePosition.x - afterPosition.x
  const driftY = beforePosition.y - afterPosition.y

  this.move(driftX, driftY)

  this.bus.fire('operation', {
    name: expanded ? 'expandNode' : 'collapseNode',
    target: node,
    recursive: true,
    silent: options?.silent,
  })
}

/**
 * @function
 * @instance
 * @name refresh
 * @description Refresh the mind map after modifying its data. Only `nodeData`, `arrows`, `summaries`, and `meta` are applied. `direction`, `compact`, and `theme` are intentionally ignored; use the corresponding direction methods, `changeCompact`, or `changeTheme` to update them separately.
 * @memberof MapInteraction
 * @param {TargetElement} data mind elixir data
 */
export const refresh = function (this: MindElixir, data?: MindElixirData) {
  this.clearSelection()
  if (data) {
    data = JSON.parse(JSON.stringify(data)) as MindElixirData // it shouldn't contanimate the original data
    this.nodeData = data.nodeData
    this.arrows = data.arrows || []
    this.summaries = data.summaries || []
    this.groups = data.groups || []
    if (data.meta) {
      this.meta = data.meta
    }
    // A new document replaces whatever focus mode was showing. While focused,
    // `getData()` reports `nodeDataBackup` (see `collectData`), which would
    // still be the pre-refresh tree. `initLeft/Right/Side/Down` call
    // `refresh()` with no data and must keep the focused view intact —
    // `focusNode` renders through `initRight()` right after entering focus.
    this.isFocusMode = false
    this.nodeDataBackup = this.nodeData
    this.bus.fire('refresh')
  }
  fillParent(this.nodeData)
  // create dom element for every node
  this.layout()
  // generate links between nodes
  this.linkDiv()
}
