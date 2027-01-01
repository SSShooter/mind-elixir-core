import { test, expect } from './mind-elixir-test'
import { plaintextToMindElixir, type NodePlaintextMeta } from '../src/utils/plaintextToMindElixir'
import { mindElixirToPlaintext } from '../src/utils/mindElixirToPlaintext'

test('Parse plaintext with MathJax and styles', () => {
  const plaintext = [
    '- Root Node',
    '  - $x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$',
    '  - 勾股定理: $a^2 + b^2 = c^2$',
    '  - Child Node 3-3 [^id5] {"fontFamily": "Arial", "fontWeight": "bold"}',
    '  - Node with ID [^node-1]',
    '  - Node with style {"color": "red"}',
    '  - Edge case {2a} is not style',
  ].join('\n')

  const result = plaintextToMindElixir(plaintext)

  const children = result.nodeData.children!
  expect(children.length).toBe(6)

  // MathJax equation
  expect(children[0].topic).toBe('$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$')
  expect(children[0].style).toBeUndefined()

  // Chinese MathJax equation
  expect(children[1].topic).toBe('勾股定理: $a^2 + b^2 = c^2$')
  expect(children[1].style).toBeUndefined()

  // Node with refId and style
  expect(children[2].topic).toBe('Child Node 3-3')
  expect(children[2].style).toEqual({ fontFamily: 'Arial', fontWeight: 'bold' })
  expect((children[2].metadata as NodePlaintextMeta)?.refId).toBe('id5')

  // Node with ID
  expect(children[3].topic).toBe('Node with ID')
  expect((children[3].metadata as NodePlaintextMeta)?.refId).toBe('node-1')

  // Node with style
  expect(children[4].topic).toBe('Node with style')
  expect(children[4].style).toEqual({ color: 'red' })

  // Edge case
  expect(children[5].topic).toBe('Edge case {2a} is not style')
  expect(children[5].style).toBeUndefined()
})

test('A topic containing a line break survives the round-trip', () => {
  // Shift+Enter keeps line breaks inside a topic, but a newline is also this
  // format's record separator — writing it raw turns the remainder into a
  // top-level line, which then triggers the synthetic-root path and shifts the
  // whole tree down one level.
  const data = {
    nodeData: {
      id: 'root',
      topic: 'root',
      children: [
        { id: 'a', topic: 'first\nsecond' },
        { id: 'b', topic: 'plain' },
      ],
    },
  }

  const plaintext = mindElixirToPlaintext(data as any)
  expect(plaintext).not.toContain('first\nsecond')

  const back = plaintextToMindElixir(plaintext)
  expect(back.nodeData.topic).toBe('root')
  expect(back.nodeData.children?.map(c => c.topic)).toEqual(['first\nsecond', 'plain'])
})

test('Backslashes are not swallowed by the escaping', () => {
  const plaintext = ['- root', '  - path\\\\to\\\\file', '  - tail\\nslash'].join('\n')
  const result = plaintextToMindElixir(plaintext)
  expect(result.nodeData.children?.map(c => c.topic)).toEqual(['path\\to\\file', 'tail\nslash'])
})

test('Literal reference-like suffixes survive plaintext round-trip', () => {
  const topics = ['Read [^note]', '[^solo]', String.raw`path\[^tag]`]
  const data = {
    nodeData: {
      id: 'root',
      topic: 'Root',
      children: topics.map((topic, i) => ({ id: String(i), topic })),
    },
  }
  const text = mindElixirToPlaintext(data as any)
  const back = plaintextToMindElixir(text)
  expect(back.nodeData.children?.map(node => node.topic)).toEqual(topics)
  expect(back.nodeData.children?.every(node => !node.metadata)).toBe(true)
  expect(mindElixirToPlaintext(back)).toBe(text)
})

test('An escaped reference suffix is literal but unescaped metadata still works', () => {
  const data = plaintextToMindElixir(
    ['- Root', String.raw`  - Read \[^note]`, String.raw`  - Path\\[^actual] {"color":"red"}`].join('\n')
  )
  const [literal, referenced] = data.nodeData.children!
  expect(literal.topic).toBe('Read [^note]')
  expect(literal.metadata).toBeUndefined()
  expect(referenced.topic).toBe('Path\\')
  expect((referenced.metadata as NodePlaintextMeta).refId).toBe('actual')
  expect(referenced.style).toEqual({ color: 'red' })
})

