import type MindElixir from '../index'
import { stringifyData } from '../interact'
import type { Topic } from '../types/dom'
import type { KeypressOptions, NodeObj } from '../types/index'
import { DirectionClass } from '../types/index'
import { setExpand, unionTopics } from '../utils'
import { directionOf } from '../utils/dom'

const COPY_MAGIC = 'MIND-ELIXIR-WAIT-COPY'
const WHEEL_ZOOM_LINE_HEIGHT = 40
const WHEEL_ZOOM_PIXEL_STEP = 10

type ZoomOffset = {
  x: number
  y: number
}

type WheelZoomStepInput = {
  deltaMode: number
  deltaY: number
  scaleSensitivity: number
  viewportHeight: number
}

export const normalizeWheelDelta = ({ deltaMode, deltaY, viewportHeight }: Omit<WheelZoomStepInput, 'scaleSensitivity'>) => {
  if (deltaMode === WheelEvent.DOM_DELTA_LINE) return deltaY * WHEEL_ZOOM_LINE_HEIGHT
  if (deltaMode === WheelEvent.DOM_DELTA_PAGE) return deltaY * viewportHeight
  return deltaY
}

export const getWheelZoomScaleDelta = ({ deltaMode, deltaY, scaleSensitivity, viewportHeight }: WheelZoomStepInput) => {
  const normalizedDelta = normalizeWheelDelta({ deltaMode, deltaY, viewportHeight })
  const rawScaleDelta = (-normalizedDelta / WHEEL_ZOOM_PIXEL_STEP) * scaleSensitivity
  return Math.max(-scaleSensitivity, Math.min(scaleSensitivity, rawScaleDelta))
}

const applyScaleDelta = (mei: MindElixir, scaleDelta: number, offset?: ZoomOffset) => {
  if (scaleDelta === 0) return
  mei.scale(mei.scaleVal + scaleDelta, offset)
}

// Arrow-key navigation anchors on the last-clicked node; returns null when
// nothing is selected or the selection cache is gone.
const currentAnchor = (mei: MindElixir): Topic | null => {
  const nodes = mei.currentNodes
  return nodes && nodes.length > 0 ? nodes[nodes.length - 1] : null
}

const selectRootSide = (mei: MindElixir, direction: DirectionClass) => {
  const tpcs = mei.map.querySelectorAll(`.${direction}>.me-wrapper>.me-parent>.me-tpc`)
  if (tpcs.length === 0) return
  mei.selectNode(tpcs[Math.ceil(tpcs.length / 2) - 1] as Topic)
}
const selectRoot = (mei: MindElixir) => {
  mei.selectNode(mei.map.querySelector('.me-root>.me-tpc') as Topic)
}
const selectParent = function (mei: MindElixir, currentNode: Topic) {
  const parent = currentNode.parentElement.parentElement.parentElement.previousSibling
  if (parent) {
    const target = parent.firstChild
    mei.selectNode(target)
  }
}
const selectFirstChild = function (mei: MindElixir, currentNode: Topic) {
  const children = currentNode.parentElement.nextSibling
  if (children && children.firstChild) {
    const target = children.firstChild.firstChild.firstChild
    mei.selectNode(target)
  }
}
const handleLeftRight = function (mei: MindElixir, direction: DirectionClass) {
  const current = currentAnchor(mei)
  if (!current) return
  const nodeObj = current.nodeObj
  if (!nodeObj.parent) {
    selectRootSide(mei, direction)
  } else if (directionOf(current.closest('.me-main')!) === direction) {
    selectFirstChild(mei, current)
  } else {
    if (!nodeObj.parent?.parent) {
      selectRoot(mei)
    } else {
      selectParent(mei, current)
    }
  }
}
// At the end of a sibling run the adjacent node lives in the nearest
// neighbouring branch on the same side: walk up until an ancestor has a
// sibling in `direction`, then enter that branch at its outermost child —
// its first child for `next`, its last child for `previous`; the branch node
// itself when it has no rendered children. Returns null when no branch exists.
const boundaryBranch = (wrapper: Element, direction: 'previous' | 'next'): Topic | null => {
  const s = direction === 'next' ? 'nextElementSibling' : 'previousElementSibling'
  const pos = direction === 'next' ? 'firstElementChild' : 'lastElementChild'
  let node: Element | null = wrapper
  while (node) {
    const branch = node[s]
    if (branch) {
      const chldr = branch.children[1] // .me-children, absent when collapsed or childless
      const edge = chldr ? (chldr[pos] as HTMLElement | null) : null
      const entry = edge || branch // child wrappers and the branch share one shape: wrapper > me-parent > me-tpc
      return (entry.firstElementChild?.firstElementChild as Topic) || null
    }
    // step up: wrapper -> its .me-children/.me-main container -> ancestor wrapper
    const container: Element | null = node.parentElement
    if (!container || container.classList.contains('me-main')) return null
    node = container.parentElement
  }
  return null
}
const handlePrevNext = function (mei: MindElixir, direction: 'previous' | 'next') {
  const current = currentAnchor(mei)
  if (!current) return
  const nodeObj = current.nodeObj
  if (!nodeObj.parent) return
  const s = (direction + 'Sibling') as 'previousSibling' | 'nextSibling'
  const sibling = current.parentElement.parentElement[s]
  if (sibling) {
    mei.selectNode(sibling.firstChild.firstChild)
  } else {
    const cousin = boundaryBranch(current.parentElement.parentElement, direction)
    if (cousin) {
      mei.selectNode(cousin)
      return
    }
    // Nowhere to go: keep the anchor. Only re-select when a multi-selection
    // has to collapse — a lone node re-selecting itself would fire a pointless
    // unselect/select event pair on every boundary keypress.
    if (mei.currentNodes && mei.currentNodes.length !== 1) {
      mei.selectNode(current)
    }
  }
}
// top-down layout: Up selects parent, Down selects first child
const selectDownParent = function (mei: MindElixir, current: Topic) {
  const nodeObj = current.nodeObj
  if (!nodeObj.parent) return
  if (!nodeObj.parent.parent) {
    selectRoot(mei)
  } else {
    selectParent(mei, current)
  }
}
const selectDownChild = function (mei: MindElixir, current: Topic) {
  const nodeObj = current.nodeObj
  if (!nodeObj.parent) {
    const tpcs = mei.map.querySelectorAll('.down>.me-wrapper>.me-parent>.me-tpc')
    if (tpcs.length === 0) return
    mei.selectNode(tpcs[Math.ceil(tpcs.length / 2) - 1] as Topic)
  } else {
    selectFirstChild(mei, current)
  }
}
export const handleKeypressZoom = function (mei: MindElixir, direction: 'in' | 'out', offset?: ZoomOffset) {
  const scaleDelta = direction === 'in' ? mei.scaleSensitivity : -mei.scaleSensitivity
  applyScaleDelta(mei, scaleDelta, offset)
}

