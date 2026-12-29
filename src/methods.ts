import type MindElixir from './index'
import type { MindElixirData } from './index'
import linkDiv from './linkDiv'
import contextMenu from './plugin/contextMenu'
import diffRefresh from './plugin/diffRefresh'
import keypressInit from './plugin/keypress'
import nodeDraggable from './plugin/nodeDraggable'
import operationHistory from './plugin/operationHistory'
import toolBar from './plugin/toolBar'
import selection from './plugin/selection'
import { editTopic, createWrapper, createParent, createChildren, createTopic, findEle } from './utils/dom'
import { getObjById, generateNewObj, fillParent } from './utils/index'
import { layout } from './utils/layout'
import { changeTheme, changeCompact } from './utils/theme'
import * as interact from './interact'
import * as nodeOperation from './nodeOperation'
import * as arrow from './arrow'
import * as group from './group'
import * as summary from './summary'

export type OperationMap = typeof nodeOperation
export type Operations = keyof OperationMap
type NodeOperation = {
  [K in Operations]: ReturnType<typeof beforeHook<K>>
}

function beforeHook<T extends Operations>(
  fn: OperationMap[T],
  fnName: T
): (this: MindElixir, ...args: Parameters<OperationMap[T]>) => Promise<Awaited<ReturnType<OperationMap[T]>> | undefined> {
  return async function (this: MindElixir, ...args: Parameters<OperationMap[T]>) {
    const hook = this.before[fnName]
    if (hook) {
      const res = await hook.apply(this, args)
      // a falsy hook result cancels the operation; `undefined` tells the
      // caller the method never ran (vs. a `false` the method itself returned)
      if (!res) return undefined
    }
    return (fn as any).apply(this, args)
  }
}

const operations = Object.keys(nodeOperation) as Array<Operations>
const nodeOperationHooked = {} as NodeOperation
if (import.meta.env.MODE !== 'lite') {
  for (let i = 0; i < operations.length; i++) {
    const operation = operations[i]
    // `as any`: indexing the mapped type with the union key yields an
    // intersection of every method's signature, which no single hooked
    // function satisfies — each entry really does match its own key
    nodeOperationHooked[operation] = beforeHook(nodeOperation[operation], operation) as any
  }
}

export type MindElixirMethods = typeof methods

/**
 * Methods that mind-elixir instance can use
 *
 * @public
 */
const methods = {
  getObjById,
  generateNewObj,
  layout,
  linkDiv,
  editTopic,
  createWrapper,
  createParent,
  createChildren,
  createTopic,
  findEle,
  changeTheme,
  changeCompact,
  ...interact,
  ...(nodeOperationHooked as NodeOperation),
  ...arrow,
  ...summary,
  ...group,
  async init(this: MindElixir, data: MindElixirData) {
    if (this.pluginsInitialized) return

    data = JSON.parse(JSON.stringify(data))
    if (!data || !data.nodeData) return new Error('MindElixir: `data` is required')
    if (data.direction !== undefined) {
      this.direction = data.direction
    }
    if (data.compact !== undefined) {
      this.compact = data.compact
    }
    this.changeTheme(data.theme || this.theme, false)
    if (data.meta) {
      this.meta = data.meta
    }
    this.nodeData = data.nodeData
    fillParent(this.nodeData)
    this.arrows = data.arrows || []
    this.summaries = data.summaries || []
    this.groups = data.groups || []
    this.tidyArrow()
    this.tidyGroup()
    this.container.style.opacity = '0'
    this.layout()
    // Set the flag *before* the first await: everything above is synchronous,
    // so a concurrent init() can only interleave at `document.fonts.ready`.
    // Flipping it here prevents a second call from re-running plugin setup
    // (duplicate copy/cut/paste listeners, a leaked duplicate history stack).
    this.pluginsInitialized = true
    await document.fonts.ready
    // `destroy()` may have run while we were waiting (StrictMode double-invoke,
    // fast mount/unmount). It nulls `container` and the DOM infrastructure, so
    // bail out instead of throwing an unhandled rejection.
    if (!this.container) return
    this.linkDiv()
    this.toCenter()
    this.container.style.opacity = ''

    if (this.toolBar) {
      this.disposable.push(toolBar(this))
    }
    if (import.meta.env.MODE !== 'lite') {
      this.keypress && keypressInit(this, this.keypress)

      selection(this)
      this.disposable.push(nodeDraggable(this))
      if (this.contextMenu) {
        this.disposable.push(contextMenu(this, this.contextMenu))
      }
      // Must come before `operationHistory`: `restore()` uses `mei.diffRefresh`
      // when it is available, and reads it at call time.
      diffRefresh(this)
      this.allowUndo && this.disposable.push(operationHistory(this))
    }
  },
  destroy(this: Partial<MindElixir>) {
    // A destroyed instance is not reusable: its DOM infrastructure is cleared
    // below, so a later init() must not attempt to initialize it again.
    this.pluginsInitialized = true
    const disposables = this.disposable || []
    this.disposable = []
    disposables.forEach(fn => fn())
    // The link controllers keep pointer listeners on the map; they are only
    // torn down by `hideLinkController`, which never runs on this path.
    this.helper1?.destroy?.()
    this.helper2?.destroy?.()
    if (this.el) this.el.innerHTML = ''
    this.el = undefined
    this.nodeData = undefined
    this.arrows = undefined
    this.summaries = undefined
    this.groups = undefined
    this.currentArrow = undefined
    this.currentNodes = undefined
    this.currentSummary = undefined
    this.currentGroup = undefined
    this.theme = undefined
    this.direction = undefined
    this.bus = undefined
    this.container = undefined
    this.map = undefined
    this.lines = undefined
    this.linkController = undefined
    this.arrowSvg = undefined
    this.P2 = undefined
    this.P3 = undefined
    this.line1 = undefined
    this.line2 = undefined
    this.nodes = undefined
    this.root = undefined
    this.summarySvg = undefined
    this.groupSvg = undefined
    this.labelContainer = undefined
    // Everything below holds onto the diagram itself or the whole instance, so
    // leaving any of them behind keeps detached DOM and full data trees alive.
    this.dragged = null
    this.nodeDataBackup = undefined
    this.meta = undefined
    this.panHelper = undefined
    this.helper1 = undefined
    this.helper2 = undefined
    this.historyStack = undefined
    this.selection?.destroy()
    this.selection = undefined
  },
  /**
   * @public
   * @param {boolean} enable
   */
  enableMobileMultiSelect(this: MindElixir, enable: boolean) {
    this.mobileMultiSelect = enable
  },
}

export default methods
