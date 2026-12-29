import type MindElixir from '../index'
import { setAttributes } from '.'
import type { Arrow } from '../arrow'
import type { Group } from '../group'
import type { Summary } from '../summary'
import type { ArrowSvg } from '../types/dom'
import { openInlineEditor } from './dom'

export const svgNS = 'http://www.w3.org/2000/svg'

export interface SvgTextOptions {
  anchor?: 'start' | 'middle' | 'end'
  color?: string
  dataType: string
  svgId: string // Associated SVG element ID
  /**
   * When true, `text` is treated as pre-rendered HTML (e.g. markdown output).
   * Only enable this for content produced by a trusted renderer.
   */
  html?: boolean
  /**
   * Vertical alignment relative to the anchor y. `top` keeps the label's top
   * edge at y (labels below a bracket), `bottom` keeps the label's bottom edge
   * at y (labels above a frame), `middle` centers on y (default).
   */
  valign?: 'top' | 'middle' | 'bottom'
}

/**
 * Create a div label for SVG elements with positioning
 */
// Helper function to calculate precise position based on actual DOM dimensions
export const calculatePrecisePosition = function (element: HTMLElement): void {
  // Get actual dimensions
  const actualWidth = element.clientWidth
  const actualHeight = element.clientHeight
  const data = element.dataset
  const x = Number(data.x)
  const y = Number(data.y)
  const anchor = data.anchor

  // Calculate position based on anchor and actual dimensions
  let adjustedX = x
  if (anchor === 'middle') {
    adjustedX = x - actualWidth / 2
  } else if (anchor === 'end') {
    adjustedX = x - actualWidth
  }

  // Set final position with actual dimensions
  element.style.left = `${adjustedX}px`
  if (data.valign === 'top') {
    element.style.top = `${y}px`
  } else if (data.valign === 'bottom') {
    element.style.top = `${y - actualHeight}px`
  } else {
    element.style.top = `${y - actualHeight / 2}px`
  }
  element.style.visibility = 'visible'
}

export const createLabel = function (text: string, x: number, y: number, options: SvgTextOptions): HTMLDivElement {
  const { anchor = 'middle', color, dataType, svgId } = options

  // Create label div element
  const labelDiv = document.createElement('div')
  labelDiv.className = 'svg-label'
  labelDiv.style.color = color || '#666'

  // Generate unique ID for the label
  const labelId = 'label-' + svgId
  labelDiv.id = labelId
  if (options.html) {
    labelDiv.innerHTML = text
  } else {
    labelDiv.textContent = text
  }

  labelDiv.dataset.type = dataType
  labelDiv.dataset.svgId = svgId
  labelDiv.dataset.x = x.toString()
  labelDiv.dataset.y = y.toString()
  labelDiv.dataset.anchor = anchor
  labelDiv.dataset.valign = options.valign || 'middle'

  return labelDiv
}

/**
 * Find SVG element by label ID
 */
export const findSvgByLabelId = function (labelId: string): SVGElement | null {
  const labelEl = document.getElementById(labelId) as HTMLElement
  if (!labelEl || !labelEl.dataset.svgId) {
    return null
  }
  const svgElement = document.getElementById(labelEl.dataset.svgId)
  return svgElement as unknown as SVGElement
}

/**
 * Find label element by SVG ID
 */
export const findLabelBySvgId = function (svgId: string): HTMLDivElement | null {
  const labelEl = document.querySelector(`[data-svg-id="${svgId}"]`) as HTMLDivElement
  return labelEl
}

export const createPath = function (d: string, color: string, width: string) {
  const path = document.createElementNS(svgNS, 'path')
  setAttributes(path, {
    d,
    stroke: color || '#666',
    fill: 'none',
    'stroke-width': width,
  })
  return path
}

export const createLinkSvg = function (klass: string) {
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('class', klass)
  svg.setAttribute('overflow', 'visible')
  return svg
}

export const createLine = function () {
  const line = document.createElementNS(svgNS, 'line')
  line.setAttribute('stroke', '#4dc4ff')
  line.setAttribute('fill', 'none')
  line.setAttribute('stroke-width', '2')
  line.setAttribute('opacity', '0.45')
  return line
}

export const createArrowGroup = function (
  d: string,
  arrowd1: string,
  arrowd2: string,
  style?: {
    stroke?: string
    strokeWidth?: string | number
    strokeDasharray?: string
    opacity?: string | number
  }
): ArrowSvg {
  const g = document.createElementNS(svgNS, 'g') as ArrowSvg
  const svgs = [
    {
      name: 'line',
      d,
    },
    {
      name: 'arrow1',
      d: arrowd1,
    },
    {
      name: 'arrow2',
      d: arrowd2,
    },
  ] as const
  svgs.forEach((item, i) => {
    const d = item.d
    const path = document.createElementNS(svgNS, 'path')
    const attrs: { [key: string]: string } = {
      d,
      stroke: style?.stroke || 'rgb(227, 125, 116)',
      fill: 'none',
      'stroke-width': String(style?.strokeWidth || '2'),
    }

    if (style?.opacity !== undefined) {
      attrs['opacity'] = String(style.opacity)
    }

    setAttributes(path, attrs)

    if (i === 0) {
      // Apply stroke-dasharray to the main line
      path.setAttribute('stroke-dasharray', style?.strokeDasharray || '8,2')
    }

    const hotzone = document.createElementNS(svgNS, 'path')
    const hotzoneAttrs = {
      d,
      stroke: 'transparent',
      fill: 'none',
      'stroke-width': '15',
    }
    setAttributes(hotzone, hotzoneAttrs)
    g.appendChild(hotzone)

    g.appendChild(path)
    g[item.name] = path
  })
  return g
}

export const editSvgText = function (mei: MindElixir, textEl: HTMLDivElement, node: Summary | Arrow | Group) {
  if (!textEl) return

  // textEl is now a div element directly
  const origin = node.label
  const div = textEl.cloneNode(true) as HTMLDivElement
  mei.nodes.appendChild(div)
  div.style.cssText = `
    left:${textEl.style.left};
    top:${textEl.style.top}; 
    max-width: 200px;
  `
  mei.scrollIntoView(div)

  openInlineEditor({
    mei,
    editor: div,
    host: textEl,
    original: origin,
    onCommit: text => {
      // empty input reverts to the original label
      node.label = text === '' ? origin : text
      if (text === origin) return

      if (mei.markdown) {
        ;(textEl as HTMLDivElement).innerHTML = mei.markdown(node.label, node as any)
      } else {
        textEl.textContent = node.label
      }
      // Recalculate position with new content while preserving existing color
      calculatePrecisePosition(textEl)

      if ('parent' in node) {
        // a label size change can shift enclosing summaries, re-render all of them
        mei.renderSummary()
        mei.bus.fire('operation', {
          name: 'finishEditSummary',
          target: node,
        })
      } else if ('nodeIds' in node) {
        // a label size change can shift enclosing groups, re-render all of them
        mei.renderGroup()
        mei.bus.fire('operation', {
          name: 'finishEditGroup',
          target: node,
        })
      } else {
        mei.bus.fire('operation', {
          name: 'finishEditArrowLabel',
          target: node,
        })
      }
    },
  })
}