test('Topics starting with > or } and arrow labels containing - survive the round-trip', () => {
  const data = {
    nodeData: {
      id: 'r',
      topic: 'Root',
      children: [
        { id: 'a', topic: '> quoted reply', children: [{ id: 'a1', topic: 'sub' }] },
        { id: 'b', topic: '} closing brace' },
        { id: 'c', topic: 'next' },
      ],
    },
    arrows: [
      { id: 'x', label: 'follow-up', from: 'a', to: 'c' },
      { id: 'y', label: 'A->B', from: 'a', to: 'b', bidirectional: true },
    ],
  }

  const text = mindElixirToPlaintext(data as any)
  const back = plaintextToMindElixir(text)

  expect(back.nodeData.children?.map(n => n.topic)).toEqual(['> quoted reply', '} closing brace', 'next'])
  expect(back.nodeData.children?.[0].children?.map(n => n.topic)).toEqual(['sub'])
  expect(back.summaries).toBeUndefined()
  expect(back.arrows?.map(a => a.label)).toEqual(['follow-up', 'A->B'])

  // Writing the parsed data back must reproduce the exact same plaintext
  expect(mindElixirToPlaintext(back)).toBe(text)
})

test('An arrow-like line that does not match the arrow grammar is kept as a node', () => {
  const result = plaintextToMindElixir(['- root', '  - > not an arrow'].join('\n'))
  expect(result.nodeData.children?.map(n => n.topic)).toEqual(['> not an arrow'])
  expect(result.arrows).toBeUndefined()
})

test('Single-line and multi-line notes survive the round-trip', () => {
  const plaintext = [
    '- Root Node',
    '  > Root single-line note',
    '  - Child 1 [^c1] {"color": "#e87a90"}',
    '    > First line',
    '    > Second line',
    '    >',
    '    > After blank line',
    '    >   indented code line  ',
    '    > - bullet inside note',
    '    > > nested quote',
    '    > } not a summary',
    '    > [^c1] >-not an arrow-> [^c2]',
    '    - Grandchild 1-1',
    '      > Grandchild note',
    '  - Child 2 [^c2]',
    '    - > [^c1] >-Link-> [^c2]',
    '  - }:2 Summary after noted nodes',
  ].join('\n')

  const data = plaintextToMindElixir(plaintext)

  expect(data.nodeData.note).toBe('Root single-line note')
  const [child1, child2] = data.nodeData.children!
  expect(child1.topic).toBe('Child 1')
  expect(child1.style).toEqual({ color: '#e87a90' })
  expect(child1.note).toBe(
    [
      'First line',
      'Second line',
      '',
      'After blank line',
      '  indented code line  ',
      '- bullet inside note',
      '> nested quote',
      '} not a summary',
      '[^c1] >-not an arrow-> [^c2]',
    ].join('\n')
  )
  expect(child1.children?.[0].topic).toBe('Grandchild 1-1')
  expect(child1.children?.[0].note).toBe('Grandchild note')
  expect(child2.note).toBeUndefined()
  expect(data.arrows?.length).toBe(1)
  expect(data.arrows?.[0].label).toBe('Link')
  expect(data.summaries?.length).toBe(1)
  expect(data.summaries?.[0]).toMatchObject({ start: 0, end: 1, label: 'Summary after noted nodes' })

  const serialized = mindElixirToPlaintext(data)
  expect(serialized).toBe(
    [
      '- Root Node',
      '  > Root single-line note',
      '  - Child 1 [^c1] {"color":"#e87a90"}',
      '    > First line',
      '    > Second line',
      '    >',
      '    > After blank line',
      '    >   indented code line  ',
      '    > - bullet inside note',
      '    > > nested quote',
      '    > } not a summary',
      '    > [^c1] >-not an arrow-> [^c2]',
      '    - Grandchild 1-1',
      '      > Grandchild note',
      '  - Child 2 [^c2]',
      '    - > [^c1] >-Link-> [^c2]',
      '  - }Summary after noted nodes',
      '',
    ].join('\n')
  )
  const roundTripped = plaintextToMindElixir(serialized)
  expect(roundTripped.nodeData.note).toBe(data.nodeData.note)
  expect(roundTripped.nodeData.children?.[0].note).toBe(child1.note)
  expect(roundTripped.nodeData.children?.[0].children?.[0].note).toBe('Grandchild note')
  expect(mindElixirToPlaintext(roundTripped)).toBe(serialized)
})

