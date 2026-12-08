import { describe, expect, it } from 'vitest'
import { mergeStates } from './sync'
import { seedState } from './seed'
import type { AppState, Task } from './model'

/**
 * These are the scenarios that used to lose data.
 *
 * Before migration 0006 and this merge, every one of them ended with one
 * client's entire workspace replacing the other's. The assertions below are
 * about what survives.
 */

const clone = (s: AppState): AppState => JSON.parse(JSON.stringify(s))

function withTask(s: AppState, id: string, patch: Partial<Task>): AppState {
  return { ...s, tasks: s.tasks.map(t => (t.id === id ? { ...t, ...patch } : t)) }
}

function newTask(id: string, title: string): Task {
  return {
    id,
    title,
    type: 'todo',
    categoryIds: [],
    priority: 'P1',
    status: 'next',
    source: 'manual',
    created: '2026-01-01',
  }
}

describe('two devices, different records', () => {
  it('keeps both changes', () => {
    const base = seedState()
    const [a, b] = [base.tasks[0].id, base.tasks[1].id]

    // phone completes one task
    const mine = withTask(clone(base), a, { status: 'done', completedAt: '2026-01-02' })
    // laptop renames a different one, and saves first
    const theirs = withTask(clone(base), b, { title: 'Renamed on the laptop' })

    const merged = mergeStates(base, mine, theirs)

    expect(merged.tasks.find(t => t.id === a)!.status).toBe('done')
    expect(merged.tasks.find(t => t.id === b)!.title).toBe('Renamed on the laptop')
  })

  it('does not resurrect, drop or duplicate anything else', () => {
    const base = seedState()
    const mine = withTask(clone(base), base.tasks[0].id, { title: 'Mine' })
    const theirs = withTask(clone(base), base.tasks[1].id, { title: 'Theirs' })

    const merged = mergeStates(base, mine, theirs)

    expect(merged.tasks).toHaveLength(base.tasks.length)
    expect(new Set(merged.tasks.map(t => t.id)).size).toBe(base.tasks.length)
  })
})

describe('two devices, the same record', () => {
  it('gives that one record to whoever saved second, and touches nothing else', () => {
    const base = seedState()
    const id = base.tasks[0].id
    const otherId = base.tasks[1].id

    const mine = withTask(clone(base), id, { title: 'Phone wins' })
    let theirs = withTask(clone(base), id, { title: 'Laptop got there first' })
    theirs = withTask(theirs, otherId, { title: 'Laptop also did this' })

    const merged = mergeStates(base, mine, theirs)

    // the contested record goes to the later writer — that's me
    expect(merged.tasks.find(t => t.id === id)!.title).toBe('Phone wins')
    // but their uncontested edit is untouched, which is the part that used to vanish
    expect(merged.tasks.find(t => t.id === otherId)!.title).toBe('Laptop also did this')
  })
})

describe('additions', () => {
  it('keeps tasks added on both sides at once', () => {
    const base = seedState()
    const mine = { ...clone(base), tasks: [...base.tasks, newTask('t_phone', 'Added on the phone')] }
    const theirs = { ...clone(base), tasks: [...base.tasks, newTask('t_laptop', 'Added on the laptop')] }

    const merged = mergeStates(base, mine, theirs)
    const titles = merged.tasks.map(t => t.title)

    expect(titles).toContain('Added on the phone')
    expect(titles).toContain('Added on the laptop')
  })

  it('keeps a capture a webhook filed while I was editing', () => {
    // this is the Telegram/SMS case: the server grew a capture I've never seen
    const base = seedState()
    const mine = withTask(clone(base), base.tasks[0].id, { title: 'Edited locally' })
    const theirs = clone(base)
    theirs.captures = [
      { ...base.captures[0], id: 'cap_from_telegram', text: 'sent from my phone' },
      ...base.captures,
    ]

    const merged = mergeStates(base, mine, theirs)

    expect(merged.captures.some(c => c.id === 'cap_from_telegram')).toBe(true)
    expect(merged.tasks.find(t => t.id === base.tasks[0].id)!.title).toBe('Edited locally')
  })
})

