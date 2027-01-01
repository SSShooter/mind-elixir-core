import type { MindElixirData, NodeObj } from '../types'
import type { Arrow } from '../arrow'
import type { Group, GroupStyle } from '../group'
import type { Summary } from '../summary'
import { generateUUID } from '.'

export interface NodePlaintextMeta {
  refId: string
}

export interface ArrowPlaintextMeta {
  parentId: string | null
  index: number
}

export interface GroupPlaintextMeta {
  parentId: string | null
  index: number
}

interface ParseContext {
  arrowLines: { arrow: Arrow; parentId: string | null; index: number }[]
  groupLines: { group: Group; parentId: string | null; index: number }[]
  nodeIdMap: Map<string, string> // maps [^id] to actual node id
}

type ParsedLine =
  | { type: 'arrow'; arrow: Arrow }
  | { type: 'group'; group: Group }
  | { type: 'summary'; content: string }
  | { type: 'note'; content: string }
  | { type: 'node'; topic: string; refId?: string; style?: NodeObj['style'] }

export const plaintextExample = `- Root Node
  > Root node note
  - Child Node 1
    - Child Node 1-1 {"color": "#e87a90", "fontSize": "18px"}
      > Multi-line note line 1
      > Multi-line note line 2
    - Child Node 1-2
    - Child Node 1-3
    - }:2 Summary of first two nodes
  - Child Node 2
    - Child Node 2-1 [^node-2-1]
    - Child Node 2-2 [^id2]
    - Child Node 2-3
    - > [^node-2-1] <-Bidirectional Link-> [^id2]
  - Child Node 3
    - Child Node 3-1 [^id3]
    - Child Node 3-2 [^id4]
    - Child Node 3-3 [^id5] {"fontFamily": "Arial", "fontWeight": "bold"}
    - > [^id3] >-Unidirectional Link-> [^id4]
  - Child Node 4
    - Child Node 4-1 [^id6]
    - Child Node 4-2 [^id7]
    - Child Node 4-3 [^id8]
    - } Summary of all previous nodes
    - Child Node 4-4
    - ] ^id6,^id7: Group Label
    - ]* ^id8: Subtree Group {"stroke": "#e87a90", "padding": 16}
- > [^node-2-1] <-Link position is not restricted, as long as the id can be found during rendering-> [^id8]

`

/**
 * Convert plaintext format to MindElixirData
 *
 * Format:
 * - Root node
 *   > Note for root node
 *   - Child 1
 *     - Child 1-1 [^id1]
 *       > Line 1 of note
 *       > Line 2 of note
 *     - Child 1-2 {"color": "#e87a90", "fontSize": "18px", "fontFamily": "Arial"}
 *     - }:2 Summary of first two nodes
 *   - Child 2 [^id2]
 *     - > [^id1] <-label-> [^id2]
 *     - ] ^id1,^id2: Group label {"stroke": "#e87a90", "padding": 16}
 *     - ]* ^id1: Subtree group label
 *
 * When the plaintext contains more than one top-level node, a synthetic root
 * node is automatically created to wrap them as first-level children.
 *
 * @param plaintext - The plaintext string to convert
 * @param rootName - Optional name for the synthetic root node when multiple
 *   top-level nodes are detected (defaults to 'Root')
 * @returns MindElixirData object
 */
