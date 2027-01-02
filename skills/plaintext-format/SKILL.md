---
name: Mind Elixir Plaintext Format
description: Guide for understanding and converting Mind Elixir plaintext format. Covers format specification, parsing, and conversion to Mind Elixir data structure.
---

# Mind Elixir Plaintext Format

This skill explains the Mind Elixir plaintext format specification and how to convert between it and the Mind Elixir JSON data structure. The plaintext format is ideal for human editing, AI generation, and streaming scenarios.

## 1. Format Overview

The plaintext format uses indentation-based syntax similar to Markdown lists. Each line represents a node in the mind map, and indentation (2 spaces per level) defines the hierarchy.

### Basic Structure

```text
- Root Node
  - Child Node 1
    - Child Node 1-1
    - Child Node 1-2
  - Child Node 2
    - Child Node 2-1
```

**Key Rules:**

- Root node starts with `-` (dash followed by space)
- Each child is indented by 2 spaces relative to its parent
- Each node line starts with `-` followed by a space and the topic text

### Escaping

A topic that starts with `>`, `}`, or `]` would be read as a link, summary, or group line. Escape the leading character with a backslash:

```text
- Root
  - \> quoted reply
  - \} closing brace
  - \] closing bracket
```

Backslashes (`\\`) and line breaks (`\n`) inside a topic are escaped the same way when exporting, and restored on import. A literal reference-like suffix must also be escaped, e.g. `- Read \[^note]`, to keep `Read [^note]` as the topic rather than assigning a reference ID.

## 2. Advanced Features

### 2.1 Node References (IDs)

Assign custom IDs to nodes for cross-referencing using `[^id]` syntax:

```text
- Root
  - Node A [^id1]
  - Node B [^id2]
```

**Format:** `[^customId]` at the end of the topic text.

### 2.2 Node Links

Create connections between nodes using the `>` prefix and arrow syntax:

#### Bidirectional Links

```text
- Root
  - Node A [^id1]
  - Node B [^id2]
  - > [^id1] (10,20) <-Link Label-> (-10,-20) [^id2]
```

**Format:** `> [^sourceId] (delta1X,delta1Y) <-Label-> (delta2X,delta2Y) [^targetId]`

- `(delta1X,delta1Y)`: Offset of the control point from the **start** node.
- `(delta2X,delta2Y)`: Offset of the control point from the **end** node.

> [!TIP]
> **Optional Coordinates**: When manually writing or generating plaintext (e.g., via AI), you can **omit** the `(x,y)` coordinates. Mind Elixir will automatically calculate default balanced offsets when rendering. However, when you export data back to plaintext, these coordinates will be included to preserve any manual adjustments made in the UI.

#### Unidirectional Links

```text
- Root
  - Node A [^id1]
  - Node B [^id2]
  - > [^id1] >-Forward Link-> [^id2]
```

**Formats:**

- Forward: `> [^sourceId] >-Label-> [^targetId]`

### 2.3 Node Styling

Apply inline styles using JSON-like syntax:

```text
- Root
  - Styled Node {"color": "#e87a90"}
  - Another Node {"color": "#3298db", "background": "#ecf0f1"}
```

**Format:** `{"property": "value", "property2": "value2"}` at the end of the topic text.

**Common Properties:**

- `color`: Text color (hex code)
- `background`: Background color (hex code)
- `fontSize`: Font size (number as string, e.g., "16")

### 2.4 Summary Nodes

Create summary nodes that visually group previous siblings:

```text
- Root
  - Node 1
  - Node 2
  - Node 3
  - } Summary of all above nodes
```

**Formats:**

- `} Summary text` - Summarizes all previous siblings
- `}:N Summary text` - Summarizes the previous N siblings (e.g., `}:2` for last 2 nodes)

```text
- Root
  - Node 1
  - Node 2
  - Node 3
  - }:2 Summary of Node 2 and Node 3
```

### 2.5 Node Notes

Attach single-line or multi-line notes to any node using indented blockquote lines (`>` without a leading `- `):

```text
- Root
  > Single-line note for the root node
  - Node A [^id1]
    > First line of note
    > Second line of note
    >
    > Paragraph after a blank line
    > - Bullet lists, > quotes, and } braces inside notes need no escaping
    - Child of Node A
```

**Rules:**

- Indent note lines deeper than the node they belong to (2 spaces by convention), without a leading `- `.
- Unlike links (`- > [^a] >-label-> [^b]`), note lines start directly with `>` (no `- ` prefix).
- At most one space immediately after `>` is stripped per line (CommonMark blockquote rule), so leading indentation and trailing spaces inside notes are preserved.
- Represent a blank line inside a multi-line note with a bare `>`.

### 2.6 Node Groups

Visually group one or more referenced nodes (including across branches) using the `]` prefix:

```text
- Root
  - Branch A
    - Node A1 [^a1]
    - Node A2 [^a2]
    - ] ^a1,^a2: Core Pair
  - Branch B [^b]
    - Node B1 [^b1]
    - ]* ^b: Whole Branch B {"stroke": "#e87a90", "padding": 16}
  - ]* ^a1,^b1: Cross Branch {"fill": "rgba(0,0,0,0.05)", "borderRadius": 12}
  - ] ^a2
  - ] ^a1,^a2 {"stroke": "#3366ff"}
```

**Formats:**

- `] ^id1,^id2: Label` - Group the referenced nodes with a label
- `]* ^id1: Label` - Group the referenced nodes including their subtrees (`includeSubtree: true`)
- `] ^id1,^id2` or `] ^id1,^id2 {"stroke": "#3366ff"}` - Group without a label (colon omitted)
- Optional trailing JSON object for `padding` and group style properties (e.g., `stroke`, `fill`, `borderRadius`)

**Rules:**

