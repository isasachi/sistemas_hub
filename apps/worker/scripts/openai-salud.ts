// Pre-flight de OpenAI para el loop de descubrimiento: ¿hay saldo?
//   npx tsx scripts/openai-salud.ts      → exit 0 con saldo · 2 SIN SALDO · 1 otro fallo
//
// scan-nicho descubre primero (36 búsquedas en Meta) y recién después llama al
// modelo: con el saldo en cero cada nicho quemaría sus navegaciones para fallar al
// final. Esta llamada cuesta ~$0,0001 y distingue el caso: OpenAI responde 429 con
// `error.code = credit_balance_exhausted` (o `insufficient_quota`), que no es un
// límite de ritmo. Un fallo de red o un 5xx devuelve 1: el loop no se detiene por
// eso, scan-nicho tiene sus propios reintentos.
import './bootstrap'
import { MODELO_OPENAI } from '../lib/product-hunter/nicho-verdict'

const SIN_SALDO = /credit_balance_exhausted|insufficient_quota|billing_hard_limit|spend_limit_exceeded/

async function main(): Promise<number> {
  const key = process.env.OPENAI_API_KEY
  if (!key || key.startsWith('sk-...')) {
    console.error('falta OPENAI_API_KEY')
    return 2
  }
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      // 64 tokens y no 1: el modelo razona antes de responder y con 1 devuelve 400
      // "max_tokens reached", que no dice nada del saldo. Siguen siendo ~$0,0001.
      body: JSON.stringify({ model: MODELO_OPENAI, max_completion_tokens: 64, messages: [{ role: 'user', content: 'Responde solo: ok' }] }),
      signal: AbortSignal.timeout(20_000),
    })
    const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; type?: string; message?: string } }
    if (res.ok) return 0
    const firma = `${j.error?.code ?? ''} ${j.error?.type ?? ''} ${j.error?.message ?? ''}`
    if (res.status === 429 && SIN_SALDO.test(firma)) {
      console.error(`OpenAI sin saldo: ${j.error?.code ?? j.error?.type} — ${j.error?.message ?? ''}`.slice(0, 200))
      return 2
    }
    console.error(`OpenAI ${res.status}: ${firma.trim().slice(0, 160)}`)
    return 1
  } catch (e) {
    console.error(`OpenAI no responde: ${String(e).slice(0, 120)}`)
    return 1
  }
}

// exitCode y no process.exit(): salir con un socket cerrándose dispara un assert de
// libuv en Node para Windows (UV_HANDLE_CLOSING) y el código de salida se pierde.
main().then((rc) => { process.exitCode = rc })