describe('deletions', () => {
  it('honours a delete I made, without disturbing their edits', () => {
    const base = seedState()
    const goneId = base.tasks[0].id
    const theirId = base.tasks[1].id

    const mine = { ...clone(base), tasks: base.tasks.filter(t => t.id !== goneId) }
    const theirs = withTask(clone(base), theirId, { title: 'Still here' })

    const merged = mergeStates(base, mine, theirs)

    expect(merged.tasks.some(t => t.id === goneId)).toBe(false)
    expect(merged.tasks.find(t => t.id === theirId)!.title).toBe('Still here')
  })

  it('does not delete something they added that I never saw', () => {
    const base = seedState()
    const mine = clone(base)
    const theirs = { ...clone(base), tasks: [...base.tasks, newTask('t_new', 'Theirs, brand new')] }

    const merged = mergeStates(base, mine, theirs)
    expect(merged.tasks.some(t => t.id === 't_new')).toBe(true)
  })
})

describe('settings', () => {
  it('merges field by field, not wholesale', () => {
    const base = seedState()

    // I changed the theme on my phone…
    const mine = clone(base)
    mine.settings = { ...mine.settings, theme: 'teal' }

    // …they changed the daily capacity on the laptop
    const theirs = clone(base)
    theirs.settings = { ...theirs.settings, dailyCapacity: base.settings.dailyCapacity + 3 }

    const merged = mergeStates(base, mine, theirs)

    expect(merged.settings.theme).toBe('teal')
    expect(merged.settings.dailyCapacity).toBe(base.settings.dailyCapacity + 3)
  })
})

describe('the audit trail', () => {
  it('unions both sides and never drops an entry', () => {
    const base = seedState()
    const entry = (id: string, ts: string) => ({
      id,
      ts,
      user: 'Craig',
      action: 'updated',
      entity: 'task',
      entityId: 'x',
      detail: id,
    })

    // dated ahead of the seed's own entries so the ordering assertion is about
    // these two, not about whatever timestamps the seed happens to carry
    const mine = { ...clone(base), audit: [entry('a_mine', '2099-01-02T10:00:00Z'), ...base.audit] }
    const theirs = { ...clone(base), audit: [entry('a_theirs', '2099-01-02T11:00:00Z'), ...base.audit] }

    const merged = mergeStates(base, mine, theirs)
    const ids = merged.audit.map(e => e.id)

    expect(ids).toContain('a_mine')
    expect(ids).toContain('a_theirs')
    expect(new Set(ids).size).toBe(ids.length) // no duplicates
    expect(merged.audit.length).toBe(base.audit.length + 2) // nothing dropped
    expect(ids.indexOf('a_theirs')).toBeLessThan(ids.indexOf('a_mine')) // newest first
  })
})

describe('project ideas (sub-list merge)', () => {
  const addIdea = (s: AppState, pid: string, idea: { id: string; text: string; created: string }): AppState => ({
    ...s,
    projects: s.projects.map(p => (p.id === pid ? { ...p, ideas: [...(p.ideas ?? []), idea] } : p)),
  })

  it('keeps an idea added on one device when the other edits the same project', () => {
    const base = seedState()
    const pid = base.projects[0].id
    // laptop adds an idea to the project
    const theirs = addIdea(clone(base), pid, { id: 'idea_x', text: 'Sponsor outreach', created: '2026-01-02' })
    // phone edits the SAME project (notes) without the idea, and saves second — this used to clobber it
    const mine = { ...clone(base), projects: clone(base).projects.map(p => (p.id === pid ? { ...p, notes: 'phone note' } : p)) }

    const merged = mergeStates(base, mine, theirs)
    const p = merged.projects.find(x => x.id === pid)!
    expect((p.ideas ?? []).some(i => i.id === 'idea_x')).toBe(true)
  })

  it('keeps ideas added on both devices', () => {
    const base = seedState()
    const pid = base.projects[0].id
    const mine = addIdea(clone(base), pid, { id: 'idea_a', text: 'A', created: '2026-01-02' })
    const theirs = addIdea(clone(base), pid, { id: 'idea_b', text: 'B', created: '2026-01-02' })

    const merged = mergeStates(base, mine, theirs)
    const ids = new Set((merged.projects.find(x => x.id === pid)!.ideas ?? []).map(i => i.id))
    expect(ids.has('idea_a')).toBe(true)
    expect(ids.has('idea_b')).toBe(true)
  })
})

