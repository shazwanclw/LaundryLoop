import type { Notification, Result, Workspace } from './types'

export const accepted = (id?: string): Result => ({ ok: true, id })
export const rejected = (error: string): Result => ({ ok: false, error })

export function nextId(prefix: string, records: Record<string, unknown>) {
  let number = Object.keys(records).length + 1
  let id = `${prefix}-${String(number).padStart(3, '0')}`
  while (Object.hasOwn(records, id)) {
    number++
    id = `${prefix}-${String(number).padStart(3, '0')}`
  }
  return id
}

export function notify(
  ws: Workspace,
  message: Omit<Notification, 'read' | 'createdAt'> & { createdAt?: number },
) {
  if (
    ws.notifications[message.id] ||
    (message.role === 'customer' && ws.preferences.alerts[message.category] === false)
  )
    return
  ws.notifications[message.id] = {
    push: ws.preferences.push ?? false,
    sound: ws.preferences.sound ?? true,
    ...message,
    createdAt: message.createdAt ?? ws.now,
    read: false,
  }
}