export function plaintextToMindElixir(plaintext: string, rootName = 'Root'): MindElixirData {
  const lines = plaintext.split(/\r?\n/).filter(line => line.trim())

  if (lines.length === 0) {
    throw new Error('Failed to parse plaintext: no root node found')
  }

  const context: ParseContext = {
    arrowLines: [],
    groupLines: [],
    nodeIdMap: new Map(),
  }

  const summaries: Summary[] = []

  // Stack tracks the current ancestry path: each entry holds the indent level and the node
  const stack: { indent: number; node: NodeObj }[] = []
  // Collect top-level nodes
  const topLevelNodes: NodeObj[] = []

  // Single pass: iterate through all lines once
  for (const line of lines) {
    const indent = getIndent(line)
    const parsed = parseLine(line)

    // Pop the stack until we find the parent for this indent level
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop()
    }

    const parent = stack.length > 0 ? stack[stack.length - 1].node : null
    const parentChildren = parent ? (parent.children ??= []) : topLevelNodes

    if (parsed.type === 'arrow') {
      context.arrowLines.push({
        arrow: parsed.arrow,
        parentId: parent?.id ?? null,
        index: parentChildren.length,
      })
      continue
    }

    if (parsed.type === 'group') {
      context.groupLines.push({
        group: parsed.group,
        parentId: parent?.id ?? null,
        index: parentChildren.length,
      })
      continue
    }

    if (parsed.type === 'summary') {
      const summary = parseSummary(parsed.content, parentChildren, parent?.id ?? '')
      if (summary) summaries.push(summary)
      continue
    }

    if (parsed.type === 'note') {
      if (parent) {
        parent.note = parent.note === undefined ? parsed.content : `${parent.note}\n${parsed.content}`
      } else {
        console.warn(`[plaintext] Note line has no parent node, ignored: ${line}`)
      }
      continue
    }

    // Create node
    const nodeId = generateUUID()
    const node: NodeObj = {
      topic: parsed.topic,
      id: nodeId,
    }

    if (parsed.style) {
      node.style = parsed.style
    }

    if (parsed.refId) {
      context.nodeIdMap.set(parsed.refId, nodeId)
      node.metadata = { refId: parsed.refId } as NodePlaintextMeta
    }

    // Attach to parent or top-level
    parentChildren.push(node)

    // Push onto stack so subsequent deeper lines become children of this node
    stack.push({ indent, node })
  }

  if (topLevelNodes.length === 0) {
    throw new Error('Failed to parse plaintext: no root node found')
  }

  // If there are multiple top-level nodes, wrap them under a synthetic root
  let rootNode: NodeObj
  if (topLevelNodes.length === 1) {
    rootNode = topLevelNodes[0]
  } else {
    rootNode = {
      topic: rootName,
      id: generateUUID(),
      children: topLevelNodes,
    }
  }

  // Process arrows (deferred because they depend on nodeIdMap which is built during the pass)
  const arrows = context.arrowLines.map(({ arrow, parentId, index }) => {
    // parseArrow keeps the raw reference ids; resolve them to real node ids now
    arrow.from = context.nodeIdMap.get(arrow.from) ?? arrow.from
    arrow.to = context.nodeIdMap.get(arrow.to) ?? arrow.to
    arrow.metadata = { parentId, index } as ArrowPlaintextMeta
    return arrow
  })

  // Process groups (deferred because they depend on nodeIdMap which is built during the pass)
  const groups = context.groupLines.map(({ group, parentId, index }) => {
    group.nodeIds = Array.from(new Set(group.nodeIds.map(id => context.nodeIdMap.get(id) ?? id)))
    group.metadata = { parentId, index } as GroupPlaintextMeta
    return group
  })

  return {
    nodeData: rootNode,
    arrows: arrows.length > 0 ? arrows : undefined,
    summaries: summaries.length > 0 ? summaries : undefined,
    groups: groups.length > 0 ? groups : undefined,
  }
}

function getIndent(line: string): number {
  const match = line.match(/^(\s*)/)
  return match ? match[1].length : 0
}

function parseStyleObject(styleStr: string): NodeObj['style'] | null {
  try {
    // Style must be a valid JSON object with double-quoted keys, e.g.
    // {"color": "#e87a90", "fontSize": "16px"}. The enclosing {...} is required
    // (the plaintext parser only treats a trailing {...} block as style).
    return JSON.parse(styleStr)
  } catch {
    // Previously a failed parse was silently ignored. Warn so the user knows
    // why their style did not take effect (keys must be double-quoted JSON).
    console.warn(`[plaintext] Invalid node style (must be valid JSON), ignored: ${styleStr}`)
    return null
  }
}

/** Inverse of `escapeTopic`: restore escaped line breaks, backslashes and structural markers. */
const unescapeTopic = (topic: string): string => topic.replace(/\\(n|\\|>|\}|\]|\[)/g, (_match, ch) => (ch === 'n' ? '\n' : ch))