test('Notes handle CRLF, leading/trailing empty lines, whitespace-only lines, and orphan notes', () => {
  const data = {
    nodeData: {
      id: 'root',
      topic: 'Root',
      note: '\nleading blank\n \ntrailing blank\n',
      children: [
        { id: 'a', topic: 'Empty note omitted', note: '' },
        { id: 'b', topic: 'CRLF note', note: 'line1\r\nline2' },
      ],
    },
  }

  const serialized = mindElixirToPlaintext(data as any)
  expect(serialized).not.toContain('Empty note omitted\n    >')

  const back = plaintextToMindElixir(serialized.replace(/\n/g, '\r\n'))
  expect(back.nodeData.note).toBe('\nleading blank\n \ntrailing blank\n')
  expect(back.nodeData.children?.[0].note).toBeUndefined()
  expect(back.nodeData.children?.[1].note).toBe('line1\nline2')

  // Orphan note at top level without a parent node is ignored gracefully
  const withOrphan = plaintextToMindElixir(['> orphan note', '- Root', '  > Real note'].join('\n'))
  expect(withOrphan.nodeData.topic).toBe('Root')
  expect(withOrphan.nodeData.note).toBe('Real note')
})

test('Multiple top-level nodes keep their respective notes under synthetic root', () => {
  const plaintext = ['- Top 1', '  > Note 1', '- Top 2', '  > Note 2a', '  > Note 2b'].join('\n')
  const data = plaintextToMindElixir(plaintext)
  expect(data.nodeData.topic).toBe('Root')
  expect(data.nodeData.note).toBeUndefined()
  expect(data.nodeData.children?.map(c => ({ topic: c.topic, note: c.note }))).toEqual([
    { topic: 'Top 1', note: 'Note 1' },
    { topic: 'Top 2', note: 'Note 2a\nNote 2b' },
  ])
})

test('Groups with refs, includeSubtree (*), styles, padding, and round-trip', () => {
  const plaintext = [
    '- Root',
    '  - Branch A',
    '    - Node A1 [^a1]',
    '    - Node A2 [^a2]',
    '    - ] ^a1, ^a2: Core Pair',
    '  - Branch B [^b]',
    '    - Node B1 [^b1]',
    '    - ]* ^b: Whole Branch B {"stroke": "#e87a90", "padding": 16}',
    '  - ]* ^a1,^b1: Cross Branch {"fill": "rgba(0,0,0,0.05)", "borderRadius": 12}',
    '  - ] ^a2',
    '  - ] ^a1,^a2 {"stroke": "#3366ff"}',
    '- ]* ^a1,^b: Root Level Group',
  ].join('\n')

  const data = plaintextToMindElixir(plaintext)
  const branchA = data.nodeData.children![0]
  const branchB = data.nodeData.children![1]
  const a1 = branchA.children![0]
  const a2 = branchA.children![1]
  const b1 = branchB.children![0]

  expect(data.groups?.length).toBe(6)
  expect(data.groups?.[0]).toMatchObject({
    label: 'Core Pair',
    nodeIds: [a1.id, a2.id],
  })
  expect(data.groups?.[0].includeSubtree).toBeUndefined()

  expect(data.groups?.[1]).toMatchObject({
    label: 'Whole Branch B',
    nodeIds: [branchB.id],
    includeSubtree: true,
    padding: 16,
    style: { stroke: '#e87a90' },
  })

  expect(data.groups?.[2]).toMatchObject({
    label: 'Cross Branch',
    nodeIds: [a1.id, b1.id],
    includeSubtree: true,
    style: { fill: 'rgba(0,0,0,0.05)', borderRadius: 12 },
  })

  expect(data.groups?.[3]).toMatchObject({
    label: '',
    nodeIds: [a2.id],
  })

  expect(data.groups?.[4]).toMatchObject({
    label: '',
    nodeIds: [a1.id, a2.id],
    style: { stroke: '#3366ff' },
  })

  expect(data.groups?.[5]).toMatchObject({
    label: 'Root Level Group',
    nodeIds: [a1.id, branchB.id],
    includeSubtree: true,
  })

  const serialized = mindElixirToPlaintext(data)
  expect(serialized).toBe(
    [
      '- Root',
      '  - Branch A',
      '    - Node A1 [^a1]',
      '    - Node A2 [^a2]',
      '    - ] ^a1,^a2: Core Pair',
      '  - Branch B [^b]',
      '    - Node B1 [^b1]',
      '    - ]* ^b: Whole Branch B {"padding":16,"stroke":"#e87a90"}',
      '  - ]* ^a1,^b1: Cross Branch {"fill":"rgba(0,0,0,0.05)","borderRadius":12}',
      '  - ] ^a2',
      '  - ] ^a1,^a2 {"stroke":"#3366ff"}',
      '- ]* ^a1,^b: Root Level Group',
      '',
    ].join('\n')
  )

  const roundTripped = plaintextToMindElixir(serialized)
  expect(mindElixirToPlaintext(roundTripped)).toBe(serialized)
})

