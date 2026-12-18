/**
 * Guest help's "Ask a person on WhatsApp" link (#334): the same support
 * number and message as the header's button (#189), naming the help page the
 * guest is on; null when no number is set, so the line isn't shown.
 */
export function useAskPerson(): string | null {
  const config = useRuntimeConfig().public
  const origin = String(config.baseURL || useRequestURL().origin).replace(/\/$/, '')
  return whatsappLink(config.supportWhatsapp as string | undefined, `${origin}${useRoute().path}`)
}
