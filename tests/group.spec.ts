import { test, expect } from './mind-elixir-test'

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control'

const data = {
  nodeData: {
    topic: 'Unconscious Mind',
    id: 'root',
    children: [
      {
        id: 'input',
        topic: 'Input',
        direction: 0 as const,
      },
      {
        id: 'feelings',
        topic: 'feelings',
        direction: 1 as const,
        children: [
          {
            id: 'thoughts',
            topic: 'thoughts',
            children: [
              {
                id: 'action',
                topic: 'action',
              },
            ],
          },
        ],
      },
    ],
  },
}

test.beforeEach(async ({ me }) => {
  await me.init(data)
})

test('Create group across root, child, and grandchild via context menu', async ({ page, me }) => {
  // Multi-select root + feelings + thoughts (excluding Input and action)
  await me.click('Unconscious Mind')
  await page.getByText('feelings', { exact: true }).click({ modifiers: [modifier], force: true })
  await page.getByText('thoughts', { exact: true }).click({ modifiers: [modifier], force: true })

  const rootBox = await page.getByText('Unconscious Mind', { exact: true }).boundingBox()
  const feelingsBox = await page.getByText('feelings', { exact: true }).boundingBox()
  const thoughtsBox = await page.getByText('thoughts', { exact: true }).boundingBox()

  // Right-click one of the selected nodes and choose Group
  await page.getByText('feelings', { exact: true }).click({ button: 'right', force: true })
  await page.locator('#cm-group').click()

  // Inline editor opens immediately for the new group title
  const editor = page.locator('#input-box')
  await expect(editor).toBeVisible()
  await page.keyboard.type('The mind')
  await page.keyboard.press('Enter')

  const groupRect = page.locator('svg.groups g.me-group rect.me-group-rect')
  const groupLabel = page.locator('.svg-label[data-type="group"]')
  await expect(groupRect).toBeVisible()
  await expect(groupLabel).toBeVisible()
  await expect(groupLabel).toHaveText('The mind')

  // Verify the frame encloses root, feelings, and thoughts
  const frameBox = await groupRect.boundingBox()
  const labelBox = await groupLabel.boundingBox()
  const expectedMinX = Math.min(rootBox!.x, feelingsBox!.x, thoughtsBox!.x)
  const expectedMaxX = Math.max(rootBox!.x + rootBox!.width, feelingsBox!.x + feelingsBox!.width, thoughtsBox!.x + thoughtsBox!.width)
  const expectedMinY = Math.min(rootBox!.y, feelingsBox!.y, thoughtsBox!.y)
  const expectedMaxY = Math.max(rootBox!.y + rootBox!.height, feelingsBox!.y + feelingsBox!.height, thoughtsBox!.y + thoughtsBox!.height)

  expect(frameBox!.x).toBeLessThanOrEqual(expectedMinX)
  expect(frameBox!.x + frameBox!.width).toBeGreaterThanOrEqual(expectedMaxX)
  expect(frameBox!.y).toBeLessThanOrEqual(expectedMinY)
  expect(frameBox!.y + frameBox!.height).toBeGreaterThanOrEqual(expectedMaxY)

  // Verify the label sits inside the frame's top header strip and strictly above enclosed nodes
  expect(labelBox!.y).toBeGreaterThanOrEqual(frameBox!.y)
  expect(labelBox!.y + labelBox!.height).toBeLessThanOrEqual(expectedMinY)

  // Verify serialized data contains the exact 3 nodeIds
  const saved = await me.getData()
  expect(saved.groups).toHaveLength(1)
  expect(saved.groups![0].label).toBe('The mind')
  expect(saved.groups![0].nodeIds).toEqual(['root', 'feelings', 'thoughts'])

  // Clicking a node inside the group still selects the node (frame does not block pointer events)
  await me.click('feelings')
  await expect(page.locator('.me-tpc.selected')).toHaveText('feelings')
})

test('Select group, show rounded highlight ring, reshape color via API, and delete with keyboard', async ({ page, me }) => {
  await page.evaluate(() => {
    const m = window['#map']
    m.createGroupFrom({
      label: 'Mind Frame',
      nodeIds: ['root', 'feelings'],
      style: { stroke: '#4dc4ff' },
    })
  })

  const groupLabel = page.locator('.svg-label[data-type="group"]')
  const highlightRect = page.locator('svg.groups g.me-group rect.me-group-highlight')
  await expect(groupLabel).toBeVisible()
  await expect(highlightRect).toBeHidden()

  // Click group label to select it
  await groupLabel.click()
  await expect(groupLabel).toHaveClass(/selected/)
  await expect(highlightRect).toBeVisible()
  expect(Number(await highlightRect.getAttribute('rx'))).toBeGreaterThan(0)

  // Reshape color via API (color picker UI is left to host applications)
  await page.evaluate(() => {
    const m = window['#map']
    m.reshapeGroup(m.groups[0], { style: { stroke: '#2ecc71' } })
  })
  await expect(page.locator('svg.groups g.me-group rect.me-group-rect')).toHaveAttribute('stroke', '#2ecc71')
  const dataAfterColor = await me.getData()
  expect(dataAfterColor.groups![0].style?.stroke).toBe('#2ecc71')

  // Edit title with F2
  await page.locator('.map-container').focus()
  await page.keyboard.press('F2')
  await expect(page.locator('#input-box')).toBeVisible()
  await page.keyboard.press(`${modifier}+a`)
  await page.keyboard.type('Renamed Frame')
  await page.keyboard.press('Enter')
  await expect(groupLabel).toHaveText('Renamed Frame')

  // Remove group with Delete
  await groupLabel.click()
  await page.keyboard.press('Delete')
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(0)
  await expect(page.locator('.svg-label[data-type="group"]')).toHaveCount(0)
})

