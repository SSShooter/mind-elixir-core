import type { MindElixirData, NodeObj } from '../types'
import type { Arrow } from '../arrow'
import type { Group } from '../group'
import type { Summary } from '../summary'
import type { NodePlaintextMeta, ArrowPlaintextMeta, GroupPlaintextMeta } from './plaintextToMindElixir'

type PtElement = { type: 'arrow'; arrow: Arrow } | { type: 'group'; group: Group } | { type: 'summary'; summary: Summary }

class PtTree {
  node: NodeObj
  children: PtTree[] = []
  // slots[i] represents elements that appear *before* children[i]
  // slots[children.length] represents elements that appear *after* all children
  slots: PtElement[][]

  constructor(node: NodeObj) {
    this.node = node
    const childLen = node.children?.length ?? 0
    this.slots = Array.from({ length: childLen + 1 }, () => [])
  }
}

/**
 * Escape a topic so it survives the line-based format:
 * - `\` and line breaks have syntactic meaning (escape sequences / record separator)
 * - a leading `>`, `}` or `]` would turn the whole line into an arrow, summary, or group record
 * - a trailing `[^id]` would be interpreted as a reference ID
 *
 * Structural markers are escaped after literal backslashes.
 */
export const escapeTopic = (topic: string): string =>
  topic
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/(\[\^[\w-]+\])(?=\s*$)/, '\\$1')
    .replace(/^(\s*)([>}\]])/, '$1\\$2')

// An opening brace in a label must not start a group options block.
const escapeGroupLabel = (label: string): string => label.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/\{/g, '\\{')

function formatGroup(group: Group, getRefId: (id: string) => string): string {
  const prefix = group.includeSubtree ? ']*' : ']'
  const refs = group.nodeIds.map(id => `^${getRefId(id)}`).join(',')
  const parts = [prefix]
  if (group.label) {
    parts.push(`${refs}: ${escapeGroupLabel(group.label)}`)
  } else {
    parts.push(refs)
  }
  const options: Record<string, unknown> = {}
  if (group.padding !== undefined) options.padding = group.padding
  if (group.style) Object.assign(options, group.style)
  if (Object.keys(options).length > 0) {
    parts.push(JSON.stringify(options))
  }
  return `- ${parts.join(' ')}`
}

/**
 * Convert MindElixirData back to plaintext format
 *
 * @param data - The MindElixirData object to convert
 * @returns Plaintext string
 */
