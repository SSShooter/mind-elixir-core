import './index.css'
import './markdown.css'
import { LEFT, RIGHT, SIDE, DOWN, DARK_THEME, THEME } from './const'
import { generateUUID } from './utils/index'
import initMouseEvent from './mouse'
import { createBus } from './utils/pubsub'
import { findEle } from './utils/dom'
import { createLinkSvg, createLine } from './utils/svg'
import type {
  MindElixirData,
  MindElixirMethods,
  Options,
  Theme,
  ThemeCssVar,
  NodeObj,
  NodeObjExport,
  Alignment,
  KeypressOptions,
  Before,
  ExpandNodeOptions,
} from './types/index'
import type { Topic, ArrowSvg, SummarySvg, GroupSvg, Wrapper, Parent, Children } from './types/dom'
import type { Arrow, ArrowOptions } from './arrow'
import type { Group, GroupOptions, GroupStyle } from './group'
import type { Summary, SummaryOptions } from './summary'
import type { ContextMenuOption } from './plugin/contextMenu'
import type { MainLineParams, SubLineParams } from './utils/generateBranch'
import type { LinkPanHelperInstance } from './utils/LinkPanHelper'
import type { EventMap, Operation } from './utils/pubsub'
import type SelectionArea from './viselect/src'
import methods from './methods'
import { sub, main } from './utils/generateBranch'
import { version } from '../package.json'
import { createPanHelper } from './utils/panHelper'
import type { HistoryStack } from './utils/historyStack'

// TODO show up animation

type ResolvedTheme<M> = Omit<Theme<M>, 'cssVar'> & { cssVar: ThemeCssVar }

// Resolved constructor input that lives on the instance (the four excluded
// members are refined on the class below).
type ResolvedOptions<M> = Omit<Required<Options<M>>, 'el' | 'theme' | 'markdown' | 'imageProxy'>

// The class is the single canonical owner of the instance shape. Instead of a
// same-name `interface MindElixir` declaration merge (which produces a second
// API item that collides onto the same API Documenter page and hides the class
// members), the resolved options and the prototype-mixed methods are declared
// directly on the class. `Object.assign` attaches the implementations at
// runtime, and the `_Assert*` guards below keep these declarations exhaustive.
class MindElixir<M = any> {
  static readonly LEFT = LEFT
  static readonly RIGHT = RIGHT
  static readonly SIDE = SIDE
  static readonly DOWN = DOWN

  static readonly THEME = THEME
  static readonly DARK_THEME = DARK_THEME

  /**
   * @memberof MindElixir
   * @static
   */
  static version = version

  /**
   * @function
   * @memberof MindElixir
   * @static
   * @name E
   * @param {string} id Node id.
   * @return {TargetElement} Target element.
   * @example
   * E('bd4313fbac40284b')
   */
  static E = findEle

  /**
   * @function new
   * @memberof MindElixir
   * @static
   * @param {String} topic root topic
   */
  static new = <M = unknown>(topic: string): MindElixirData<M> => ({
    nodeData: {
      id: generateUUID(),
      topic: topic || 'new topic',
      children: [],
    },
  })

  // Options refined/overridden on the instance. The remaining resolved options
  // are contributed by the merged `interface MindElixir extends Options` below.
  declare el: HTMLElement
  declare theme: ResolvedTheme<M>
  declare markdown?: (markdown: string, obj: NodeObj<M> | Arrow<M> | Summary | Group<M>) => string
  declare imageProxy?: (url: string) => string

  // Runtime state
  declare disposable: Array<() => void>
  declare dragged: Topic<M>[] | null // currently dragged nodes
  declare spacePressed: boolean // space key pressed state
  declare isFocusMode: boolean
  declare nodeDataBackup: NodeObj<M>
  declare nodeData: NodeObj<M>
  declare arrows: Arrow<M>[]
  declare summaries: Summary[]
  declare groups: Group<M>[]
  declare currentNodes: Topic<M>[]
  declare currentSummary: SummarySvg | null
  declare currentArrow: ArrowSvg | null
  declare currentGroup: GroupSvg | null
  declare scaleVal: number
  declare tempDirection: 0 | 1 | 2 | 3 | null
  declare meta?: Record<string, any>

  // DOM infrastructure
  declare container: HTMLElement
  declare map: HTMLElement
  declare root: HTMLElement
  declare nodes: HTMLElement
  declare lines: SVGElement
  declare summarySvg: SVGElement
  declare groupSvg: SVGElement
  declare linkController: SVGElement
  declare labelContainer: HTMLElement // Container for SVG labels
  declare P2: HTMLElement
  declare P3: HTMLElement
  declare line1: SVGElement
  declare line2: SVGElement
  declare arrowSvg: SVGElement
  /**
   * @internal
   */
  declare helper1?: LinkPanHelperInstance
  /**
   * @internal
   */
  declare helper2?: LinkPanHelperInstance

