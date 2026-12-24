import type { Workspace } from './domain/types'

const PHOTOS = 17

/** Photos are shared out in list order, so shops shown next to each other look different. */
export function shopPhoto(ws: Workspace, shopId: string) {
  return `/shops/${(Math.max(0, Object.keys(ws.shops).indexOf(shopId)) % PHOTOS) + 1}.jpg`
}