test('Nested groups expand outward without overlapping', async ({ page }) => {
  await page.evaluate(() => {
    const m = window['#map']
    m.createGroupFrom({
      label: 'Inner',
      nodeIds: ['feelings', 'thoughts'],
    })
    m.createGroupFrom({
      label: 'Outer',
      nodeIds: ['root', 'feelings', 'thoughts'],
    })
  })

  const rects = page.locator('svg.groups g.me-group rect.me-group-rect')
  await expect(rects).toHaveCount(2)

  const innerBox = await rects.nth(0).boundingBox()
  const outerBox = await rects.nth(1).boundingBox()

  expect(outerBox!.x).toBeLessThan(innerBox!.x)
  expect(outerBox!.y).toBeLessThan(innerBox!.y)
  expect(outerBox!.x + outerBox!.width).toBeGreaterThan(innerBox!.x + innerBox!.width)
  expect(outerBox!.y + outerBox!.height).toBeGreaterThan(innerBox!.y + innerBox!.height)
})

test('Removing member nodes trims group and removes empty group', async ({ page, me }) => {
  await page.evaluate(() => {
    const m = window['#map']
    m.createGroupFrom({
      label: 'Action Group',
      nodeIds: ['thoughts', 'action'],
    })
  })

  // Delete 'action' -> group remains with only 'thoughts'
  await me.click('action')
  await page.keyboard.press('Delete')
  let saved = await me.getData()
  expect(saved.groups).toHaveLength(1)
  expect(saved.groups![0].nodeIds).toEqual(['thoughts'])

  // Delete 'thoughts' -> group becomes empty and is tidied up
  await me.click('thoughts')
  await page.keyboard.press('Delete')
  saved = await me.getData()
  expect(saved.groups).toHaveLength(0)
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(0)
})

test('Undo and redo group creation, color change, and deletion', async ({ page, me }) => {
  await page.evaluate(() => {
    const m = window['#map']
    m.createGroupFrom({
      label: 'Undoable Group',
      nodeIds: ['feelings', 'thoughts'],
      style: { stroke: '#e74c3c' },
    })
  })
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(1)

  // Reshape color
  await page.evaluate(() => {
    const m = window['#map']
    m.reshapeGroup(m.groups[0], { style: { stroke: '#2ecc71' } })
  })
  await expect(page.locator('svg.groups g.me-group rect.me-group-rect')).toHaveAttribute('stroke', '#2ecc71')

  // Focus map container before keyboard undo/redo
  await page.locator('.map-container').focus()

  // Undo color change
  await page.keyboard.press(`${modifier}+z`)
  await expect(page.locator('svg.groups g.me-group rect.me-group-rect')).toHaveAttribute('stroke', '#e74c3c')

  // Undo creation
  await page.keyboard.press(`${modifier}+z`)
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(0)
  expect((await me.getData()).groups).toHaveLength(0)

  // Redo creation
  await page.keyboard.press(`${modifier}+y`)
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(1)

  // Redo color change
  await page.keyboard.press(`${modifier}+y`)
  await expect(page.locator('svg.groups g.me-group rect.me-group-rect')).toHaveAttribute('stroke', '#2ecc71')
})

test('Collapsed member nodes hide group visually while preserving data', async ({ page, me }) => {
  await page.evaluate(() => {
    const m = window['#map']
    m.createGroupFrom({
      label: 'Deep Group',
      nodeIds: ['thoughts', 'action'],
    })
  })
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(1)

  // Collapse 'feelings' so both 'thoughts' and 'action' are hidden
  await page.evaluate(() => {
    const m = window['#map']
    m.expandNode(m.findEle('feelings'), false)
  })
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(0)
  expect((await me.getData()).groups).toHaveLength(1)

  // Expand 'feelings' again -> group reappears
  await page.evaluate(() => {
    const m = window['#map']
    m.expandNode(m.findEle('feelings'), true)
  })
  await expect(page.locator('svg.groups g.me-group')).toHaveCount(1)
})