  // Services, history and selection (attached during init / by plugins)
  /**
   * @internal
   */
  declare pluginsInitialized: boolean
  declare bus: ReturnType<typeof createBus<EventMap>>
  /**
   * Shared undo/redo journal, created by the operation-history plugin during
   * `init` (when `allowUndo` is enabled). Pass it to another document — e.g.
   * an Outliner — so both interleave on ONE undo/redo timeline. Available
   * after `init` resolves.
   */
  declare historyStack?: HistoryStack
  declare undo: () => void
  declare redo: () => void
  /**
   * Reset the undo/redo stack and update the internal baseline snapshot to the
   * current diagram state. Call this after loading new data into an existing
   * instance (e.g. after `refresh()`) to prevent users from undoing back into
   * a previously loaded diagram.
   *
   * Also called automatically by `focusNode` / `cancelFocus`: focus mode swaps
   * the rendered document, so history from before the switch is not replayable.
   *
   * Only available when `allowUndo` is `true` (the default).
   */
  declare clearHistory?: () => void
  /**
   * Install a document like {@link refresh} does, but apply only the difference
   * — unchanged nodes keep their element, listeners and measured size, and the
   * map is never re-laid-out from scratch. Installed by default; returns `false`
   * (after falling back to `refresh`) for changes that cannot be expressed
   * locally. See `plugin/diffRefresh`.
   *
   * `refresh` itself is untouched — this is an additional entry point beside it,
   * aimed at undo/redo and progressive (streaming) output.
   */
  declare diffRefresh: (data: MindElixirData<M>) => boolean
  declare selection: SelectionArea
  declare panHelper: ReturnType<typeof createPanHelper>
  declare ptState?: number

  // #region GENERATED members — do not edit by hand; run `npm run gen:members`.
  // Resolved constructor options (defaults are applied in the constructor).
  declare direction: 0 | 1 | 2 | 3
  declare rtl: boolean
  declare editable: boolean
  declare contextMenu: boolean | ContextMenuOption
  declare toolBar: boolean
  declare keypress: boolean | KeypressOptions
  declare mouseSelectionButton: 0 | 2
  declare before: Before
  declare newTopicName: string
  declare allowUndo: boolean
  declare overflowHidden: boolean
  declare compact: boolean
  declare generateMainBranch: (this: MindElixir<M>, params: MainLineParams) => string
  declare generateSubBranch: (this: MindElixir<M>, params: SubLineParams) => string
  declare selectionContainer: string | HTMLElement
  declare alignment: Alignment
  declare scaleSensitivity: number
  declare scaleMin: number
  declare scaleMax: number
  declare handleWheel: true | ((e: WheelEvent) => void)
  declare pasteHandler: (e: ClipboardEvent) => void
  declare mobileMultiSelect: boolean

