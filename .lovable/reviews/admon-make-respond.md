# Make → Respond para Agenda ADMON

Usa un escenario exclusivo de WhatsApp; no sustituyas el escenario de correos ni el de Google Form.

1. Custom webhook: guarda su URL como `MAKE_ADMON_WHATSAPP_WEBHOOK_URL` en el formulario seguro.
2. Filtro: `route = admon_whatsapp` y `provider = respond`.
3. Antes de enviar, deduplica por `message_id` en un Data Store (procesamiento secuencial). Si ya se procesó, responde 200 sin reenviar.
4. En Respond, crea/actualiza el contacto con `to` (número con código de país) y `candidate_name`.
5. Envía la plantilla de WhatsApp aprobada para recordatorios, usando `message_body`, `starts_at` y `meeting_link` según las variables de esa plantilla. Fuera de las 24 horas no puede usarse un mensaje libre.
6. Conserva el registro de `message_id` para evitar reenvíos; no borres un envío cuyo resultado sea incierto. Revisa esos casos en Respond antes de reintentar.
7. Activa el escenario. La aplicación registra «Recibido por Make», no confirma entrega en WhatsApp.

No pruebes con candidatos reales. Las pruebas de correo solo pueden ir a kennia.vasquez@e4ccglobal.com y deben llevar TEST PHASE 2; para WhatsApp falta un número de prueba autorizado.