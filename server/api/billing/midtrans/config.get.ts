export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event)

  return {
    enabled: Boolean(config.midtransServerKey && config.public.midtransClientKey)
  }
})