- Node references are comma-separated with a leading `^` (`^id1,^id2`; spaces around `,` and `:` are allowed when authoring).
- `]*` enables `includeSubtree: true` (JSON `"includeSubtree": true` is also accepted on import and normalized to `]*` on export).
- Groups can be placed at any level (including root level) as long as the referenced node IDs exist in the document.

### 2.7 Complete Example

```text
- Project Planning
  - Phase 1: Research [^phase1]
    - Market Analysis {"color": "#3298db"}
    - Competitor Study {"color": "#3298db"}
    - }:2 Research Summary
  - Phase 2: Development [^phase2]
    - Frontend {"color": "#2ecc71"}
    - Backend {"color": "#2ecc71"}
    - Testing {"color": "#f39c12"}
    - } Development Summary
  - Phase 3: Launch [^phase3]
    - Marketing
    - Deployment
  - > [^phase1] (50,0) >-Leads to-> (-50,0) [^phase2]
  - > [^phase2] >-Leads to-> [^phase3]
  - ]* ^phase1,^phase2: Core Delivery {"stroke": "#3298db", "padding": 16}
```

## 3. Conversion API

### 3.1 Plaintext to Mind Elixir Data

Mind Elixir provides a built-in converter for plaintext parsing:

```javascript
import { plaintextToMindElixir } from 'mind-elixir/plaintextConverter'

const plaintext = `
- Root Node
  - Child 1
  - Child 2
`

const mindElixirData = plaintextToMindElixir(plaintext)
// Returns MindElixirData object ready for mind.init() or mind.refresh()
```

### 3.2 Mind Elixir Data to Plaintext

You can also convert an existing mind map back to the plaintext format, which is useful for exporting and saving data:

```javascript
import { mindElixirToPlaintext } from 'mind-elixir/plaintextConverter'

const mindElixirData = mind.getAllData()
const plaintext = mindElixirToPlaintext(mindElixirData)
// Returns a string containing the mind map in plaintext format
```

### 3.3 Integration Example

```javascript
import MindElixir from 'mind-elixir'
import { plaintextToMindElixir } from 'mind-elixir/plaintextConverter'

// 1. Parse plaintext
const plaintext = `
- My Mind Map
  - Topic 1
    - Subtopic 1.1
    - Subtopic 1.2
  - Topic 2
`

const data = plaintextToMindElixir(plaintext)

// 2. Initialize Mind Elixir
const mind = new MindElixir({
  el: '#map',
  direction: MindElixir.RIGHT,
})

mind.init(data)
```

## 4. Use Cases

### 4.1 AI-Generated Mind Maps

The plaintext format is ideal for LLM generation:

```javascript
// Prompt example for AI
const prompt = `
Generate a mind map in plaintext format about "Web Development".
Use this format:
- Root Topic
  - Subtopic 1
    - Detail 1.1
  - Subtopic 2
`

// Then parse the AI response
const aiResponse = await callAI(prompt)
const data = plaintextToMindElixir(aiResponse)
mind.refresh(data)
```

### 4.2 File-Based Mind Maps

Store mind maps as `.txt` or `.md` files:

```javascript
// Load from file
const response = await fetch('/mindmaps/project.txt')
const plaintext = await response.text()
const data = plaintextToMindElixir(plaintext)
mind.init(data)
```

### 4.3 Collaborative Editing

The plaintext format is merge-friendly for version control:

```bash
# Easy to diff and merge in Git
git diff mindmap.txt
```

## 5. Error Handling

Always wrap parsing in try-catch blocks:

```javascript
function safeParse(plaintext: string): MindElixirData | null {
  try {
    return plaintextToMindElixir(plaintext)
  } catch (error) {
    console.error('Parse error:', error)
    // Return fallback data
    return {
      nodeData: {
        id: 'root',
        topic: 'Parse Error',
        children: []
      }
    }
  }
}
```

## 6. Best Practices

1. **Consistent Indentation**: Always use 2 spaces per level
2. **Unique IDs**: When using references, ensure IDs are unique within the document
3. **Link Placement**: Links can be placed anywhere, but keep them near related nodes for readability
4. **Validation**: Validate plaintext before parsing, especially for user input
5. **Streaming**: For streaming scenarios, parse incrementally and handle partial data gracefully

## 7. Format Specification Summary

| Feature            | Syntax                      | Example                       |
| ------------------ | --------------------------- | ----------------------------- |
| Node               | `- Topic`                   | `- My Node`                   |
| Node with ID       | `- Topic [^id]`             | `- Node A [^id1]`             |
| Node with Style    | `- Topic {"prop": "value"}` | `- Node {"color": "#ff0000"}` |
| Bidirectional Link | `> [^id1] (x,y) <-Label-> (x,y) [^id2]` | `> [^a] (10,20) <-connects-> (-10,-20) [^b]` |
| Forward Link       | `> [^id1] (x,y) >-Label-> (x,y) [^id2]` | `> [^a] (10,20) >-leads to-> (-10,-20) [^b]` |
| Summary (all)      | `} Summary text`            | `} Overview`                  |
| Summary (N nodes)  | `}:N Summary text`          | `}:3 Last three items`        |
| Node Note          | `> Note text` (indented, no `-`) | `  > Single or multi-line note` |
| Group              | `] ^id1,^id2: Label {opts}` | `] ^a,^b: Core Pair {"stroke": "#e87a90"}` |
| Subtree Group      | `]* ^id1: Label {opts}`     | `]* ^b: Whole Branch`         |

## 8. TypeScript Types

```typescript
import type { MindElixirData, NodeObj } from 'mind-elixir'

// Converter functions
function plaintextToMindElixir(plaintext: string): MindElixirData
function mindElixirToPlaintext(data: MindElixirData): string
```
