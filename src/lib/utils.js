// Format currency in Indian number system
export const formatCurrency = (amount, currency = 'INR') => {
  const symbols = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
  }
  const symbol = symbols[currency] || '₹'

  if (currency === 'INR') {
    // Indian number system formatting
    const num = parseFloat(amount || 0)
    if (isNaN(num)) return `${symbol}0`
    
    const isNegative = num < 0
    const parts = Math.abs(num).toFixed(2).split('.')
    const intPart = parts[0]
    const decPart = parts[1]
    
    let result = ''
    const len = intPart.length
    
    if (len <= 3) {
      result = intPart
    } else {
      result = intPart.slice(-3)
      let remaining = intPart.slice(0, -3)
      while (remaining.length > 0) {
        result = remaining.slice(-2) + ',' + result
        remaining = remaining.slice(0, -2)
      }
      if (result.startsWith(',')) result = result.slice(1)
    }
    
    const prefix = isNegative ? `-${symbol}` : symbol
    // Only show decimals if non-zero
    if (parseInt(decPart) === 0) {
      return `${prefix}${result}`
    }
    return `${prefix}${result}.${decPart}`
  }

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount || 0)
}

export const DEFAULT_CATEGORIES = [
  { name: 'Food', icon: '🍔', color: '#f59e0b', is_default: true },
  { name: 'Transport', icon: '🚗', color: '#06b6d4', is_default: true },
  { name: 'Shopping', icon: '🛍️', color: '#ec4899', is_default: true },
  { name: 'Bills', icon: '💡', color: '#8b5cf6', is_default: true },
  { name: 'Health', icon: '❤️', color: '#ef4444', is_default: true },
  { name: 'Entertainment', icon: '🎮', color: '#10b981', is_default: true },
  { name: 'Others', icon: '📦', color: '#94a3b8', is_default: true },
]

export const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Net Banking']

const readBalance = (key, storage) => {
  if (!storage) return 0
  const val = parseFloat(storage.getItem(key))
  return Number.isFinite(val) ? Math.max(0, val) : 0
}

export const getAccountBalances = (userId, storage = globalThis.localStorage) => {
  if (!userId || !storage) return { cash: 0, upi: 0, total: 0 }
  const cash = readBalance(`cash_balance_${userId}`, storage)
  const upi = readBalance(`upi_balance_${userId}`, storage)
  return { cash, upi, total: Math.round((cash + upi) * 100) / 100 }
}

export const adjustAccountBalance = (userId, method, delta, storage = globalThis.localStorage) => {
  const current = getAccountBalances(userId, storage)
  const change = Number(delta)
  if (!userId || !storage || !Number.isFinite(change)) return current

  const next = { ...current }
  if (method === 'Cash') {
    next.cash = Math.max(0, Math.round((current.cash + change) * 100) / 100)
    storage.setItem(`cash_balance_${userId}`, next.cash.toString())
  } else if (method === 'UPI') {
    next.upi = Math.max(0, Math.round((current.upi + change) * 100) / 100)
    storage.setItem(`upi_balance_${userId}`, next.upi.toString())
  }
  next.total = Math.round((next.cash + next.upi) * 100) / 100
  return next
}

export const setAccountBalances = (userId, cash, upi, storage = globalThis.localStorage) => {
  const current = getAccountBalances(userId, storage)
  if (!userId || !storage) return current

  const nextCash = Number.isFinite(Number(cash)) && cash !== '' && cash !== null && cash !== undefined
    ? Math.max(0, Math.round(Number(cash) * 100) / 100)
    : current.cash
  const nextUpi = Number.isFinite(Number(upi)) && upi !== '' && upi !== null && upi !== undefined
    ? Math.max(0, Math.round(Number(upi) * 100) / 100)
    : current.upi

  storage.setItem(`cash_balance_${userId}`, nextCash.toString())
  storage.setItem(`upi_balance_${userId}`, nextUpi.toString())
  return {
    cash: nextCash,
    upi: nextUpi,
    total: Math.round((nextCash + nextUpi) * 100) / 100,
  }
}

export const FREQUENCIES = ['daily', 'weekly', 'monthly']

export const getCategoryColor = (categories, categoryId) => {
  const cat = categories?.find(c => c.id === categoryId)
  return cat?.color || '#94a3b8'
}

export const getCategoryIcon = (categories, categoryId) => {
  const cat = categories?.find(c => c.id === categoryId)
  return cat?.icon || '📦'
}

export const getCategoryName = (categories, categoryId) => {
  const cat = categories?.find(c => c.id === categoryId)
  return cat?.name || 'Others'
}

export const startOfDay = (date) => {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export const endOfDay = (date) => {
  const d = new Date(date)
  d.setHours(23, 59, 59, 999)
  return d.toISOString()
}

export const getWeekRange = () => {
  const now = new Date()
  const day = now.getDay()
  const start = new Date(now)
  start.setDate(now.getDate() - day)
  start.setHours(0, 0, 0, 0)
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)
  return { start: start.toISOString(), end: end.toISOString() }
}

export const getMonthRange = (offset = 0) => {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + offset
  const start = new Date(year, month, 1)
  const end = new Date(year, month + 1, 0, 23, 59, 59, 999)
  return {
    start: start.toISOString().split('T')[0],
    end: end.toISOString().split('T')[0],
  }
}

export const hexToRgba = (hex, alpha = 0.15) => {
  if (!hex) return `rgba(148, 163, 184, ${alpha})`
  let r = 0, g = 0, b = 0
  if (hex.length === 4) {
    r = parseInt(hex[1] + hex[1], 16)
    g = parseInt(hex[2] + hex[2], 16)
    b = parseInt(hex[3] + hex[3], 16)
  } else if (hex.length === 7) {
    r = parseInt(hex.substring(1, 3), 16)
    g = parseInt(hex.substring(3, 5), 16)
    b = parseInt(hex.substring(5, 7), 16)
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
