import { createClient } from '@supabase/supabase-js'

// USDA FoodData Central values converted to one tablespoon portions.
const COOKING_FATS = [
  { id: '173410', name: 'Butter, salted', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (14.2 g)', calories: 102, protein: 0.1, carbs: 0, fat: 11.5 },
  { id: '173430', name: 'Butter, unsalted', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (14.2 g)', calories: 102, protein: 0.1, carbs: 0, fat: 11.5 },
  { id: '2710186', name: 'Olive oil', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (14 g)', calories: 126, protein: 0, carbs: 0, fat: 14 },
  { id: '172336', name: 'Canola oil', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (14 g)', calories: 124, protein: 0, carbs: 0, fat: 14 },
  { id: '171413', name: 'Vegetable oil', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (14 g)', calories: 124, protein: 0, carbs: 0, fat: 14 },
  { id: '171412', name: 'Coconut oil', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (13.6 g)', calories: 121, protein: 0, carbs: 0, fat: 13.5 },
  { id: '171409', name: 'Avocado oil', amount: 1, unit: 'tbsp', servingLabel: '1 tbsp (14 g)', calories: 124, protein: 0, carbs: 0, fat: 14 }
].map(food => ({ ...food, source: 'USDA FoodData Central' }))

// Official restaurant items that are not currently indexed by USDA or Open Food Facts.
const CURATED_FOODS = [
  {
    id: 'starbucks-1254',
    name: 'Iced Lemon Loaf',
    brand: 'Starbucks',
    amount: 1,
    unit: 'piece',
    servingLabel: '1 loaf (115 g)',
    calories: 410,
    protein: 5,
    carbs: 59,
    fat: 17,
    aliases: ['starbucks lemon loaf', 'starbucks iced lemon loaf', 'iced lemon loaf', 'lemon loaf'],
    source: 'Starbucks US menu'
  }
]

function curatedMatches(query) {
  const normalized = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!normalized) return []
  if (normalized.includes('lemon') && normalized.includes('loaf')) {
    return CURATED_FOODS.map(({ aliases, ...food }) => food)
  }
  const tokens = normalized.split(' ').filter(Boolean)
  return CURATED_FOODS.filter(food => food.aliases.some(alias => {
    const aliasTokens = alias.split(' ')
    return alias.includes(normalized) || normalized.includes(alias) || tokens.every(token => aliasTokens.includes(token))
  }))
    .map(({ aliases, ...food }) => food)
}

async function authenticatedUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return null
  const client = createClient(
    process.env.REACT_APP_SUPABASE_URL,
    process.env.REACT_APP_SUPABASE_ANON_KEY,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  )
  const { data, error } = await client.auth.getUser(token)
  return error ? null : { user: data.user, client }
}

function restaurantFood(food) {
  return {
    id: food.id,
    name: food.food_name,
    brand: food.restaurant_name,
    amount: number(food.serving_amount) || 1,
    unit: food.serving_unit || 'serving',
    servingLabel: food.serving_label || `${food.serving_amount || 1} ${food.serving_unit || 'serving'}`,
    calories: number(food.calories),
    protein: number(food.protein),
    carbs: number(food.carbs),
    fat: number(food.fat),
    source: 'Restaurant Library'
  }
}

function number(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(parsed, 0) : 0
}

async function safeJson(response) {
  const body = await response.text()
  if (!body.trim()) return null
  try {
    return JSON.parse(body)
  } catch (error) {
    console.warn('Food provider returned a non-JSON response:', response.url, response.status)
    return null
  }
}

function offProduct(product) {
  const n = product.nutriments || {}
  return {
    id: product.code || product._id || '',
    name: product.product_name || product.generic_name || 'Packaged food',
    brand: product.brands || '',
    amount: 100,
    unit: 'g',
    servingLabel: product.serving_size || '100 g',
    calories: number(n['energy-kcal_100g']),
    protein: number(n.proteins_100g),
    carbs: number(n.carbohydrates_100g),
    fat: number(n.fat_100g),
    source: 'Open Food Facts'
  }
}

function nutrient(food, names) {
  const row = (food.foodNutrients || []).find(item => names.includes(item.nutrientName))
  return number(row?.value)
}

function usdaFood(food) {
  return {
    id: String(food.fdcId),
    name: food.description || 'Food',
    brand: food.brandOwner || food.brandName || '',
    amount: 100,
    unit: 'g',
    servingLabel: '100 g',
    calories: nutrient(food, ['Energy']),
    protein: nutrient(food, ['Protein']),
    carbs: nutrient(food, ['Carbohydrate, by difference']),
    fat: nutrient(food, ['Total lipid (fat)']),
    source: 'USDA FoodData Central'
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const auth = await authenticatedUser(req)
  if (!auth) return res.status(401).json({ error: 'Please sign in again.' })

  const barcode = String(req.query.barcode || '').replace(/\D/g, '')
  const query = String(req.query.q || '').trim()
  try {
    if (req.query.extras === 'cooking-fats') {
      return res.status(200).json({ foods: COOKING_FATS })
    }

    if (barcode) {
      const response = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`)
      const data = await safeJson(response)
      if (!response.ok || !data || data.status !== 1 || !data.product) return res.status(404).json({ error: 'Barcode not found. You can enter this food manually.' })
      return res.status(200).json({ foods: [offProduct({ ...data.product, code: barcode })] })
    }

    if (query.length < 2) return res.status(400).json({ error: 'Enter at least two letters.' })
    const curated = curatedMatches(query)
    if (curated.length) return res.status(200).json({ foods: curated })
    const cleanQuery = query.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
    const queryTokens = cleanQuery.split(' ').filter(token => token.length > 1)
    const { data: restaurantRows } = await auth.client.from('restaurant_foods')
      .select('id, restaurant_name, food_name, serving_amount, serving_unit, serving_label, calories, protein, carbs, fat')
      .or(queryTokens.flatMap(token => [`restaurant_name.ilike.%${token}%`, `food_name.ilike.%${token}%`]).join(','))
      .limit(100)
    const restaurantFoods = (restaurantRows || [])
      .filter(food => {
        const text = `${food.restaurant_name} ${food.food_name}`.toLowerCase()
        return queryTokens.every(token => text.includes(token))
      })
      .slice(0, 20)
      .map(restaurantFood)
    if (restaurantFoods.length) return res.status(200).json({ foods: restaurantFoods })
    if (process.env.USDA_API_KEY) {
      const response = await fetch('https://api.nal.usda.gov/fdc/v1/foods/search?api_key=' + encodeURIComponent(process.env.USDA_API_KEY), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, pageSize: 12 })
      })
      if (response.ok) {
        const data = await safeJson(response)
        if (data?.foods?.length) return res.status(200).json({ foods: data.foods.map(usdaFood) })
      }
    }

    const response = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&action=process&json=1&page_size=12`)
    if (!response.ok) return res.status(200).json({ foods: [] })
    const data = await safeJson(response)
    if (!data) return res.status(200).json({ foods: [] })
    return res.status(200).json({ foods: (data.products || []).filter(p => p.product_name).map(offProduct) })
  } catch (error) {
    console.error('Food lookup error:', error)
    return res.status(500).json({ error: 'Food search is temporarily unavailable.' })
  }
}
