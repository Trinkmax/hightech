// Pruebas de lo que se le manda a Meta por cada mensaje saliente. Corren con
// node, sin dependencias:
//
//   node --experimental-strip-types supabase/functions/_shared/meta-payload.test.ts
import assert from 'node:assert/strict'
import process from 'node:process'
import { baseMime, buttonWord, clip, interactivePayloads, mediaKind, mediaPathProblem, messagePayloads, replyIdOf, templatePayloads, textPayloads } from './meta-payload.ts'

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

test('botones de respuesta: WhatsApp con sus topes, Instagram como respuestas rápidas', () => {
  const build = interactivePayloads({
    kind: 'buttons',
    buttons: [
      { id: 'turno:ok:abc', title: 'Confirmo' },
      { id: 'turno:change:abc', title: 'Cambiar horario de mi turno de mañana' },
      { id: 'c', title: 'c' },
      { id: 'd', title: 'sobra' },
    ],
  })
  const [wa] = build('whatsapp', '5493510000000', { body: '¿Me lo confirmás?' })
  assert.equal(wa.type, 'interactive')
  const i = wa.interactive as { type: string; body: { text: string }; action: { buttons: { reply: { id: string; title: string } }[] } }
  assert.equal(i.type, 'button')
  assert.equal(i.body.text, '¿Me lo confirmás?')
  // WhatsApp acepta hasta 3 botones de hasta 20 caracteres.
  assert.equal(i.action.buttons.length, 3)
  assert.equal(i.action.buttons[0].reply.id, 'turno:ok:abc')
  assert.ok([...i.action.buttons[1].reply.title].length <= 20)
  const [ig] = build('instagram', '178', { body: '¿Me lo confirmás?' })
  const m = ig.message as { text: string; quick_replies: { content_type: string; title: string; payload: string }[] }
  assert.equal(m.text, '¿Me lo confirmás?')
  assert.equal(m.quick_replies.length, 4)
  assert.deepEqual(m.quick_replies[0], { content_type: 'text', title: 'Confirmo', payload: 'turno:ok:abc' })
})

test('lista de horarios: hasta 10 filas, títulos de 24 y descripción de 72', () => {
  const rows = Array.from({ length: 12 }, (_, k) => ({ id: `turno:pick:${1_800_000_000_000 + k}:visita`, title: `Mié 18 · ${10 + k}:00`, description: 'Ver equipos · 30 min' }))
  const [wa] = interactivePayloads({ kind: 'list', button: 'Ver horarios disponibles hoy', rows })('whatsapp', '549351', { body: 'Elegí 👇' })
  const i = wa.interactive as { type: string; action: { button: string; sections: { title: string; rows: { id: string; title: string; description?: string }[] }[] } }
  assert.equal(i.type, 'list')
  assert.ok([...i.action.button].length <= 20)
  assert.equal(i.action.sections.length, 1)
  assert.equal(i.action.sections[0].rows.length, 10)
  assert.equal(i.action.sections[0].rows[0].id, rows[0].id)
  assert.equal(i.action.sections[0].rows[0].description, 'Ver equipos · 30 min')
  assert.equal(clip('Miércoles 30 de septiembre', 24).length <= 24, true)
  assert.equal(clip('Hola', 24), 'Hola')
})

test('plantilla con variables y botones de respuesta rápida', () => {
  const build = templatePayloads({
    name: ' recordatorio_turno ',
    language: 'es_AR',
    body: [{ text: 'Sofía' }, { text: 'HighTech\n Centro' }, { text: '' }],
    // El segundo botón de la plantilla es un enlace: no lleva datos, pero cuenta para el índice.
    quickReplies: ['turno:ok:abc', null, 'turno:change:abc'],
  })
  const [wa] = build('whatsapp', '549351', { body: 'ignorado' })
  const t = wa.template as { name: string; language: { code: string }; components: Record<string, unknown>[] }
  assert.equal(t.name, 'recordatorio_turno')
  assert.equal(t.language.code, 'es_AR')
  assert.deepEqual(t.components[0], {
    type: 'body',
    // Sin saltos de línea y nunca vacías: Meta las rechaza.
    parameters: [{ type: 'text', text: 'Sofía' }, { type: 'text', text: 'HighTech Centro' }, { type: 'text', text: '-' }],
  })
  assert.deepEqual(t.components[1], { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'turno:ok:abc' }] })
  assert.deepEqual(t.components[2], { type: 'button', sub_type: 'quick_reply', index: '2', parameters: [{ type: 'payload', payload: 'turno:change:abc' }] })
  assert.equal(t.components.length, 3)
  // Con variables con nombre van con su nombre.
  const [named] = templatePayloads({ name: 'x', language: 'es', body: [{ name: 'nombre', text: 'Ana' }] })('whatsapp', '1', { body: null })
  assert.deepEqual((named.template as { components: unknown[] }).components[0], { type: 'body', parameters: [{ type: 'text', parameter_name: 'nombre', text: 'Ana' }] })
  // Sin variables ni botones, la plantilla va sola.
  const [plain] = templatePayloads({ name: 'x', language: 'es', body: [] })('whatsapp', '1', { body: null })
  assert.equal('components' in (plain.template as object), false)
})

test('lo que vuelve cuando el cliente toca un botón', () => {
  assert.equal(replyIdOf({ reply_id: 'turno:ok:abc' }), 'turno:ok:abc')
  assert.equal(replyIdOf({ payload: ' turno:pick:1:visita ' }), 'turno:pick:1:visita')
  assert.equal(replyIdOf({ quick_reply: 'turno:more' }), 'turno:more')
  assert.equal(replyIdOf({ reply_id: '' }), null)
  assert.equal(replyIdOf(null), null)
  assert.equal(buttonWord('Confirmo'), 'ok')
  assert.equal(buttonWord('¡Sí, confirmo!'), 'ok')
  assert.equal(buttonWord('Ahí estaré'), 'ok')
  assert.equal(buttonWord('Cambiar horario'), 'change')
  assert.equal(buttonWord('Elegir otro'), 'change')
  assert.equal(buttonWord('No puedo ir'), 'cancel')
  assert.equal(buttonWord('confirmo que mañana paso a las 5'), null)
  assert.equal(buttonWord('Hola'), null)
})

if (failed > 0) {
  console.error(`\n${failed} prueba(s) fallaron`)
  process.exit(1)
}
console.log('\ntodo ok')
