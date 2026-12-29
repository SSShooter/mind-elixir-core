import type MindElixir from './index'
import { createNodeDragState, handleNodeDragStart, handleNodeDragMove, handleNodeDragEnd, handleNodeDragCancel } from './plugin/nodeDraggable'
import { handleWheelZoom } from './plugin/keypress'
import type { Expander, ArrowSvg, Topic, SummarySvg, GroupSvg } from './types/dom'
import { getDistance, isTopic, on } from './utils'

export default function (mind: MindElixir) {
  const { panHelper, container } = mind
  let nodeToDeselect: Topic | null = null
  let suppressContextMenuUntil = 0
  mind.spacePressed = false

  // Double-click detection helper
  const doubleClickHelper = {
    lastTap: 0,
    lastTapTarget: null as EventTarget | null,
    DOUBLE_CLICK_THRESHOLD: 300,
    detect(e: PointerEvent, callback: (e: PointerEvent) => void) {
      if (e.button !== 0) {
        this.clear()
        return
      }
      const currentTime = new Date().getTime()
      const tapLength = currentTime - this.lastTap
      const isDoubleClick = tapLength < this.DOUBLE_CLICK_THRESHOLD && tapLength > 0 && this.lastTapTarget === e.target

      this.lastTap = currentTime
      this.lastTapTarget = e.target

      if (isDoubleClick) {
        callback(e)
      }
    },
    clear() {
      this.lastTap = 0
      this.lastTapTarget = null
    },
  }

  const State = {
    Idle: 0,
    Pinch: 1,
    DragWait: 2,
    Drag: 3,
    Pan: 4,
    BoxSelect: 5,
  }

  mind.ptState = State.Idle

  // Pinch zoom state for touch devices
  const pinchHelper = {
    lastDistance: null as number | null,
    activePointers: new Map<number, { x: number; y: number }>(),
    handlePointerDown(e: PointerEvent) {
      if (e.pointerType !== 'touch') return false
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.activePointers.size >= 2) {
        const [p1, p2] = Array.from(this.activePointers.values())
        this.lastDistance = getDistance(p1, p2)
        return true
      }
      return false
    },
    handlePointerMove(e: PointerEvent) {
      if (e.pointerType !== 'touch' || !this.activePointers.has(e.pointerId)) return false
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (this.activePointers.size >= 2) {
        const [p1, p2] = Array.from(this.activePointers.values())
        const newDistance = getDistance(p1, p2)
        if (this.lastDistance !== null && this.lastDistance > 0) {
          const scaleRatio = newDistance / this.lastDistance
          mind.scale(mind.scaleVal * scaleRatio, {
            x: (p1.x + p2.x) / 2,
            y: (p1.y + p2.y) / 2,
          })
        }
        this.lastDistance = newDistance
        return true
      }
      return false
    },
    handlePointerUp(e: PointerEvent) {
      if (e.pointerType !== 'touch') return
      this.activePointers.delete(e.pointerId)
      if (this.activePointers.size < 2) {
        this.lastDistance = null
      }
    },
    clear() {
      this.activePointers.clear()
      this.lastDistance = null
    },
  }

  // Node drag state - always initialize
  const nodeDragState = createNodeDragState(mind)

  // Long press state for touch devices
  const longPressHelper = {
    timer: null as number | null,
    startPos: null as { x: number; y: number } | null,
    pointerId: null as number | null,
    DURATION: 500,
    MOVE_THRESHOLD: 10,
    clear() {
      if (this.timer !== null) {
        clearTimeout(this.timer)
        this.timer = null
        this.startPos = null
        this.pointerId = null
      }
    },
    start(e: PointerEvent, cb: (e: PointerEvent) => void) {
      this.timer = window.setTimeout(() => {
        cb(e)
        this.timer = null
        this.startPos = null
        this.pointerId = null
      }, this.DURATION)
      this.startPos = { x: e.clientX, y: e.clientY }
      this.pointerId = e.pointerId
    },
    handleMove(e: PointerEvent) {
      if (this.timer !== null && this.startPos !== null && e.pointerId === this.pointerId) {
        const dx = e.clientX - this.startPos.x
        const dy = e.clientY - this.startPos.y
        const distance = Math.sqrt(dx * dx + dy * dy)
        if (distance > this.MOVE_THRESHOLD) {
          this.clear()
        }
      }
    },
  }

  // Helper: Handle SVG label interactions (click or double-click)
  const handleSvgLabelInteraction = (target: HTMLElement, isDoubleClick: boolean): boolean => {
    if (target.closest('#input-box')) return false

    const label = target.closest<HTMLElement>('.svg-label')
    const container = target.closest<HTMLElement>('.topiclinks, .summary, .groups')

    const interaction = label
      ? {
          type: label.dataset.type,
          element: mind.nodes.querySelector<SVGElement>(`#${CSS.escape(label.dataset.svgId!)}`),
        }
      : container
        ? {
            type: container.classList.contains('topiclinks') ? 'arrow' : container.classList.contains('groups') ? 'group' : 'summary',
            element: target.closest('g'),
          }
        : null

    if (!interaction?.type || !interaction?.element) return false

    const { type, element } = interaction
    // Always clear selection and select only the target element
    mind.clearSelection()
    if (type === 'arrow') {
      isDoubleClick ? mind.editArrowLabel(element as ArrowSvg) : mind.selectArrow(element as ArrowSvg)
    } else if (type === 'group') {
      isDoubleClick ? mind.editGroup(element as GroupSvg) : mind.selectGroup(element as GroupSvg)
    } else {
      isDoubleClick ? mind.editSummary(element as SummarySvg) : mind.selectSummary(element as SummarySvg)
    }
    return true
  }

  const handleSingleClick = (e: PointerEvent) => {
    // Only handle primary button clicks
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (mind.helper1?.moved) {
      mind.helper1.clear()
      return
    }
    if (mind.helper2?.moved) {
      mind.helper2.clear()
      return
    }
    if (panHelper.moved) {
      panHelper.clear()
      return
    }

    // Skip click handling if we just finished a node drag
    if (nodeDragState?.isDragging) {
      return
    }

    const target = e.target as HTMLElement
    if (target.classList.contains('me-epd')) {
      if (e.ctrlKey || e.metaKey) {
        mind.expandNodeAll((target as Expander).previousSibling)
      } else {
        mind.expandNode((target as Expander).previousSibling)
      }
    }
  }

  const handleDoubleClick = (e: MouseEvent | PointerEvent) => {
    if (!mind.editable) return
    const target = e.target as HTMLElement
    if (isTopic(target)) {
      mind.selectNode(target as Topic)
      // On nodes with an image, only a double click on the text area enters
      // editing; double clicking the image just selects the node.
      if (target.image) {
        const rect = target.text.getBoundingClientRect()
        const { clientX, clientY } = e
        if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
          return
        }
      }
      mind.beginEdit(target)
      return
    }
    handleSvgLabelInteraction(target, true)
  }

  const handlePointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      if (pinchHelper.handlePointerDown(e)) {
        mind.ptState = State.Pinch
        longPressHelper.clear()
        panHelper.clear()
        if (nodeDragState.isDragging || nodeDragState.pointerId !== null) {
          handleNodeDragCancel(mind, nodeDragState)
        }
        return
      }
    }

    if (mind.ptState === State.Pinch) return

    const target = e.target as HTMLElement
    const isSelectionButton = e.button === mind.mouseSelectionButton

    // A blank map tap clears the current selection before panning.
    const isBlankMapTap =
      target === container && (e.pointerType === 'touch' || (mind.mouseSelectionButton === 2 && e.button === 0 && e.pointerType === 'mouse'))
    if (isBlankMapTap) {
      mind.clearSelection()
    }

    if (mind.editable && !mind.spacePressed && target === container && isSelectionButton && e.pointerType === 'mouse') {
      if (!e.ctrlKey && !e.metaKey) {
        mind.clearSelection()
      }
      suppressContextMenuUntil = 0
      mind.ptState = State.BoxSelect
      if (!mind.selection?.start(e)) {
        mind.ptState = State.Idle
        return
      }
      return
    }

    const isTopicEl = isTopic(target)
    // When the selection button is configured as right-click, left-clicking a
    // draggable topic must be owned by node dragging rather than map panning.
    // Root topics cannot be dragged, so they still fall through to map panning.
    const isDraggableTopic = mind.editable && isTopicEl && !!target.nodeObj.parent && e.button === 0 && e.pointerType === 'mouse'
    if (!isDraggableTopic) {
      panHelper.handlePointerDown(e)
      if (panHelper.mousedown) {
        mind.ptState = State.Pan
      }
    }

    if (e.button === 0 || e.pointerType === 'touch') {
      if (isTopicEl) {
        mind.selection?.cancel()
        const nodes = mind.currentNodes || []
        const isMulti = e.ctrlKey || e.metaKey || mind.mobileMultiSelect

        if (isMulti) {
          if (nodes.includes(target as Topic)) {
            // Note: Deselection is handled in pointerup to prevent conflicts with dragging.
            // When mobileMultiSelect is enabled, we want to allow dragging already selected nodes
            // without immediately deselecting them on pointerdown.
            nodeToDeselect = target as Topic
          } else {
            if (mind.currentArrow || mind.currentSummary || mind.currentGroup) {
              mind.clearSelection()
            }
            mind.selection?.select(target as Topic)
          }
        } else if (!nodes.includes(target as Topic)) {
          mind.selectNode(target as Topic)
        }

        if (!mind.editable) return
        if (e.pointerType === 'touch') {
          mind.ptState = State.DragWait
          longPressHelper.start(e, ev => {
            if (handleNodeDragStart(mind, nodeDragState, ev, true)) {
              mind.ptState = State.Drag
              target.setPointerCapture(ev.pointerId)
            }
          })
        } else {
          if (handleNodeDragStart(mind, nodeDragState, e, false)) {
            mind.ptState = State.Drag
            target.setPointerCapture(e.pointerId)
          }
        }
      } else {
        handleSvgLabelInteraction(target, false)
      }
    }
  }

  const handlePointerMove = (e: PointerEvent) => {
    switch (mind.ptState) {
      case State.Pinch:
        pinchHelper.handlePointerMove(e)
        break
      case State.BoxSelect:
        if (e.pointerType === 'mouse') {
          mind.selection?.move(e)
        }
        break
      case State.DragWait:
        longPressHelper.handleMove(e)
        if (longPressHelper.timer === null) {
          mind.ptState = State.Pan
          panHelper.handlePointerMove(e)
        }
        break
      case State.Drag:
        handleNodeDragMove(mind, nodeDragState, e)
        break
      case State.Pan:
        panHelper.handlePointerMove(e)
        break
    }
  }

  const suppressContextMenuOnce = (e: MouseEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    window.removeEventListener('contextmenu', suppressContextMenuOnce, true)
  }

  const scheduleContextMenuSuppression = () => {
    suppressContextMenuUntil = Date.now() + 500
    window.addEventListener('contextmenu', suppressContextMenuOnce, { capture: true, once: true })
    window.setTimeout(() => window.removeEventListener('contextmenu', suppressContextMenuOnce, true), 500)
  }

  const handlePointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      pinchHelper.handlePointerUp(e)
    }

    const isDragging = nodeDragState.isDragging
    const isPanning = panHelper.moved

    switch (mind.ptState) {
      case State.BoxSelect: {
        const moved = mind.selection?.stop(e) ?? false
        if (moved && e.button === 2 && e.pointerType === 'mouse') {
          scheduleContextMenuSuppression()
        }
        break
      }
      case State.DragWait:
        longPressHelper.clear()
        panHelper.handlePointerUp(e)
        break
      case State.Drag:
        handleNodeDragEnd(mind, nodeDragState, e)
        panHelper.handlePointerUp(e)
        break
      case State.Pan:
        panHelper.handlePointerUp(e)
        // If the right button is released outside the container after panning,
        // the contextmenu event fires on an outside element and the native menu shows.
        // Suppress it once at window level.
        if (panHelper.moved && e.button === 2 && e.pointerType === 'mouse') {
          window.addEventListener('contextmenu', suppressContextMenuOnce, { capture: true, once: true })
          // Remove the listener if no contextmenu event follows (e.g. it already fired on pointerdown on macOS)
          setTimeout(() => window.removeEventListener('contextmenu', suppressContextMenuOnce, true), 300)
        }
        break
    }

    // Detect and handle double-click
    doubleClickHelper.detect(e, handleDoubleClick)

    // 统一将状态重置为 Idle，除了仍在进行中的 Pinch 状态（即屏幕上还有两根及以上的手指）
    if (mind.ptState !== State.Pinch || pinchHelper.activePointers.size < 2) {
      mind.ptState = State.Idle
    }

    if (nodeToDeselect) {
      if (!isDragging && !isPanning) {
        mind.selection?.deselect(nodeToDeselect)
      }
      nodeToDeselect = null
    }
  }

  const handleInterrupt = () => {
    const wasBoxSelecting = mind.ptState === State.BoxSelect
    pinchHelper.clear()
    if (wasBoxSelecting) {
      mind.selection?.cancel()
    }
    longPressHelper.clear()
    panHelper.clear()
    doubleClickHelper.clear()
    suppressContextMenuUntil = 0
    if (nodeDragState.isDragging || nodeDragState.pointerId !== null) {
      handleNodeDragCancel(mind, nodeDragState)
    }
    mind.ptState = State.Idle
    nodeToDeselect = null
  }

  const handleContextMenu = (e: MouseEvent) => {
    e.preventDefault()
    // Only handle right-click for context menu
    if (e.button !== 2) return
    if (!mind.editable) return
    setTimeout(() => {
      // On Mac trackpad, a two-finger press immediately fires `contextmenu`.
      // Delay here to wait and see if the user is actually panning or box
      // selecting. A plain right click should still open the context menu.
      if (mind.panHelper.moved || Date.now() < suppressContextMenuUntil) return
      if (mind.ptState !== State.Idle && mind.ptState !== State.Pan) return
      const target = e.target as HTMLElement
      if (isTopic(target) && !target.classList.contains('selected')) {
        mind.selectNode(target)
      }
      mind.bus.fire('showContextMenu', e)
    }, 200)
  }

  const handleWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.stopPropagation()
      e.preventDefault()
      return handleWheelZoom(mind, e)
    }
    const moved = e.shiftKey ? mind.move(-e.deltaY, 0) : mind.move(-e.deltaX, -e.deltaY)
    // Only consume the event when the map actually moved;
    // otherwise let it bubble so the outer container / page can keep scrolling
    if (moved) {
      e.stopPropagation()
      e.preventDefault()
    }
  }

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      mind.spacePressed = true
      mind.container.classList.add('space-pressed')
    }
  }

  const handleKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      mind.spacePressed = false
      mind.container.classList.remove('space-pressed')
    }
  }

  const off = on([
    { dom: container, evt: 'pointerdown', func: handlePointerDown },
    { dom: container, evt: 'pointermove', func: handlePointerMove },
    { dom: container, evt: 'pointerup', func: handlePointerUp },
    { dom: container, evt: 'pointercancel', func: handleInterrupt },
    { dom: container, evt: 'click', func: handleSingleClick },
    { dom: container, evt: 'contextmenu', func: handleContextMenu },
    { dom: container, evt: 'wheel', func: typeof mind.handleWheel === 'function' ? mind.handleWheel : handleWheel },
    { dom: container, evt: 'blur', func: handleInterrupt },
    { dom: container, evt: 'keydown', func: handleKeyDown },
    { dom: container, evt: 'keyup', func: handleKeyUp },
  ])
  return off
}