describe('no baseline', () => {
  it('prefers the server copy rather than overwriting with ours', () => {
    // Without a base we cannot tell our changes from theirs. Losing our unsaved,
    // still-on-screen edit is recoverable; overwriting their saved work is not.
    const base = seedState()
    const mine = withTask(clone(base), base.tasks[0].id, { title: 'Unsaved local edit' })
    const theirs = withTask(clone(base), base.tasks[0].id, { title: 'What the server holds' })

    const merged = mergeStates(null, mine, theirs)

    expect(merged.tasks.find(t => t.id === base.tasks[0].id)!.title).toBe('What the server holds')
  })
})

/**
 * Forward-compatibility: the merge must not lose data a feature adds AFTER this file was written.
 * These add fields sync.ts has no knowledge of and assert they survive a conflict merge.
 */
describe('future features (unknown keys survive)', () => {
  // helpers that attach arbitrary new shapes without fighting the AppState type
  const add = (s: AppState, extra: Record<string, unknown>): AppState => ({ ...clone(s), ...extra } as unknown as AppState)
  const get = (s: AppState, key: string): unknown => (s as unknown as Record<string, unknown>)[key]

  it('keeps a record added to a brand-new collection the server has never seen', () => {
    const base = seedState()
    // phone adds the first "goal" (a collection that didn't exist when sync.ts was written)
    const mine = add(base, { goals: [{ id: 'g1', title: 'Launch the app' }] })
    // laptop, which also predates the feature, just edits a task and saves first
    const theirs = withTask(clone(base), base.tasks[0].id, { title: 'Laptop edit' })

    const merged = mergeStates(base, mine, theirs)

    expect(get(merged, 'goals')).toEqual([{ id: 'g1', title: 'Launch the app' }])
    expect(merged.tasks.find(t => t.id === base.tasks[0].id)!.title).toBe('Laptop edit')
  })

  it('merges records in a new collection per-record, keeping both devices additions', () => {
    const base = add(seedState(), { goals: [{ id: 'g1', title: 'Original' }] })
    const mine = add(base, { goals: [{ id: 'g1', title: 'Original' }, { id: 'g2', title: 'Added on phone' }] })
    const theirs = add(base, { goals: [{ id: 'g1', title: 'Original' }, { id: 'g3', title: 'Added on laptop' }] })

    const merged = mergeStates(base, mine, theirs)

    const ids = (get(merged, 'goals') as { id: string }[]).map(g => g.id).sort()
    expect(ids).toEqual(['g1', 'g2', 'g3'])
  })

  it('keeps a new scalar field this device changed', () => {
    const base = add(seedState(), { streakCount: 0 })
    const mine = add(base, { streakCount: 5 })          // phone bumped it
    const theirs = withTask(clone(base), base.tasks[0].id, { title: 'unrelated' }) // laptop didn't touch it

    const merged = mergeStates(base, mine, theirs)

    expect(get(merged, 'streakCount')).toBe(5)
  })

  it('keeps a field inside a new object that this device changed', () => {
    const base = add(seedState(), { onboarding: { welcomed: false, step: 1 } })
    const mine = add(base, { onboarding: { welcomed: true, step: 1 } })     // phone marks welcomed
    const theirs = add(base, { onboarding: { welcomed: false, step: 3 } })  // laptop advances the step

    const merged = mergeStates(base, mine, theirs)

    // both independent field changes survive
    expect(get(merged, 'onboarding')).toEqual({ welcomed: true, step: 3 })
  })
})
