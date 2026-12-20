/** Only lets through URLs that are safe to put in an image/video src: blob:, data:image, https: or http:. Anything else becomes ''. */
export function safeSrc(u: string | null | undefined): string {
  const s = (u ?? '').trim()
  return /^(blob:|https?:\/\/|\/(?!\/)|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(s) ? s : ''
}
