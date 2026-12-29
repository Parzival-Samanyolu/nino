// The app's own drawings, unchanged, for the page's script. build.mjs takes ./nino and ./ali from the app.
import { MOODS, NINO, ninoOutline, player, still } from './nino'
import { ALI } from './ali'
export { painter, paint } from './canvas'
export { MOODS, ninoOutline, player, still }
export const CAST = { nino: { name: 'Nino', who: NINO }, ali: { name: 'Ali', who: ALI } }