const unescapeGroupLabel = (label: string): string => label.replace(/\\(n|\\|\{)/g, (_match, ch) => (ch === 'n' ? '\n' : ch))

// A backslash escapes the marker unless it is itself escaped.
function isEscaped(text: string, index: number): boolean {
  let backslashes = 0
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) backslashes++
  return backslashes % 2 === 1
}

function parseLine(line: string): ParsedLine {
  const trimmedStart = line.trimStart()

  // Note: indented blockquote line without a leading `- ` (e.g. `  > note` or `  >`).
  // Checked before stripping `- ` so arrows (`- > [...]`) and topics starting with
  // `>` (`- > quoted` / `- \> quoted`) keep their existing behavior.
  if (trimmedStart.startsWith('>')) {
    return { type: 'note', content: trimmedStart.replace(/^> ?/, '') }
  }

  const trimmed = trimmedStart.trimEnd()

  // First remove the leading dash to get the actual content
  const content = trimmed.replace(/^-\s*/, '')

  // Arrow: > [^id1] <-label-> [^id2]
  // Only a line that matches the full arrow grammar is an arrow. A topic that
  // merely starts with `>` (e.g. "> quoted reply") must fall through and be
  // parsed as a node instead of being silently dropped.
  if (content.startsWith('>')) {
    const arrow = parseArrow(content.substring(1).trim())
    if (arrow) return { type: 'arrow', arrow }
  } else if (content.startsWith('}')) {
    // Summary: }:2 label or } label
    return { type: 'summary', content: content.substring(1).trim() }
  } else if (content.startsWith(']')) {
    // Group: ] ^id1,^id2: label {...} or ]* ^id1,^id2: label {...}
    const group = parseGroup(content)
    if (group) return { type: 'group', group }
  }

  // Regular node: Node text [^id] {color: #hex}
  let nodeContent = content
  let refId: string | undefined
  let style: NodeObj['style'] | undefined

  // Extract style. Must be valid JSON with double-quoted keys, e.g.
  // {"color": "#hex", "fontSize": "16px", "fontFamily": "Arial"}. Keys without
  // quotes are not valid JSON and will be ignored (a warning is logged).
  // We match from the end to avoid matching braces inside MathJax or normal text
  const styleMatch = nodeContent.match(/\s*(\{[^}]+\})\s*$/)
  if (styleMatch) {
    const parsedStyle = parseStyleObject(styleMatch[1])
    if (parsedStyle) {
      style = parsedStyle
      nodeContent = nodeContent.substring(0, nodeContent.length - styleMatch[0].length).trim()
    }
  }

  // Extract reference ID: [^id]
  // We match from the end to avoid matching footnotes inside the topic text
  const refMatch = nodeContent.match(/\s*\[\^([\w-]+)\]\s*$/)
  if (refMatch && !isEscaped(nodeContent, nodeContent.lastIndexOf('[^'))) {
    refId = refMatch[1]
    nodeContent = nodeContent.substring(0, nodeContent.length - refMatch[0].length).trim()
  }

  const topic = unescapeTopic(nodeContent)

  return {
    type: 'node',
    topic,
    refId,
    style,
  }
}

function parseArrow(content: string): Arrow | null {
  // Bidirectional: [^id1] (x,y) <-label-> (x,y) [^id2]
  // The label keeps its raw text (including `-`) and is resolved against the
  // surrounding ref ids, hence the greedy `[\s\S]*` instead of `[^-]*`.
  const bidirectionalMatch = content.match(
    /^\[\^([\w-]+)\](?:\s*\(([\d.-]+),([\d.-]+)\))?\s*<-([\s\S]*)->(?:\s*\(([\d.-]+),([\d.-]+)\))?\s*\[\^([\w-]+)\]$/
  )
  if (bidirectionalMatch) {
    const fromRefId = bidirectionalMatch[1]
    const d1x = bidirectionalMatch[2]
    const d1y = bidirectionalMatch[3]
    const label = bidirectionalMatch[4].trim()
    const d2x = bidirectionalMatch[5]
    const d2y = bidirectionalMatch[6]
    const toRefId = bidirectionalMatch[7]

    return {
      id: generateUUID(),
      label,
      from: fromRefId,
      to: toRefId,
      delta1: d1x && d1y ? { x: Number(d1x), y: Number(d1y) } : undefined,
      delta2: d2x && d2y ? { x: Number(d2x), y: Number(d2y) } : undefined,
      bidirectional: true,
    } as Arrow
  }

  // Forward: [^id1] (x,y) >-label-> (x,y) [^id2]
  const forwardMatch = content.match(
    /^\[\^([\w-]+)\](?:\s*\(([\d.-]+),([\d.-]+)\))?\s*>-([\s\S]*)->(?:\s*\(([\d.-]+),([\d.-]+)\))?\s*\[\^([\w-]+)\]$/
  )
  if (forwardMatch) {
    const fromRefId = forwardMatch[1]
    const d1x = forwardMatch[2]
    const d1y = forwardMatch[3]
    const label = forwardMatch[4].trim()
    const d2x = forwardMatch[5]
    const d2y = forwardMatch[6]
    const toRefId = forwardMatch[7]

    return {
      id: generateUUID(),
      label,
      from: fromRefId,
      to: toRefId,
      delta1: d1x && d1y ? { x: Number(d1x), y: Number(d1y) } : undefined,
      delta2: d2x && d2y ? { x: Number(d2x), y: Number(d2y) } : undefined,
    } as Arrow
  }

  return null
}