export const handleWheelZoom = (mei: MindElixir, e: WheelEvent) => {
  const scaleDelta = getWheelZoomScaleDelta({
    deltaMode: e.deltaMode,
    deltaY: e.deltaY,
    scaleSensitivity: mei.scaleSensitivity,
    viewportHeight: mei.container.clientHeight || window.innerHeight,
  })

  applyScaleDelta(mei, scaleDelta, { x: e.clientX, y: e.clientY })
}

export default function (mind: MindElixir, options: boolean | KeypressOptions) {
  options = options === true ? {} : options
  const handleRemove = () => {
    if (mind.currentArrow) mind.removeArrow()
    else if (mind.currentSummary) mind.removeSummary(mind.currentSummary.summaryObj.id)
    else if (mind.currentGroup) mind.removeGroup(mind.currentGroup.groupObj.id)
    else if (mind.currentNodes) {
      mind.removeNodes(mind.currentNodes)
    }
  }

  // Track key sequence for Ctrl+K+Ctrl+0
  let ctrlKPressed = false
  let ctrlKTimeout: number | null = null
  const cleanupCtrlK = () => {
    ctrlKPressed = false
    if (ctrlKTimeout) {
      clearTimeout(ctrlKTimeout)
      ctrlKTimeout = null
    }
    mind.container.removeEventListener('keydown', handleControlKPlusX)
  }
  const handleControlKPlusX = (e: KeyboardEvent) => {
    // ignore modifier keydowns so the chord isn't cancelled while holding Ctrl
    if (['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) return
    const nodeData = mind.nodeData
    if (!nodeData.children?.length) {
      cleanupCtrlK()
      return
    }
    let handled = true
    // Doubles as "did a fold happen": null means this key is not ours, so no
    // operation may be recorded.
    let expanded: boolean | null = null
    let level: number | undefined
    if (e.key === '0') {
      // Ctrl+K+Ctrl+0: Collapse all nodes
      expanded = false
      for (const node of nodeData.children) {
        setExpand(node, false)
      }
    } else if (e.key === '=') {
      // Ctrl+K+Ctrl+1: Expand all nodes
      expanded = true
      for (const node of nodeData.children) {
        setExpand(node, true)
      }
    } else if (['1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(e.key)) {
      expanded = true
      level = Number(e.key) - 1
      for (const node of nodeData.children) {
        setExpand(node, true, level)
      }
    } else {
      handled = false
    }
    if (handled) {
      mind.refresh()
      mind.toCenter()
      // ONE history entry for the whole batch — `expanded` is part of the node
      // data, so a whole-map fold must be undoable like any other edit.
      if (expanded !== null) {
        mind.bus.fire('operation', {
          name: expanded ? 'expandNode' : 'collapseNode',
          target: nodeData,
          recursive: true,
          level,
        })
      }
    }
    cleanupCtrlK()
  }

  const key2func: Record<string, (e: KeyboardEvent) => void> = {
    Enter: e => {
      if (e.shiftKey) {
        mind.insertSibling('before')
      } else if (e.ctrlKey || e.metaKey) {
        mind.insertParent()
      } else {
        mind.insertSibling('after')
      }
    },
    Tab: () => {
      mind.addChild()
    },
    F1: () => {
      mind.toCenter()
    },
    F2: () => {
      if (mind.currentSummary) {
        mind.editSummary(mind.currentSummary)
      } else if (mind.currentArrow) {
        mind.editArrowLabel(mind.currentArrow)
      } else if (mind.currentGroup) {
        mind.editGroup(mind.currentGroup)
      } else {
        mind.beginEdit()
      }
    },
    ArrowUp: e => {
      if (e.altKey) {
        mind.moveUpNode()
      } else if (e.metaKey || e.ctrlKey) {
        return mind.initSide()
      } else if (mind.direction === 3) {
        const current = currentAnchor(mind)
        if (current) selectDownParent(mind, current)
      } else {
        handlePrevNext(mind, 'previous')
      }
    },
    ArrowDown: e => {
      if (e.altKey) {
        mind.moveDownNode()
      } else if (mind.direction === 3) {
        const current = currentAnchor(mind)
        if (current) selectDownChild(mind, current)
      } else {
        handlePrevNext(mind, 'next')
      }
    },
    ArrowLeft: e => {
      if (e.metaKey || e.ctrlKey) {
        return mind.initLeft()
      }
      if (mind.direction === 3) {
        handlePrevNext(mind, 'previous')
      } else {
        handleLeftRight(mind, DirectionClass.LHS)
      }
    },
    ArrowRight: e => {
      if (e.metaKey || e.ctrlKey) {
        return mind.initRight()
      }
      if (mind.direction === 3) {
        handlePrevNext(mind, 'next')
      } else {
        handleLeftRight(mind, DirectionClass.RHS)
      }
    },
    PageUp: () => {
      return mind.moveUpNode()
    },
    PageDown: () => {
      mind.moveDownNode()
    },
    '=': (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        handleKeypressZoom(mind, 'in')
      }
    },
    '-': (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        handleKeypressZoom(mind, 'out')
      }
    },
    '0': (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        if (ctrlKPressed) {
          return
        } else {
          // Regular Ctrl+0: Reset zoom
          mind.scale(1)
        }
      }
    },
    k: (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        cleanupCtrlK()
        ctrlKPressed = true
        // Cancel the sequence after 2 seconds if no follow-up key is pressed
        ctrlKTimeout = window.setTimeout(() => {
          ctrlKTimeout = null
          cleanupCtrlK()
        }, 2000)
        mind.container.addEventListener('keydown', handleControlKPlusX)
      }
    },
    Delete: handleRemove,
    Backspace: handleRemove,
    ...options,
  }
  mind.container.onkeydown = e => {
    // it will prevent all input in children node, so we have to stop propagation in input element
    const isCopyCutPaste = (e.ctrlKey || e.metaKey) && ['c', 'v', 'x'].includes(e.key)
    if (!isCopyCutPaste) {
      e.preventDefault()
    }
    if (!mind.editable) return
    const keyHandler = key2func[e.key]
    keyHandler && keyHandler(e)
  }

  const handleSetNodesClip = (e: ClipboardEvent) => {
    if (e.target instanceof HTMLElement && e.target.id === 'input-box') return false
    if (mind.currentNodes.length === 0) return false
    if (e.clipboardData) {
      const nodeObjs = unionTopics(mind.currentNodes).map(node => node.nodeObj)
      const data = stringifyData({
        magic: COPY_MAGIC,
        data: nodeObjs,
      })
      e.clipboardData.setData('text/plain', data)
      e.preventDefault()
      return true
    }
    return false
  }

  mind.container.addEventListener('copy', handleSetNodesClip)
  mind.container.addEventListener('cut', (e: ClipboardEvent) => {
    if (!mind.editable) return
    if (handleSetNodesClip(e)) handleRemove()
  })

  mind.container.addEventListener('paste', (e: ClipboardEvent) => {
    if (!mind.editable) return
    const json = e.clipboardData?.getData('text/plain')
    if (json) {
      try {
        const parsed = JSON.parse(json)
        if (parsed && parsed.magic === COPY_MAGIC && Array.isArray(parsed.data)) {
          const data = parsed.data as NodeObj[]
          const tpc = data.map(obj => ({ nodeObj: obj })) as Topic[] // fake Topic
          if (data.length > 0 && mind.currentNode) {
            mind.copyNodes(tpc, mind.currentNode)
            e.preventDefault()
          }
          return
        }
      } catch (error) {
        // Not a valid JSON from MindElixir, fall through to pasteHandler.
      }
    }
    if (mind.pasteHandler) {
      mind.pasteHandler(e)
    }
  })
}
