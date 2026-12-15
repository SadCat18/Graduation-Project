// iPadOS can return JPEG bytes under the original HEIC name, or the reverse.
export async function prepareAppleAvatar(file, ext, ipad, avatarTypes) {
  const heif = ['.heic', '.heif'].includes(ext) || ['image/heic', 'image/heif'].includes(file.type)
  if (!ipad && !heif) return file
  if ((!avatarTypes[ext] && !['.heic', '.heif'].includes(ext)) ||
      (file.type && !/^image\/(heic|heif|jpe?g|png|gif|webp|bmp|x-ms-bmp)$/.test(file.type))) return file

  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const heifBytes = /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(String.fromCharCode(...bytes.slice(4)))
  const mislabeledJpeg = jpeg && (avatarTypes[ext] !== 'image/jpeg' || (file.type && file.type !== 'image/jpeg'))
  if (!heif && !heifBytes && !mislabeledJpeg) return file
  if (!jpeg && !heifBytes) throw new Error('Unsupported photo')

  const image = new Image()
  const url = URL.createObjectURL(file.slice(0, file.size, jpeg ? 'image/jpeg' : ext === '.heif' ? 'image/heif' : 'image/heic'))
  try {
    image.src = url
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Invalid photo dimensions')
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    if (!blob?.size || blob.type !== 'image/jpeg') throw new Error('Image conversion failed')
    return new File([blob], 'avatar.jpg', { type: blob.type })
  } finally {
    URL.revokeObjectURL(url)
  }
}
