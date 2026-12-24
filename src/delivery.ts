import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Notification as CustomerNotification, Role } from './domain/types'
import { useWorkspace } from './store'

export type PushState = NotificationPermission | 'unsupported'

/** Whether this browser may show notifications on the device. */
export const pushState = (): PushState =>
  'Notification' in window && 'serviceWorker' in navigator ? Notification.permission : 'unsupported'

/** Asks for permission when the browser still needs it. Call it from a tap. */
export async function allowPush(): Promise<PushState> {
  if (pushState() === 'default') await Notification.requestPermission()
  return pushState()
}

/** Shows one notification on the device. Resolves to false when the browser would not. */
export async function showOnDevice(message: { id: string; title: string; body: string; href: string; silent: boolean }) {
  if (pushState() !== 'granted') return false
  try {
    await navigator.serviceWorker.register('/notify-sw.js')
    const worker = await navigator.serviceWorker.ready
    await worker.showNotification(message.title, {
      body: message.body,
      tag: message.id,
      icon: '/notify-icon.png',
      silent: message.silent,
      data: { href: message.href },
    })
    return true
  } catch {
    return false
  }
}

let audio: AudioContext | undefined

/** Browsers only allow sound after the first tap or key press, so that is when it gets ready. */
function readySound() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
  } catch {
    // No sound in this browser. Notifications still arrive.
  }
}

/** A short two-note chime. Resolves to false when the browser has sound blocked. */
export async function playChime() {
  if (!audio) return false
  if (audio.state === 'suspended') await Promise.race([audio.resume(), new Promise((done) => setTimeout(done, 300))])
  if (audio.state !== 'running') return false
  for (const [frequency, delay] of [
    [784, 0],
    [1047, 0.16],
  ]) {
    const start = audio.currentTime + delay
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    tone.frequency.value = frequency
    volume.gain.setValueAtTime(0.0001, start)
    volume.gain.exponentialRampToValueAtTime(0.22, start + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.5)
    tone.connect(volume).connect(audio.destination)
    tone.start(start)
    tone.stop(start + 0.55)
  }
  return true
}

/** Delivers each new customer notification the way the customer chose, while the app is open. */
export function useDelivery(role: Role) {
  const notifications = useWorkspace((state) => state.ws.notifications)
  const flash = useWorkspace((state) => state.flash)
  const navigate = useNavigate()
  const seen = useRef<Set<string>>(undefined)
  const banner = useRef<CustomerNotification>(undefined)

  useEffect(() => {
    window.addEventListener('click', readySound)
    window.addEventListener('keydown', readySound)
    return () => {
      window.removeEventListener('click', readySound)
      window.removeEventListener('keydown', readySound)
    }
  }, [])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    function open({ data }: MessageEvent) {
      if (typeof data?.href === 'string' && data.href.startsWith('/customer/')) navigate(data.href)
    }
    navigator.serviceWorker.addEventListener('message', open)
    return () => navigator.serviceWorker.removeEventListener('message', open)
  }, [navigate])

  useEffect(() => {
    const all = Object.values(notifications).filter((item) => item.role === 'customer')
    // What was already there when the app opened, or before a reset, is not news.
    if (!seen.current || !all.length) {
      seen.current = new Set(all.map((item) => item.id))
      return
    }
    const known = seen.current
    const fresh = all.filter((item) => !known.has(item.id)).sort((a, b) => a.createdAt - b.createdAt)
    for (const item of fresh) known.add(item.id)
    const latest = fresh.filter((item) => !item.read).slice(-3)
    const newest = latest.at(-1)
    if (!newest) return
    banner.current = newest
    const hidden = document.visibilityState === 'hidden'
    for (const item of latest) if (item.push) void showOnDevice({ ...item, silent: !hidden || !item.sound })
    // In the background the device makes its own sound for the pop-up.
    if (latest.some((item) => item.sound && !(hidden && item.push && pushState() === 'granted'))) void playChime()
  }, [notifications])

  // The banner belongs to the customer's screens, so it waits while another view is open.
  useEffect(() => {
    const item = banner.current
    if (role !== 'customer' || !item) return
    banner.current = undefined
    if (notifications[item.id]?.read === false) flash(item.title, 'alert', { detail: item.body, href: item.href })
  }, [notifications, role, flash])
}