export function mindElixirToPlaintext(data: MindElixirData): string {
  const { nodeData, arrows = [], summaries = [], groups = [] } = data

  const treeMap = new Map<string, PtTree>()

  // 1. Build plaintext node tree
  function buildTree(n: NodeObj): PtTree {
    const tree = new PtTree(n)
    treeMap.set(n.id, tree)
    if (n.children) {
      tree.children = n.children.map(buildTree)
    }
    return tree
  }

  const rootTree = buildTree(nodeData)

  const rootArrows: Arrow[] = []
  const rootGroups: Group[] = []
  const referencedIds = new Set<string>()

  // 2. Insert arrows into plaintext nodes
  for (const arrow of arrows) {
    referencedIds.add(arrow.from)
    referencedIds.add(arrow.to)

    const meta = arrow.metadata as ArrowPlaintextMeta | undefined
    const parentId = meta?.parentId
    const index = meta?.index ?? Infinity

    if (!parentId) {
      rootArrows.push(arrow)
      continue
    }

    const parentTree = treeMap.get(parentId)
    if (parentTree) {
      const slotIndex = Math.min(index, parentTree.children.length)
      parentTree.slots[slotIndex].push({ type: 'arrow', arrow })
    } else {
      rootArrows.push(arrow)
    }
  }

  // 2b. Insert groups into plaintext nodes
  for (const group of groups) {
    if (group.nodeIds.length === 0) continue
    for (const id of group.nodeIds) {
      referencedIds.add(id)
    }

    const meta = group.metadata as GroupPlaintextMeta | undefined
    const parentId = meta?.parentId
    const index = meta?.index ?? Infinity

    if (!parentId) {
      rootGroups.push(group)
      continue
    }

    const parentTree = treeMap.get(parentId)
    if (parentTree) {
      const slotIndex = Math.min(index, parentTree.children.length)
      parentTree.slots[slotIndex].push({ type: 'group', group })
    } else {
      rootGroups.push(group)
    }
  }

  // 3. Insert summaries into plaintext nodes
  for (const summary of summaries) {
    const parentTree = treeMap.get(summary.parent)
    if (parentTree) {
      // Summary of [start, end] is placed AFTER the child at `end`
      // which corresponds to slot `end + 1`
      const slotIndex = Math.min(summary.end + 1, parentTree.children.length)
      parentTree.slots[slotIndex].push({ type: 'summary', summary })
    }
  }

  function getRefId(id: string): string {
    const meta = treeMap.get(id)?.node.metadata as NodePlaintextMeta | undefined
    return meta?.refId ?? id
  }

  const lines: string[] = []

  // 4. Traverse and convert to string
  function dump(tree: PtTree, depth: number) {
    const indent = '  '.repeat(depth)
    const childIndent = '  '.repeat(depth + 1)

    // Node itself
    const meta = tree.node.metadata as NodePlaintextMeta | undefined
    // A topic is allowed to contain line breaks (Shift+Enter while editing),
    // but a newline is also this format's record separator — writing it raw
    // would make the remainder a sibling line and corrupt the hierarchy.
    const parts = [escapeTopic(tree.node.topic)]

    const refId = meta?.refId ?? (referencedIds.has(tree.node.id) ? tree.node.id : undefined)
    if (refId) parts.push(`[^${refId}]`)

    if (tree.node.style && Object.keys(tree.node.style).length > 0) {
      parts.push(JSON.stringify(tree.node.style))
    }
    lines.push(`${indent}- ${parts.join(' ')}`)

    if (tree.node.note) {
      for (const noteLine of tree.node.note.split(/\r?\n/)) {
        lines.push(noteLine === '' ? `${childIndent}>` : `${childIndent}> ${noteLine}`)
      }
    }

    // Slots and children
    for (let i = 0; i <= tree.children.length; i++) {
      for (const el of tree.slots[i]) {
        if (el.type === 'arrow') {
          const a = el.arrow
          const connector = a.bidirectional ? `<-${a.label ?? ''}->` : `>-${a.label ?? ''}->`
          const d1 = a.delta1 ? ` (${a.delta1.x},${a.delta1.y})` : ''
          const d2 = a.delta2 ? ` (${a.delta2.x},${a.delta2.y})` : ''
          lines.push(`${childIndent}- > [^${getRefId(a.from)}]${d1} ${connector}${d2} [^${getRefId(a.to)}]`)
        } else if (el.type === 'group') {
          lines.push(`${childIndent}${formatGroup(el.group, getRefId)}`)
        } else if (el.type === 'summary') {
          const s = el.summary
          const count = s.end - s.start + 1
          const countAnnotation = count === tree.children.length ? '' : `:${count} `
          lines.push(`${childIndent}- }${countAnnotation}${s.label}`)
        }
      }

      if (i < tree.children.length) {
        dump(tree.children[i], depth + 1)
      }
    }
  }

  dump(rootTree, 0)

  // Emit root-level arrows
  for (const a of rootArrows) {
    const connector = a.bidirectional ? `<-${a.label ?? ''}->` : `>-${a.label ?? ''}->`
    const d1 = a.delta1 ? ` (${a.delta1.x},${a.delta1.y})` : ''
    const d2 = a.delta2 ? ` (${a.delta2.x},${a.delta2.y})` : ''
    lines.push(`- > [^${getRefId(a.from)}]${d1} ${connector}${d2} [^${getRefId(a.to)}]`)
  }

  // Emit root-level groups
  for (const g of rootGroups) {
    lines.push(formatGroup(g, getRefId))
  }

  return lines.join('\n') + '\n'
}
