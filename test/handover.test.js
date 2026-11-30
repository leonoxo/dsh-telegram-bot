import './setup-home.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { forgetWithdrawn, noteHandedOver, restoreLost } from '../src/handover.js'

const principal = { kind: 'telegram-user', channel: 'telegram', id: '42', name: 'Ana' }

/** An agent whose inbox and log the test sets; `followup` queues like DSH. */
function fakeAgent() {
  return {
    events: [],
    inbox: { nextStep: [], nextTurn: [] },
    followed: [],
    followup(message) { this.followed.push(message); this.inbox.nextTurn.push(message) },
    session: { id: 's', snapshotEvents() { return this.owner.events } },
  }
}

function agentWithLog() {
  const agent = fakeAgent()
  agent.session.owner = agent
  return agent
}

const recorded = (rpcId) => ({ type: 'user/message', data: { source: { kind: 'user', rpcId } } })

test('a message a cancelled turn took but never recorded is handed back once, as it was sent', () => {
  const chat = {}
  const agent = agentWithLog()
  noteHandedOver(chat, 'telegram:100:7', { text: 'just the second one', attachments: [], principal, clientTimeZone: 'Europe/Berlin' })
  // The turn claimed it from the inbox and was stopped before its first step.
  const first = restoreLost(chat, agent, { kind: 'aborted', reason: { kind: 'user' } })
  assert.deepEqual(first, { restored: ['telegram:100:7'], failed: [] })
  const [message] = agent.followed
  assert.deepEqual(message.content, [{ type: 'text', text: 'just the second one' }])
  assert.deepEqual(message.source, { kind: 'user', rpcId: 'telegram:100:7', clientTimeZone: 'Europe/Berlin', principal })
  // While it waits in the inbox nothing more happens.
  assert.deepEqual(restoreLost(chat, agent, { kind: 'aborted' }), { restored: [], failed: [] })
  assert.equal(agent.followed.length, 1)
  // Lost a second time: reported, not looped.
  agent.inbox.nextTurn.length = 0
  assert.deepEqual(restoreLost(chat, agent, { kind: 'error' }), { restored: [], failed: ['telegram:100:7'] })
  assert.equal(agent.followed.length, 1)
  assert.equal(chat.handedOver.size, 0)
})

test('recorded messages are forgotten and pending ones kept, at any turn end', () => {
  const chat = {}
  const agent = agentWithLog()
  noteHandedOver(chat, 'telegram:100:1', { text: 'seen' })
  noteHandedOver(chat, 'telegram:100:2', { text: 'waiting' })
  agent.events.push(recorded('telegram:100:1'))
  agent.inbox.nextStep.push({ id: 'x', source: { kind: 'user', rpcId: 'telegram:100:2' } })
  assert.deepEqual(restoreLost(chat, agent, { kind: 'aborted' }), { restored: [], failed: [] })
  assert.deepEqual([...chat.handedOver.keys()], ['telegram:100:2'])
})

test('a turn that completed never hands anything back', () => {
  const chat = {}
  const agent = agentWithLog()
  noteHandedOver(chat, 'telegram:100:3', { text: 'removed in the Web UI' })
  assert.deepEqual(restoreLost(chat, agent, { kind: 'completed' }), { restored: [], failed: [] })
  assert.equal(agent.followed.length, 0)
  assert.equal(chat.handedOver.size, 0)
})

test('/clear forgets what it withdrew', () => {
  const chat = {}
  const agent = agentWithLog()
  noteHandedOver(chat, 'telegram:100:4', { text: 'dropped on purpose' })
  forgetWithdrawn(chat, agent)
  assert.deepEqual(restoreLost(chat, agent, { kind: 'aborted' }), { restored: [], failed: [] })
})