  // Methods mixed into the prototype via `Object.assign` (see ./methods).
  declare init: (data: MindElixirData<M>) => Promise<Error | undefined>
  declare destroy: () => void
  declare enableMobileMultiSelect: (enable: boolean) => void
  declare renderGroup: () => void
  declare createGroup: (nodes?: Topic<M>[], options?: GroupOptions) => void
  declare createGroupFrom: (group: Omit<Group, 'id'>) => void
  declare removeGroup: (id?: string) => void
  declare selectGroup: (el: GroupSvg) => void
  declare unselectGroup: () => void
  declare editGroup: (el: GroupSvg) => void
  declare reshapeGroup: (group: Group, patchData: Partial<Group>) => void
  declare tidyGroup: () => void
  declare createSummary: (options?: SummaryOptions) => void
  declare createSummaryFrom: (summary: Omit<Summary, 'id'>) => void
  declare removeSummary: (id: string) => void
  declare selectSummary: (el: SummarySvg) => void
  declare unselectSummary: () => void
  declare renderSummary: () => void
  declare editSummary: (el: SummarySvg) => void
  declare renderArrow: () => void
  declare editArrowLabel: (el: ArrowSvg) => void
  declare tidyArrow: () => void
  declare createArrow: (from: Topic<M>, to: Topic<M>, options?: ArrowOptions) => void
  declare createArrowFrom: (arrow: Omit<Arrow<M>, 'id'>) => void
  declare removeArrow: (linkSvg?: ArrowSvg) => void
  declare selectArrow: (link: ArrowSvg) => void
  declare unselectArrow: () => void
  declare reshapeArrow: (arrow: Arrow<M>, patchData: Partial<Arrow<M>>) => void
  declare rmSubline: (tpc: Topic<M>) => Promise<void | undefined>
  declare reshapeNode: (tpc: Topic<M>, patchData: Partial<NodeObj<M>>) => Promise<void | undefined>
  declare insertSibling: (type: 'before' | 'after', el?: Topic<M> | undefined, node?: NodeObj<M> | undefined) => Promise<void | undefined>
  declare insertParent: (el?: Topic<M> | undefined, node?: NodeObj<M> | undefined) => Promise<void | undefined>
  declare addChild: (el?: Topic<M> | undefined, node?: NodeObj<M> | undefined) => Promise<void | undefined>
  declare copyNodes: (tpcs: Topic<M>[], to: Topic<M>) => Promise<void | undefined>
  declare moveUpNode: (el?: Topic<M> | undefined) => Promise<void | undefined>
  declare moveDownNode: (el?: Topic<M> | undefined) => Promise<void | undefined>
  declare removeNodes: (tpcs: Topic<M>[]) => Promise<void | undefined>
  declare moveNodesIn: (from: Topic<M>[], to: Topic<M>) => Promise<boolean | undefined>
  declare moveNodesBefore: (from: Topic<M>[], to: Topic<M>) => Promise<boolean | undefined>
  declare moveNodesAfter: (from: Topic<M>[], to: Topic<M>) => Promise<boolean | undefined>
  declare beginEdit: (el?: Topic<M> | undefined) => Promise<void | undefined>
  declare setNodeTopic: (el: Topic<M>, topic: string) => Promise<void | undefined>
  declare scrollIntoView: (el: HTMLElement, forceCenter?: boolean) => void
  declare selectNode: (tpc: Topic<M>, isNewNode?: boolean, e?: MouseEvent) => void
  declare selectNodes: (tpcs: Topic<M>[]) => void
  declare unselectNodes: (tpcs: Topic<M>[]) => void
  declare clearSelection: () => void
  declare stringifyData: (data: object) => string
  declare getDataString: () => string
  declare getData: () => MindElixirData<M>
  declare enableEdit: () => void
  declare disableEdit: () => void
  declare scale: (scaleVal: number, offset?: { x: number; y: number }) => void
  declare scaleFit: () => void
  declare move: (dx: number, dy: number, smooth?: boolean) => boolean
  declare toCenter: () => void
  declare install: (plugin: (instance: MindElixir<M>) => void) => void
  declare focusNode: (el: Topic<M>) => void
  declare cancelFocus: () => void
  declare initLeft: () => void
  declare initRight: () => void
  declare initSide: () => void
  declare initDown: () => void
  declare expandNode: (el: Topic<M>, isExpand?: boolean, options?: ExpandNodeOptions) => void
  declare expandNodeAll: (el: Topic<M>, isExpand?: boolean, options?: ExpandNodeOptions) => void
  declare refresh: (data?: MindElixirData<M>) => void
  declare getObjById: (id: string, data: NodeObj<M>) => NodeObj<M> | null
  declare generateNewObj: () => NodeObjExport<M>
  declare layout: () => void
  declare linkDiv: (mainNode?: Wrapper) => void
  declare editTopic: (el: Topic<M>) => void
  declare createWrapper: (nodeObj: NodeObj<M>, omitChildren?: boolean) => { grp: Wrapper; top: Parent; tpc: Topic<M> }
  declare createParent: (nodeObj: NodeObj<M>) => { p: Parent; tpc: Topic<M> }
  declare createChildren: (wrappers: Wrapper[]) => Children
  declare createTopic: (nodeObj: NodeObj<M>) => Topic<M>
  declare findEle: (id: string, el?: HTMLElement) => Topic<M>
  declare changeTheme: (theme: Theme<M>, shouldRefresh?: boolean) => void
  declare changeCompact: (compact: boolean) => void
  // #endregion GENERATED

  get currentNode(): Topic<M> | null {
    return this.currentNodes[this.currentNodes.length - 1]
  }

