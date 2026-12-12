// Pruebas de lo que se le manda a Meta por cada mensaje saliente. Corren con
// node, sin dependencias:
//
//   node --experimental-strip-types supabase/functions/_shared/meta-payload.test.ts
import assert from 'node:assert/strict'
import process from 'node:process'
import { baseMime, mediaKind, mediaPathProblem, messagePayloads, textPayloads } from './meta-payload.ts'

let failed = 0
function test(name: string, fn: () => void): void {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (err) {
    failed++
    console.error(`FAIL ${name}\n     ${err instanceof Error ? err.message : String(err)}`)
  }
}

const ORG = '11111111-1111-4111-8111-111111111111'
const LINK = 'https://proyecto.supabase.co/storage/v1/object/sign/fonos-media/x?token=abc'

test('el tipo de mensaje sale del tipo de archivo', () => {
  assert.equal(mediaKind('image/jpeg'), 'image')
  assert.equal(mediaKind('IMAGE/PNG'), 'image')
  assert.equal(mediaKind('video/mp4'), 'video')
  assert.equal(mediaKind('video/3gpp'), 'video')
  for (const mime of ['audio/aac', 'audio/mp4', 'audio/mpeg', 'audio/amr', 'audio/ogg', 'audio/ogg; codecs=opus']) {
    assert.equal(mediaKind(mime), 'audio', mime)
  }
  // Lo que WhatsApp no acepta como foto, video o audio viaja como documento.
  for (const mime of ['image/webp', 'image/heic', 'video/quicktime', 'audio/wav', 'application/pdf', '', null, undefined]) {
    assert.equal(mediaKind(mime), 'document', String(mime))
  }
  assert.equal(baseMime(' Audio/OGG ; codecs=opus'), 'audio/ogg')
})

test('la ruta del adjunto tiene que ser de la organización', () => {
  assert.equal(mediaPathProblem(`${ORG}/out/22222222-2222-4222-8222-222222222222/a.jpg`, ORG), null)
  assert.equal(mediaPathProblem(`${ORG}/5493510000000/wamid.HBgM.jpg`, ORG), null)
  const bad = [
    undefined,
    null,
    42,
    '',
    `${ORG}`,
    `${ORG}/`,
    `99999999-9999-4999-8999-999999999999/out/a.jpg`,
    `/${ORG}/out/a.jpg`,
    `${ORG}/../99999999-9999-4999-8999-999999999999/a.jpg`,
    `${ORG}/out/..%2f/a.jpg`,
    // «%2e%2e» es «..» para quien arma la URL: sin el «%» no hay forma de escribirlo.
    `${ORG}/out/%2e%2e/%2e%2e/99999999-9999-4999-8999-999999999999/a.jpg`,
    `${ORG}/out/%2E%2e/a.jpg`,
    `${ORG}/out/.%2e/a.jpg`,
    `${ORG}/./a.jpg`,
    `${ORG}/out/a%20b.jpg`,
    `${ORG}//a.jpg`,
    `${ORG}/out/`,
    `${ORG}/out\\a.jpg`,
    `${ORG}/out/a.jpg?download=1`,
    `${ORG}/out/a\n.jpg`,
    `${ORG}/${'a'.repeat(400)}`,
  ]
  for (const path of bad) assert.notEqual(mediaPathProblem(path, ORG), null, String(path))
})

test('WhatsApp: texto, con y sin cita', () => {
  assert.deepEqual(textPayloads('whatsapp', '5493510000000', { body: 'Hola' }), [
    { messaging_product: 'whatsapp', recipient_type: 'individual', to: '5493510000000', type: 'text', text: { body: 'Hola', preview_url: true } },
  ])
  const [quoted] = messagePayloads('whatsapp', '5493510000000', { body: 'Hola' }, 'wamid.ABC')
  assert.deepEqual(quoted.context, { message_id: 'wamid.ABC' })
  assert.equal(quoted.type, 'text')
})

test('WhatsApp: foto, video y documento llevan el epígrafe adentro', () => {
  const [image, ...rest] = messagePayloads('whatsapp', '549351', { body: 'Mirá', media: { kind: 'image', link: LINK, filename: 'foto.jpg' } })
  assert.equal(rest.length, 0)
  assert.deepEqual(image, { messaging_product: 'whatsapp', recipient_type: 'individual', to: '549351', type: 'image', image: { link: LINK, caption: 'Mirá' } })

  const [video] = messagePayloads('whatsapp', '549351', { body: null, media: { kind: 'video', link: LINK } })
  assert.deepEqual(video.video, { link: LINK })

  const [doc] = messagePayloads('whatsapp', '549351', { body: 'Presupuesto', media: { kind: 'document', link: LINK, filename: 'presupuesto.pdf' } }, 'wamid.Q')
  assert.deepEqual(doc.document, { link: LINK, caption: 'Presupuesto', filename: 'presupuesto.pdf' })
  assert.deepEqual(doc.context, { message_id: 'wamid.Q' })
})

test('WhatsApp: el audio no lleva epígrafe, el texto sale después', () => {
  const out = messagePayloads('whatsapp', '549351', { body: 'Escuchá esto', media: { kind: 'audio', link: LINK } })
  assert.equal(out.length, 2)
  assert.deepEqual(out[0].audio, { link: LINK })
  assert.equal(out[1].type, 'text')
  assert.deepEqual(out[1].text, { body: 'Escuchá esto', preview_url: true })
  assert.equal(messagePayloads('whatsapp', '549351', { body: null, media: { kind: 'audio', link: LINK } }).length, 1)
})

test('WhatsApp: un epígrafe de más de 1024 caracteres sale como texto aparte', () => {
  const long = 'a'.repeat(1025)
  const out = messagePayloads('whatsapp', '549351', { body: long, media: { kind: 'image', link: LINK } })
  assert.equal(out.length, 2)
  assert.deepEqual(out[0].image, { link: LINK })
  assert.deepEqual(out[1].text, { body: long, preview_url: true })
})

test('Instagram: adjunto y, si hay texto, un segundo mensaje', () => {
  assert.deepEqual(messagePayloads('instagram', '178', { body: 'Hola' }), [{ recipient: { id: '178' }, message: { text: 'Hola' } }])
  const out = messagePayloads('instagram', '178', { body: 'Mirá', media: { kind: 'image', link: LINK } })
  assert.deepEqual(out, [
    { recipient: { id: '178' }, message: { attachment: { type: 'image', payload: { url: LINK } } } },
    { recipient: { id: '178' }, message: { text: 'Mirá' } },
  ])
  const [file, ...rest] = messagePayloads('instagram', '178', { body: null, media: { kind: 'document', link: LINK, filename: 'a.pdf' } })
  assert.equal(rest.length, 0)
  assert.deepEqual(file.message, { attachment: { type: 'file', payload: { url: LINK } } })
  for (const kind of ['video', 'audio'] as const) {
    const [m] = messagePayloads('instagram', '178', { body: null, media: { kind, link: LINK } })
    assert.deepEqual(m.message, { attachment: { type: kind, payload: { url: LINK } } })
  }
})

if (failed > 0) {
  console.error(`\n${failed} prueba(s) fallaron`)
  process.exit(1)
}
console.log('\ntodo ok')
