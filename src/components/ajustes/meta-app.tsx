'use client'

// «App de Meta»: lo que vale para toda la organización, no para un canal. La
// URL a la que Meta manda los mensajes, la contraseña con la que la verifica y
// el secreto con el que fonOS comprueba que cada mensaje viene de Meta.

import { randomToken } from '@/lib/data/settings'
import { Button } from '@/components/ui/button'
import { CopyBox, copyText, Labeled, Note, SecretField } from './parts'

export interface MetaDraft {
  secret: string
  verify: string
  /** El token de verificación salió de «Generar»: se muestra para poder copiarlo. */
  generated: boolean
}

export const META_BLANK: MetaDraft = { secret: '', verify: '', generated: false }

export function MetaApp({
  draft: d, patch, webhookUrl,
}: {
  draft: MetaDraft
  patch: (p: Partial<MetaDraft>) => void
  webhookUrl: string
}) {
  const generate = () => {
    const token = randomToken()
    patch({ verify: token, generated: true })
    void copyText(token, 'Token generado y copiado')
  }

  return (
    <>
      <p className="px-1 text-[15px] leading-[21px] text-ink-2 lg:text-[13.5px] lg:leading-[19px]">
        Son los datos de tu app de Meta. Se cargan una vez y sirven para todos tus canales.
      </p>

      <Labeled label="URL del webhook" hint="Pegala en Meta donde pide la «URL de devolución de llamada» (Callback URL).">
        <CopyBox value={webhookUrl} label="Copiar la URL del webhook" copied="URL copiada" />
      </Labeled>

      <SecretField
        label="Token de verificación (Verify token)"
        name="meta_verify_token"
        value={d.verify}
        onChange={(verify) => patch({ verify, generated: false })}
        reveal={d.generated}
        placeholder="Inventá uno o generalo"
        help="Es una contraseña que elegís vos: tiene que ser la misma acá y en Meta."
        action={
          d.generated ? (
            <Button variant="tinted" onClick={() => void copyText(d.verify, 'Token copiado')}>Copiar</Button>
          ) : (
            <Button variant="gray" onClick={generate}>Generar</Button>
          )
        }
      />
      {d.generated && (
        <Note tone="warn" title="Copialo antes de guardar">
          Una vez guardado no se vuelve a mostrar. Si lo perdés, generá otro y cambialo también en Meta.
        </Note>
      )}

      <SecretField
        label="Secreto de la app (App secret)"
        name="meta_app_secret"
        value={d.secret}
        onChange={(secret) => patch({ secret })}
        help="Está en tu app de Meta: Configuración de la app → Básica → «Clave secreta de la app»."
      />
    </>
  )
}