test('Group edge cases: JSON includeSubtree fallback, multiline label, dedupe, and non-group topics', () => {
  const plaintext = [
    '- Root',
    '  - Child 1 [^c1]',
    '  - Child 2 [^c2]',
    '  - [TODO] Regular node',
    '  - [^1] Footnote-like topic',
    '  - ]nospace Regular node',
    '  - ] ^c1, invalid: Regular node',
    '  - ] ^c1 missing colon',
    '  - ] ^c1,^c1: Deduped {"includeSubtree": true, "stroke": "#111"}',
  ].join('\n')

  const data = plaintextToMindElixir(plaintext)
  expect(data.nodeData.children?.map(n => n.topic)).toEqual([
    'Child 1',
    'Child 2',
    '[TODO] Regular node',
    '[^1] Footnote-like topic',
    ']nospace Regular node',
    '] ^c1, invalid: Regular node',
    '] ^c1 missing colon',
  ])
  expect(data.groups?.length).toBe(1)
  expect(data.groups?.[0].nodeIds).toEqual([data.nodeData.children![0].id])
  expect(data.groups?.[0].includeSubtree).toBe(true)
  expect(data.groups?.[0].style).toEqual({ stroke: '#111' })

  // Serializing normalizes JSON includeSubtree: true to `*`
  const serialized = mindElixirToPlaintext(data)
  expect(serialized).toContain('  - ]* ^c1: Deduped {"stroke":"#111"}')

  // Topics starting with `]` or `[^` and multi-line group labels survive round-trip from MindElixirData
  const raw = {
    nodeData: {
      id: 'r',
      topic: 'Root',
      children: [
        { id: 'n1', topic: '[^1] Footnote-like topic' },
        { id: 'n2', topic: '] ^n1: Looks like a group' },
      ],
    },
    groups: [
      {
        id: 'g1',
        label: 'Line 1\nLine 2',
        nodeIds: ['n1', 'n2'],
        includeSubtree: true,
      },
    ],
  }
  const text = mindElixirToPlaintext(raw as any)
  const back = plaintextToMindElixir(text)
  expect(back.nodeData.children?.map(n => n.topic)).toEqual(['[^1] Footnote-like topic', '] ^n1: Looks like a group'])
  expect(back.groups?.length).toBe(1)
  expect(back.groups?.[0].label).toBe('Line 1\nLine 2')
  expect(back.groups?.[0].includeSubtree).toBe(true)
  expect(back.groups?.[0].nodeIds).toEqual(back.nodeData.children?.map(n => n.id))
  expect(mindElixirToPlaintext(back)).toBe(text)
})

test('Literal opening braces in group labels survive plaintext round-trip', () => {
  const groups = [
    { label: 'Phase A {"stroke":"#d00"}' },
    { label: '{"padding":16}' },
    { label: 'Planning flag {"includeSubtree":true}' },
    { label: 'Review { draft', padding: 12, style: { stroke: '#0a0' } },
    { label: 'Phase A {"stroke":"#d00"}', padding: 12, style: { stroke: '#0a0' }, includeSubtree: true },
    { label: 'Paint {"fill":"red"} {"stroke":"#d00"}' },
    { label: 'Line 1\nLine 2' },
    { label: 'path\\{"stroke":"#d00"}' },
    { label: 'path\\\\ {"stroke":"#d00"}' },
    { label: 'Этап {"stroke": "#0a0"}' },
    { label: 'Use {draft} then finalize', style: { stroke: '#0a0' } },
  ]
  const raw = {
    nodeData: {
      id: 'r',
      topic: 'Root',
      children: [
        { id: 'a', topic: 'A' },
        { id: 'b', topic: 'B' },
      ],
    },
    groups: groups.map((group, i) => ({ id: String(i), nodeIds: ['a', 'b'], ...group })),
  }

  const text = mindElixirToPlaintext(raw as any)
  const back = plaintextToMindElixir(text)
  expect(back.groups?.map(group => group.label)).toEqual(groups.map(group => group.label))
  expect(back.groups?.map(group => group.style)).toEqual(groups.map(group => group.style))
  expect(back.groups?.map(group => group.padding)).toEqual(groups.map(group => group.padding))
  expect(back.groups?.map(group => group.includeSubtree)).toEqual(groups.map(group => group.includeSubtree))
  for (const group of back.groups ?? []) {
    expect(group.nodeIds).toEqual(back.nodeData.children?.map(node => node.id))
  }
  expect(mindElixirToPlaintext(back)).toBe(text)
})

test('An escaped group label is literal but unescaped options still work', () => {
  const text = ['- Root', '  - A [^a]', '  - ] ^a: \\{"padding":16} {"stroke":"#0a0"}'].join('\n')
  const result = plaintextToMindElixir(text)
  expect(result.groups?.[0].label).toBe('{"padding":16}')
  expect(result.groups?.[0].style).toEqual({ stroke: '#0a0' })
  expect(result.groups?.[0].padding).toBeUndefined()
})