function parseSummary(content: string, siblings: NodeObj[], parentId: string): Summary | null {
  // Format: :2 label or just label
  const countMatch = content.match(/^:(\d+)\s+(.*)/)

  let count: number
  let label: string

  if (countMatch) {
    count = parseInt(countMatch[1], 10)
    label = countMatch[2]
  } else {
    count = siblings.length
    label = content.trim()
  }

  if (siblings.length === 0 || count === 0) {
    return null
  }

  const nodesToSummarize = siblings.slice(-count)
  const start = siblings.indexOf(nodesToSummarize[0])
  const end = siblings.indexOf(nodesToSummarize[nodesToSummarize.length - 1])

  return {
    id: generateUUID(),
    label,
    parent: parentId,
    start,
    end,
  }
}

function parseGroup(content: string): Group | null {
  // Format: ] ^id1,^id2: label {"stroke": "#hex", "padding": 16}
  // With subtree: ]* ^id1,^id2: label {"stroke": "#hex"}
  // Without label: ] ^id1,^id2 or ] ^id1,^id2 {"stroke": "#hex"}
  const match = content.match(/^\](\*)?\s+(\^[\w-]+(?:\s*,\s*\^[\w-]+)*)(?:\s*:\s*([\s\S]*)|\s+(\{[^}]+\}))?$/)
  if (!match) return null

  const nodeIds = match[2].split(',').map(part => part.trim().slice(1))
  let includeSubtree: boolean | undefined = match[1] === '*' ? true : undefined
  let rest = (match[3] ?? '').trim()
  let padding: number | undefined
  let style: GroupStyle | undefined

  const applyOptions = (optionsStr: string): boolean => {
    const parsed = parseGroupOptions(optionsStr)
    if (!parsed) return false
    if (typeof parsed.padding === 'number') {
      padding = parsed.padding
    }
    if (includeSubtree === undefined && typeof parsed.includeSubtree === 'boolean') {
      includeSubtree = parsed.includeSubtree
    }
    const { padding: _p, includeSubtree: _i, ...restStyle } = parsed
    if (Object.keys(restStyle).length > 0) {
      style = restStyle as GroupStyle
    }
    return true
  }

  if (match[4]) {
    applyOptions(match[4])
  } else {
    const jsonMatch = rest.match(/(?:^|\s)(\{[^}]+\})\s*$/)
    if (jsonMatch && applyOptions(jsonMatch[1])) {
      rest = rest.substring(0, rest.length - jsonMatch[0].length).trim()
    }
  }

  return {
    id: generateUUID(),
    label: unescapeGroupLabel(rest),
    nodeIds,
    ...(includeSubtree !== undefined ? { includeSubtree } : {}),
    ...(padding !== undefined ? { padding } : {}),
    ...(style ? { style } : {}),
  }
}

function parseGroupOptions(optionsStr: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(optionsStr)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return null
  } catch {
    console.warn(`[plaintext] Invalid group options (must be valid JSON), ignored: ${optionsStr}`)
    return null
  }
}
