import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { energyAgentPlugin } from './vite/energyAgentPlugin'

function resolveLlm(env: Record<string, string>) {
  const uploadedKey = (env.OPENAI_API_KEY || env.GROQ_API_KEY || '').trim()
  const isGroq = uploadedKey.startsWith('gsk_') || Boolean(env.GROQ_API_KEY)
  const explicitBase = (env.OPENAI_BASE_URL || '').trim()
  const groqBase = 'https://api.groq.com/openai/v1'
  const openAiBase = 'https://api.openai.com/v1'
  const baseLooksLikeOpenAi = !explicitBase || explicitBase.includes('api.openai.com')

  return {
    apiKey: uploadedKey,
    baseUrl: isGroq && baseLooksLikeOpenAi ? groqBase : explicitBase || (isGroq ? groqBase : openAiBase),
    model: env.OPENAI_MODEL || env.LLM_MODEL || (isGroq ? 'openai/gpt-oss-120b' : 'gpt-4o-mini')
  }
}

export default defineConfig(({ mode }) => {
  const env = {
    ...loadEnv(mode, path.join(process.cwd(), 'src'), ''),
    ...loadEnv(mode, process.cwd(), '')
  }
  const llm = resolveLlm(env)

  return {
    plugins: [react(), energyAgentPlugin(llm)],
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
          timeout: 120_000,
          bypass(req) {
            if (req.url?.startsWith('/api/energy-agent')) {
              return req.url
            }
          }
        }
      }
    }
  }
})