  constructor({
    el,
    direction,
    rtl,
    editable,
    contextMenu,
    toolBar,
    keypress,
    mouseSelectionButton,
    selectionContainer,
    before,
    newTopicName,
    allowUndo,
    generateMainBranch,
    generateSubBranch,
    overflowHidden,
    compact,
    theme,
    alignment,
    scaleSensitivity,
    scaleMax,
    scaleMin,
    handleWheel,
    markdown,
    imageProxy,
    pasteHandler,
    mobileMultiSelect,
  }: Options<M>) {
    let ele: HTMLElement | null = null
    const elType = Object.prototype.toString.call(el)
    if (elType === '[object HTMLDivElement]') {
      ele = el as HTMLElement
    } else if (elType === '[object String]') {
      ele = document.querySelector(el as string) as HTMLElement
    }
    if (!ele) throw new Error('MindElixir: el is not a valid element')

    ele.style.position = 'relative'
    ele.innerHTML = ''
    this.el = ele as HTMLElement
    this.disposable = []
    this.pluginsInitialized = false
    this.before = before || {}
    this.newTopicName = newTopicName || 'New Node'
    this.contextMenu = contextMenu ?? true
    this.toolBar = toolBar ?? true
    this.keypress = keypress ?? true
    this.mouseSelectionButton = mouseSelectionButton ?? 0
    this.direction = direction ?? 1
    this.rtl = rtl ?? false
    this.editable = editable ?? true
    this.allowUndo = allowUndo ?? true
    this.scaleSensitivity = scaleSensitivity ?? 0.1
    this.scaleMax = scaleMax ?? 1.4
    this.scaleMin = scaleMin ?? 0.2
    this.generateMainBranch = generateMainBranch || main
    this.generateSubBranch = generateSubBranch || sub
    this.overflowHidden = overflowHidden ?? false
    this.compact = compact ?? false
    this.alignment = alignment ?? 'root'
    this.handleWheel = handleWheel ?? true
    this.markdown = markdown || undefined // Custom markdown parser function
    this.imageProxy = imageProxy || undefined // Image proxy function
    // this.parentMap = {} // deal with large amount of nodes
    this.currentNodes = [] // selected <tpc/> elements
    this.currentArrow = null // the selected link svg element
    this.currentSummary = null
    this.currentGroup = null
    this.scaleVal = 1
    this.tempDirection = null
    this.mobileMultiSelect = mobileMultiSelect ?? false

    this.panHelper = createPanHelper(this)
    this.bus = createBus()

    this.container = document.createElement('div') // map container
    this.selectionContainer = selectionContainer || this.container

    this.container.className = this.rtl ? 'map-container rtl' : 'map-container'

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    this.theme = (theme || (mediaQuery.matches ? DARK_THEME : THEME)) as ResolvedTheme<M>

    // infrastructure
    const canvas = document.createElement('div') // map-canvas Element
    canvas.className = 'map-canvas'
    this.map = canvas
    this.container.setAttribute('tabindex', '0')
    this.container.appendChild(this.map)
    this.el.appendChild(this.container)

    this.nodes = document.createElement('div') // map-nodes container
    this.nodes.className = 'me-nodes'

    this.lines = createLinkSvg('lines') // main link container
    this.summarySvg = createLinkSvg('summary') // summary container
    this.groupSvg = createLinkSvg('groups') // group frame container

    this.linkController = createLinkSvg('linkcontroller') // bezier controller container
    this.P2 = document.createElement('div') // bezier P2
    this.P3 = document.createElement('div') // bezier P3
    this.P2.className = this.P3.className = 'circle'
    this.P2.style.display = this.P3.style.display = 'none'
    this.line1 = createLine() // bezier auxiliary line1
    this.line2 = createLine() // bezier auxiliary line2
    this.linkController.appendChild(this.line1)
    this.linkController.appendChild(this.line2)
    this.arrowSvg = createLinkSvg('topiclinks') // storage user custom link svg

    this.labelContainer = document.createElement('div') // container for SVG labels
    this.labelContainer.className = 'label-container'

    this.map.appendChild(this.nodes)

    if (this.overflowHidden) {
      this.container.style.overflow = 'hidden'
    } else {
      this.disposable.push(initMouseEvent(this))
    }

    if (pasteHandler) {
      this.pasteHandler = pasteHandler
    }
  }
}

Object.assign(MindElixir.prototype, methods)

// Compile-time guards keeping the declarations above exhaustive: if a method or
// resolved option exists on the source types but is not declared on the class,
// the corresponding `Exclude<...>` stops being `never` and this fails to build.
type _AssertNever<T extends never> = T
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _MethodsDeclared = _AssertNever<Exclude<keyof MindElixirMethods, keyof MindElixir>>
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _OptionsDeclared<M> = _AssertNever<Exclude<keyof ResolvedOptions<M>, keyof MindElixir<M>>>
// The generated fields must also stay signature-compatible with their source
// types (not just present). `_Extends` fails to build if any signature drifts;
// re-run `npm run gen:members` after changing ./methods or the Options type.
type _Extends<A extends B, B> = A
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _MethodsInSync = _Extends<Pick<MindElixir, keyof MindElixirMethods>, MindElixirMethods>
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _OptionsInSync<M> = _Extends<Pick<MindElixir<M>, keyof ResolvedOptions<M>>, ResolvedOptions<M>>

export default MindElixir
export { LEFT, RIGHT, SIDE, DOWN, THEME, DARK_THEME } // bypass ssr error
export { generateUUID }
export { Outliner } from './outliner'
export { HistoryStack } from './utils/historyStack'
// types
export type * from './utils/pubsub'
export type * from './types/index'
export type * from './types/dom'
export type { ItemOperation, OutlinerI18n, OutlinerOptions } from './outliner'
export type { HistoryEntry, HistoryDirection, DocRestorer } from './utils/historyStack'
export type { Group, GroupOptions, GroupStyle } from './group'
