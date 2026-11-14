import { createClient } from '@supabase/supabase-js'

const PAID_MEMBERSHIPS = new Set([
  'Class Access', 'Open Gym', 'Personal Training', 'Online Training', 'Nutrition',
  'Nutrition Coaching', 'Hybrid Training', 'Both', 'Founding Membership'
])

function outputText(payload) {
  return (payload.output || [])
    .flatMap(item => item.content || [])
    .filter(item => item.type === 'output_text')
    .map(item => item.text)
    .join('')
}

async function authorizedUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const client = createClient(
    process.env.REACT_APP_SUPABASE_URL,
    process.env.REACT_APP_SUPABASE_ANON_KEY,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  )
  const { data: auth, error } = await client.auth.getUser(token)
  if (error || !auth.user) return null
  const { data: profile } = await client.from('profiles').select('role, membership_type').eq('id', auth.user.id).maybeSingle()
  if (profile?.role !== 'coach' && !PAID_MEMBERSHIPS.has(profile?.membership_type)) return null
  return auth.user
}

function safeSourceUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!await authorizedUser(req)) return res.status(403).json({ error: 'A paid membership is required to import restaurant menus.' })
  if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'Restaurant menu import is not configured yet.' })

  const { restaurantName, fileUrl, sourceUrl, filename } = req.body || {}
  const documentUrl = safeSourceUrl(fileUrl || sourceUrl)
  if (!String(restaurantName || '').trim()) return res.status(400).json({ error: 'Enter the restaurant name.' })
  if (!documentUrl) return res.status(400).json({ error: 'Upload a PDF or enter a secure website link.' })

  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['restaurant_name', 'items', 'warnings'],
    properties: {
      restaurant_name: { type: 'string' },
      warnings: { type: 'array', items: { type: 'string' } },
      items: {
        type: 'array',
        maxItems: 300,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'serving_amount', 'serving_unit', 'serving_label', 'calories', 'protein', 'carbs', 'fat'],
          properties: {
            name: { type: 'string' },
            serving_amount: { type: ['number', 'null'] },
            serving_unit: { type: ['string', 'null'] },
            serving_label: { type: ['string', 'null'] },
            calories: { type: ['number', 'null'] },
            protein: { type: ['number', 'null'] },
            carbs: { type: ['number', 'null'] },
            fat: { type: ['number', 'null'] }
          }
        }
      }
    }
  }

  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_NUTRITION_MODEL || 'gpt-5.4-mini',
        store: false,
        max_output_tokens: 30000,
        input: [{
          role: 'user',
          content: [
            {
              type: 'input_file',
              filename: filename || undefined,
              file_url: documentUrl,
              detail: 'low'
            },
            {
              type: 'input_text',
              text: `Extract the complete nutrition menu for ${String(restaurantName).trim()}. Return one row for every menu item or explicitly listed serving variation. Copy calories, protein, total carbohydrates, and total fat exactly as printed for the stated serving. Do not estimate, calculate, or invent missing values. Use null for any value the source does not provide. Exclude headings, footnotes, ingredients, and duplicate rows. Put document-level problems in warnings.`
            }
          ]
        }],
        text: { format: { type: 'json_schema', name: 'restaurant_menu', strict: true, schema } }
      })
    })
    const data = await response.json()
    if (!response.ok) return res.status(response.status).json({ error: data.error?.message || 'Restaurant menu analysis failed.' })
    const text = outputText(data)
    if (!text) return res.status(502).json({ error: 'No restaurant menu data was returned.' })
    return res.status(200).json(JSON.parse(text))
  } catch (error) {
    console.error('Restaurant menu import error:', error)
    return res.status(500).json({ error: error.message || 'Restaurant menu analysis failed.' })
  }
}
