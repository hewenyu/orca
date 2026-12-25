import { Picker } from 'nsh'
import { buildImageDataUri } from '../../../src/shared/file-preview/image-data-uri'
import { tr } from '../i18n/language'

export async function pickImage(maximum: number) {
  const item = (await Picker.pickImages({ multiple: false, limit: 1 }))[0]
  if (!item) {
    return
  }
  const file = item.file
  if (!file || file.size > maximum || !/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
    throw new Error(
      tr('Choose a PNG, JPEG, WebP or GIF up to {{size}} KB.', { size: maximum / 1024 })
    )
  }
  const data = await file.bytes()
  let binary = ''
  for (let i = 0; i < data.length; i += 4096) {
    binary += String.fromCharCode(...data.subarray(i, i + 4096))
  }
  const uri = buildImageDataUri(file.type.toLowerCase(), btoa(binary))
  if (!uri) {
    throw new Error(tr('This image cannot be displayed.'))
  }
  return uri
}
