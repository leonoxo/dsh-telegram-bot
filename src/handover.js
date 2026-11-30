/**
 * Every Telegram message handed to DSH must reach the session as a user
 * message. DSH takes a step's input out of the inbox before the step opens
 * (its pre-step hooks run in between), and up to 0.2.2 a turn cancelled in
 * that window drops it: the message is neither pending nor recorded, so the
 * agent never sees it. Newer DSH puts it back itself (`inbox.returnClaims`);
 * then it is pending again here and nothing is done. Fork-only code, kept out
 * of `app.js`.
 */
import { randomUUID } from 'node:crypto'
import { hasRequest, inInbox } from '@soffits/dsh-plugin-sdk/channel'

/** How many handed-over messages one topic remembers until they are recorded. */
const LIMIT = 50

/** Turn endings that can leave a taken message unrecorded. */
const CUT = new Set(['aborted', 'error'])

/**
 * Remember one message handed to DSH until the session records it.
 * @param chat - topic state.
 * @param requestId - the message's request id (`source.rpcId`).
 * @param prompt - `{ text, attachments, principal, envelope, clientTimeZone }`,
 *   what it takes to hand it over again.
 */
export function noteHandedOver(chat, requestId, prompt) {
  if (typeof requestId !== 'string') return
  chat.handedOver ??= new Map()
  chat.handedOver.delete(requestId)
  chat.handedOver.set(requestId, prompt)
  while (chat.handedOver.size > LIMIT) chat.handedOver.delete(chat.handedOver.keys().next().value)
}

/**
 * Forget messages that were withdrawn on purpose (`/clear`).
 * @param chat - topic state.
 * @param agent - the session's live agent.
 */
export function forgetWithdrawn(chat, agent) {
  for (const requestId of chat.handedOver?.keys() ?? []) {
    if (!hasRequest(agent, requestId)) chat.handedOver.delete(requestId)
  }
}

/**
 * At a turn's end, find the handed-over messages DSH lost and give them back
 * to the agent as queued input, which opens a new turn for them. Recorded
 * messages are forgotten; pending ones stay remembered. A message is handed
 * back once: lost again (a turn that keeps failing before its first step), it
 * is reported instead, so a failing session cannot loop.
 * @param chat - topic state.
 * @param agent - the session's live agent.
 * @param reason - the `turn/end` reason.
 * @returns `{ restored, failed }`, request ids handed back and ids given up on.
 */
export function restoreLost(chat, agent, reason) {
  const restored = []
  const failed = []
  const remembered = chat.handedOver
  if (remembered === undefined || remembered.size === 0 || typeof agent?.followup !== 'function') return { restored, failed }
  const cut = CUT.has(reason?.kind)
  for (const [requestId, prompt] of [...remembered]) {
    if (inInbox(agent, requestId)) continue
    remembered.delete(requestId)
    if (!cut || hasRequest(agent, requestId)) continue
    if (prompt.restored === true) {
      failed.push(requestId)
      continue
    }
    agent.followup(lostMessage(requestId, prompt))
    noteHandedOver(chat, requestId, { ...prompt, restored: true })
    restored.push(requestId)
  }
  return { restored, failed }
}

/**
 * The message to hand back: the same request id, content, sender and zone,
 * under a new message id.
 */
function lostMessage(requestId, { text = '', attachments = [], principal, envelope, clientTimeZone }) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [...(text.trim().length === 0 ? [] : [{ type: 'text', text }]), ...attachments],
    source: {
      kind: 'user',
      rpcId: requestId,
      ...(clientTimeZone === undefined ? {} : { clientTimeZone }),
      ...(principal === undefined ? {} : { principal }),
      ...(envelope === undefined ? {} : { envelope }),
    },
  }
}
