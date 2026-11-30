import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useApp } from '../context/AppContext'
import { formatCurrency, getMonthRange, getCategoryIcon, getCategoryName, getCategoryColor, hexToRgba } from '../lib/utils'
import { format, subDays, startOfWeek, subWeeks, subMonths, startOfMonth, endOfMonth, getDaysInMonth } from 'date-fns'
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from 'recharts'
import { TrendingUp, TrendingDown, Wallet, Target, Receipt, ArrowRight, Users, X, Gauge, RefreshCw, Plus, Sun, Moon } from 'lucide-react'
import toast from 'react-hot-toast'
import SMSReviewModal from '../components/SMSReviewModal'
import { syncSubscriptions } from '../lib/subscriptionUtils'
import { parseSMS } from '../lib/smsParser'
import { motion, AnimatePresence } from 'framer-motion'
import { StatChip, TransactionRow, TagChip } from '../components/SharedUI'

const TREND_TABS = ['14 Days', '8 Weeks', '6 Months']

export default function DashboardPage() {
  const navigate = useNavigate()
  const { user, profile, categories, currency, theme, toggleTheme, balances, adjustBalance, updateBalances } = useApp()

  const [todayTotal, setTodayTotal] = useState(0)
  const [weekTotal, setWeekTotal] = useState(0)
  const [monthTotal, setMonthTotal] = useState(0)
  const [categoryData, setCategoryData] = useState([])
  const [pendingSMSCount, setPendingSMSCount] = useState(0)
  const [showSMSReview, setShowSMSReview] = useState(false)
  const [isPaceBannerDismissed, setIsPaceBannerDismissed] = useState(localStorage.getItem(`pace_dismiss_${format(new Date(), 'yyyy-MM-dd')}`) === 'true')
  const [trendData, setTrendData] = useState([])
  const [recentExpenses, setRecentExpenses] = useState([])
  const [trendTab, setTrendTab] = useState(0)
  const [loading, setLoading] = useState(true)
  const [deleteId, setDeleteId] = useState(null)
  const [goals, setGoals] = useState([])
  const [isMounted, setIsMounted] = useState(false)

  // Account Balance state
  const cashBalance = balances.cash
  const upiBalance = balances.upi
  const [showBalanceModal, setShowBalanceModal] = useState(false)
  const [balanceMode, setBalanceMode] = useState('add')
  const [editCashBalance, setEditCashBalance] = useState('')
  const [editUpiBalance, setEditUpiBalance] = useState('')

  const today = format(new Date(), 'yyyy-MM-dd')

  const loadDashboard = useCallback(async () => {
    if (!user) return
    setLoading(true)
    await syncSubscriptions(user, categories)
    await Promise.all([
      loadTotals(),
      loadCategoryBreakdown(),
      loadRecentExpenses(),
      loadPendingSMS(),
      loadGoals(),
    ])
    setIsMounted(true)
    setLoading(false)
  }, [user, categories])

  useEffect(() => { loadDashboard() }, [loadDashboard])
  useEffect(() => { loadTrendData() }, [trendTab, user])

  // Handle Share Target
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    const sharedText = searchParams.get('text')
    if (sharedText && user) {
      handleSharedSMS(sharedText)
    }
  }, [searchParams, user])

  const handleSharedSMS = async (text) => {
    const result = parseSMS(text)
    if (!result || result.isRefund) {
      toast.error('Could not parse transaction from this message')
      setSearchParams({})
      return
    }

    const { error } = await supabase.from('sms_imports').insert({
      user_id: user.id,
      sms_body: text,
      amount: result.amount,
      merchant: result.merchant,
      category: result.category,
      payment_method: result.paymentMethod,
      is_parsed: true
    })

    if (!error) {
      setSearchParams({}) // Clear params
      loadPendingSMS() // Refresh count
      setShowSMSReview(true) // Open modal
    }
  }

  // Realtime subscription
  useEffect(() => {
    if (!user) return
    const channel = supabase
      .channel('expenses-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: `user_id=eq.${user.id}` }, () => {
        loadDashboard()
      })
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [user, loadDashboard])

  const loadTotals = async () => {
    const now = new Date()
    const weekStart = startOfWeek(now, { weekStartsOn: 1 })
    const { start: monthStart, end: monthEnd } = getMonthRange()

    const [todayRes, weekRes, monthRes] = await Promise.all([
      supabase.from('expenses').select('amount').eq('user_id', user.id).eq('date', today),
      supabase.from('expenses').select('amount').eq('user_id', user.id)
        .gte('date', format(weekStart, 'yyyy-MM-dd')).lte('date', today),
      supabase.from('expenses').select('amount').eq('user_id', user.id)
        .gte('date', monthStart).lte('date', monthEnd),
    ])

    setTodayTotal(todayRes.data?.reduce((s, e) => s + e.amount, 0) || 0)
    setWeekTotal(weekRes.data?.reduce((s, e) => s + e.amount, 0) || 0)
    setMonthTotal(monthRes.data?.reduce((s, e) => s + e.amount, 0) || 0)
  }

  const loadCategoryBreakdown = async () => {
    const { start, end } = getMonthRange()
    const { data } = await supabase
      .from('expenses')
      .select('category_id, amount')
      .eq('user_id', user.id)
      .gte('date', start)
      .lte('date', end)

    if (!data || !categories.length) return

    const grouped = {}
    data.forEach(e => {
      grouped[e.category_id] = (grouped[e.category_id] || 0) + e.amount
    })
    const total = Object.values(grouped).reduce((s, v) => s + v, 0)
    const result = Object.entries(grouped)
      .map(([catId, amt]) => ({
        name: getCategoryName(categories, catId),
        value: amt,
        color: getCategoryColor(categories, catId),
        icon: getCategoryIcon(categories, catId),
        pct: total > 0 ? ((amt / total) * 100).toFixed(1) : 0,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5)
    setCategoryData(result)
  }

  const loadTrendData = async () => {
    if (!user) return
    const now = new Date()
    let points = []

    if (trendTab === 0) {
      // Last 14 days
      for (let i = 13; i >= 0; i--) {
        const d = subDays(now, i)
        points.push({ label: format(d, 'dd MMM'), date: format(d, 'yyyy-MM-dd') })
      }
      const { data } = await supabase.from('expenses').select('date, amount').eq('user_id', user.id)
        .gte('date', points[0].date).lte('date', today)
      const map = {}
      data?.forEach(e => { map[e.date] = (map[e.date] || 0) + e.amount })
      setTrendData(points.map(p => ({ name: p.label, amount: map[p.date] || 0 })))
    } else if (trendTab === 1) {
      // Last 8 weeks
      for (let i = 7; i >= 0; i--) {
        const ws = startOfWeek(subWeeks(now, i), { weekStartsOn: 1 })
        const we = new Date(ws); we.setDate(ws.getDate() + 6)
        points.push({ label: format(ws, 'dd MMM'), start: format(ws, 'yyyy-MM-dd'), end: format(we, 'yyyy-MM-dd') })
      }
      const { data } = await supabase.from('expenses').select('date, amount').eq('user_id', user.id)
        .gte('date', points[0].start).lte('date', today)
      setTrendData(points.map(p => {
        const amt = data?.filter(e => e.date >= p.start && e.date <= p.end).reduce((s, e) => s + e.amount, 0) || 0
        return { name: p.label, amount: amt }
      }))
    } else {
      // Last 6 months
      for (let i = 5; i >= 0; i--) {
        const d = subMonths(now, i)
        points.push({ label: format(d, 'MMM yy'), start: format(startOfMonth(d), 'yyyy-MM-dd'), end: format(endOfMonth(d), 'yyyy-MM-dd') })
      }
      const { data } = await supabase.from('expenses').select('date, amount').eq('user_id', user.id)
        .gte('date', points[0].start).lte('date', today)
      setTrendData(points.map(p => {
        const amt = data?.filter(e => e.date >= p.start && e.date <= p.end).reduce((s, e) => s + e.amount, 0) || 0
        return { name: p.label, amount: amt }
      }))
    }
  }

  const loadRecentExpenses = async () => {
    const { data } = await supabase
      .from('expenses').select('id, amount, note, date, category_id, payment_method').eq('user_id', user.id)
      .order('date', { ascending: false }).order('created_at', { ascending: false }).limit(10)
    setRecentExpenses(data || [])
  }

  const loadPendingSMS = async () => {
    if (!user) return
    const { count } = await supabase
      .from('sms_imports')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'pending')
    setPendingSMSCount(count || 0)
  }

  const loadGoals = async () => {
    if (!user) return
    const { data } = await supabase
      .from('savings_goals')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_completed', false)
      .order('deadline', { ascending: true })
      .limit(5)
    setGoals(data || [])
  }

  const deleteExpense = async (id) => {
    try {
      // Fetch expense detail before deletion to know payment method and amount
      const { data: exp, error: fetchErr } = await supabase
        .from('expenses')
        .select('amount, payment_method')
        .eq('id', id)
        .single()
      
      if (!fetchErr && exp) {
        adjustBalance(exp.payment_method, exp.amount)
      }

      const { error } = await supabase.from('expenses').delete().eq('id', id)
      if (error) { toast.error('Failed to delete'); return }
      toast.success('Expense deleted')
      setDeleteId(null)
      loadDashboard()
    } catch (err) {
      console.error('Error during deletion balance update:', err)
      toast.error('Failed to delete expense')
    }
  }

  const budget = profile?.monthly_budget
  const budgetPct = budget ? Math.min((monthTotal / budget) * 100, 100) : 0

  const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null
    return (
      <div className="custom-tooltip" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)', padding: '8px 12px', borderRadius: '8px' }}>
        <p style={{ color: 'var(--text-muted)', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '2px' }}>{label}</p>
        <p style={{ color: 'var(--accent-orange)', fontFamily: 'var(--font-display)', fontSize: '16px' }}>{formatCurrency(payload[0].value, currency)}</p>
      </div>
    )
  }

  if (loading && recentExpenses.length === 0) return <LoadingSkeleton />

  const displayName = profile?.full_name?.split(' ')[0] || user.user_metadata?.full_name?.split(' ')[0] || 'User'

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="page-container" 
      style={{ padding: '0 20px 100px' }}
    >
      {/* Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '24px 0 28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            width: '42px', height: '42px', borderRadius: '50%',
            background: 'var(--bg-muted)',
            border: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '15px', fontWeight: 700, color: 'var(--accent-lime)',
            fontFamily: 'var(--font-ui)',
          }}>
            {profile?.full_name?.split(' ').map(n => n[0]).join('') || 'A'}
          </div>
          <div>
            <p className="label-caps" style={{ marginBottom: '2px', letterSpacing: '0.06em', fontSize: '11px' }}>Good {getGreeting()}</p>
            <h1 className="italic" style={{ fontSize: '24px', color: 'var(--text-primary)', lineHeight: 1.1 }}>
              {displayName}
            </h1>
          </div>
        </div>
        <button
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="pressable"
          style={{
            width: '40px', height: '40px', borderRadius: '50%',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--text-primary)',
            cursor: 'pointer',
          }}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </header>

      {/* Hero Spending Card */}
      <section className="section-gap">
        <div className="glass-card" style={{
          marginBottom: '0',
          position: 'relative',
          overflow: 'hidden',
          background: 'var(--hero-gradient)',
          color: 'var(--on-hero)',
          border: 'none',
          boxShadow: 'var(--shadow)',
          padding: '24px',
          borderRadius: '22px'
        }}>
          <p className="label-caps" style={{ color: 'var(--on-hero-muted)', letterSpacing: '0.08em', marginBottom: '8px', fontWeight: 600 }}>
            Spent this month
          </p>
          <h2 className="amount" style={{ fontSize: '46px', lineHeight: 1, marginBottom: '22px', color: 'var(--on-hero)', fontWeight: 600 }}>
            {formatCurrency(monthTotal, currency)}
          </h2>
          
          {budget ? (() => {
            const today = new Date()
            const dayOfMonth = today.getDate()
            const daysInMonth = getDaysInMonth(today)
            const budgetUsedPct = (monthTotal / budget) * 100
            const dayProgressPct = (dayOfMonth / daysInMonth) * 100
            const expectedSpend = (dayOfMonth / daysInMonth) * budget
            const delta = monthTotal - expectedSpend
            const dailyAllowance = Math.max(0, (budget - monthTotal) / Math.max(1, daysInMonth - dayOfMonth))
            
            // Pace state
            let paceStatus = 'on'
            if (budgetUsedPct > dayProgressPct + 5) { paceStatus = 'fast' }
            else if (budgetUsedPct < dayProgressPct - 5) { paceStatus = 'slow' }

            return (
              <>
                <div style={{ marginBottom: '12px', position: 'relative', height: '6px', background: 'var(--hero-track)', borderRadius: '99px' }}>
                  {/* Spend Progress Layer */}
                  <div style={{ position: 'absolute', top: 0, left: 0, height: '100%', width: `${Math.min(100, budgetUsedPct)}%`, background: 'var(--on-hero)', borderRadius: '99px', transition: 'width 1s ease' }} />
                  {/* Today Marker */}
                  <div style={{ position: 'absolute', top: '-4px', left: `${dayProgressPct}%`, height: '14px', width: '2px', background: 'var(--on-hero-muted)', borderRadius: '1px' }} />
                </div>
                
                <p style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--on-hero-muted)', display: 'flex', justifyContent: 'space-between', fontWeight: 500 }}>
                  <span>
                    {paceStatus === 'fast' ? `Spending fast — ${formatCurrency(Math.abs(delta), currency)} over expected` : 
                     paceStatus === 'slow' ? `Great pace — ${formatCurrency(Math.abs(delta), currency)} under budget` : 
                     'On pace'}
                  </span>
                  <span style={{ fontWeight: 700, color: 'var(--on-hero)' }}>{formatCurrency(dailyAllowance, currency)}/day left</span>
                </p>
              </>
            )
          })() : (
            <p style={{ fontFamily: 'var(--font-ui)', fontSize: '12px', color: 'var(--on-hero-muted)', fontWeight: 500 }}>
              Set a monthly budget to see your pace
            </p>
          )}
        </div>
      </section>

      {/* Account Balance Card */}
      <section className="section-gap">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 className="label-caps">Account Balance</h3>
          <button
            onClick={() => {
              setBalanceMode('add')
              setEditCashBalance('')
              setEditUpiBalance('')
              setShowBalanceModal(true)
            }}
            style={{
              background: 'none', border: 'none', color: 'var(--accent-orange)',
              fontSize: '11px', fontWeight: 600, cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: '4px',
              fontFamily: 'var(--font-ui)'
            }}
          >
            <RefreshCw size={12} /> Update
          </button>
        </div>
        <div style={{
          background: 'var(--bg-surface)',
          borderRadius: '16px',
          padding: '20px',
          boxShadow: 'var(--shadow)',
          border: '1px solid var(--border)',
        }}>
          {/* Total Balance */}
          <div style={{ textAlign: 'center', marginBottom: '16px', paddingBottom: '16px', borderBottom: '1px solid var(--border)' }}>
            <p className="label-caps" style={{ fontSize: '10px', marginBottom: '4px' }}>Total Balance</p>
            <p className="amount" style={{ fontSize: '32px', color: 'var(--accent-green)' }}>
              {formatCurrency(cashBalance + upiBalance, currency)}
            </p>
          </div>
          {/* Cash + UPI side by side */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <div style={{
              background: 'var(--bg-muted)',
              border: '1px solid var(--border)',
              borderRadius: '14px',
              padding: '14px',
              textAlign: 'center',
            }}>
              <div style={{ fontSize: '20px', marginBottom: '6px', background: 'var(--accent-green-light)', display: 'inline-flex', width: '40px', height: '40px', alignItems: 'center', justifyContent: 'center', borderRadius: '50%' }}>💵</div>
              <p className="label-caps" style={{ fontSize: '9px', marginBottom: '4px' }}>Cash</p>
              <p className="amount" style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)' }}>
                {formatCurrency(cashBalance, currency)}
              </p>
            </div>
            <div style={{
              background: 'var(--bg-muted)',
              border: '1px solid var(--border)',
              borderRadius: '14px',
              padding: '14px',
              textAlign: 'center',
            }}>
              <div style={{ fontSize: '20px', marginBottom: '6px', background: 'var(--bg-surface)', display: 'inline-flex', width: '40px', height: '40px', alignItems: 'center', justifyContent: 'center', borderRadius: '50%' }}>📱</div>
              <p className="label-caps" style={{ fontSize: '9px', marginBottom: '4px' }}>UPI</p>
              <p className="amount" style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)' }}>
                {formatCurrency(upiBalance, currency)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Goals Quick Scroll */}
      {goals.length > 0 && (
        <section className="section-gap">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 className="label-caps">Your Goals</h3>
            <button onClick={() => navigate('/savings')} style={{ background: 'none', border: 'none', color: 'var(--accent-orange)', fontSize: '11px', fontWeight: 600 }}>
              View All
            </button>
          </div>
          <div style={{ display: 'flex', gap: '12px', overflowX: 'auto', margin: '0 -20px', padding: '0 20px' }} className="no-scrollbar">
            {goals.map(goal => {
              const pct = Math.min(100, Math.round(((goal.saved_amount || 0) / goal.target_amount) * 100))
              return (
                <div 
                  key={goal.id} 
                  onClick={() => navigate('/savings')}
                  style={{ 
                    flexShrink: 0, width: '140px', background: 'var(--bg-surface)', padding: '12px', 
                    borderRadius: '16px', border: '1px solid var(--border)', cursor: 'pointer' 
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                    <span style={{ fontSize: '16px' }}>{goal.emoji}</span>
                    <span style={{ fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{goal.title}</span>
                  </div>
                  <div style={{ height: '4px', background: 'var(--bg-muted)', borderRadius: '99px', overflow: 'hidden', marginBottom: '4px' }}>
                    <div style={{ height: '100%', width: `${pct}%`, background: goal.color || 'var(--accent-orange)', borderRadius: '99px' }} />
                  </div>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>{pct}% complete</span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Pace Alert Banner */}
      {(() => {
        if (!budget || !profile?.pace_alert_enabled || isPaceBannerDismissed) return null;
        
        const today = new Date()
        const dayOfMonth = today.getDate()
        if (dayOfMonth < 4) return null; // Too early in the month

        const daysInMonth = getDaysInMonth(today)
        const budgetUsedPct = (monthTotal / budget) * 100
        const dayProgressPct = (dayOfMonth / daysInMonth) * 100
        const threshold = profile?.pace_alert_threshold || 80

        if (budgetUsedPct > threshold && dayProgressPct < 70) {
          const dailyRate = monthTotal / dayOfMonth
          const projectedEmptyDay = Math.floor(budget / dailyRate)
          const dailyAllowance = Math.max(0, (budget - monthTotal) / (daysInMonth - dayOfMonth))

          return (
            <section className="section-gap" style={{ position: 'relative' }}>
              <div style={{
                background: 'var(--accent-orange-light)',
                padding: '16px 20px',
                borderRadius: '16px',
                display: 'flex',
                gap: '12px',
                border: '1px solid rgba(200,96,42,0.1)'
              }}>
                <div style={{ 
                  width: '40px', height: '40px', borderRadius: '12px', background: 'var(--accent-orange)', 
                  color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' 
                }}>
                  <Gauge size={20} />
                </div>
                <div style={{ flex: 1 }}>
                  <p style={{ fontWeight: 600, fontSize: '14px', color: 'var(--accent-orange)', marginBottom: '2px' }}>
                    You've used {Math.round(budgetUsedPct)}% of your budget but it's only day {dayOfMonth}.
                  </p>
                  <p style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                    At this rate, you'll run out on the {projectedEmptyDay}{projectedEmptyDay === 1 ? 'st' : projectedEmptyDay === 2 ? 'nd' : projectedEmptyDay === 3 ? 'rd' : 'th'}. 
                    You have <span style={{ fontWeight: 600 }}>{formatCurrency(dailyAllowance, currency)}/day</span> left.
                  </p>
                </div>
                <button 
                  onClick={() => {
                    localStorage.setItem(`pace_dismiss_${format(new Date(), 'yyyy-MM-dd')}`, 'true')
                    setIsPaceBannerDismissed(true)
                  }}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>
            </section>
          )
        }
        return null
      })()}

      {/* Quick Stats Row */}
      <section className="section-gap" style={{ display: 'flex', gap: '12px' }}>
        <StatChip label="Income" amount={0} currency={currency} type="income" icon={<TrendingUp size={18} />} />
        <StatChip label="Expenses" amount={monthTotal} currency={currency} type="expense" icon={<TrendingDown size={18} />} />
      </section>

      {/* Advanced Features Quick Access */}
      <section className="section-gap" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
        <button onClick={() => navigate('/subscriptions')} className="glass-card pressable" style={{ padding: '14px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', background: 'var(--bg-surface)', cursor: 'pointer' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '14px', background: 'var(--accent-orange-light)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Receipt size={18} color="var(--accent-orange)" />
          </div>
          <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>Subs</span>
        </button>
        <button onClick={() => navigate('/savings')} className="glass-card pressable" style={{ padding: '14px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', background: 'var(--bg-surface)', cursor: 'pointer' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '14px', background: 'var(--accent-green-light)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Target size={18} color="var(--accent-green)" />
          </div>
          <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>Goals</span>
        </button>
        <button onClick={() => navigate('/splits')} className="glass-card pressable" style={{ padding: '14px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', background: 'var(--bg-surface)', cursor: 'pointer' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '14px', background: 'rgba(155, 140, 255, 0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Users size={18} color="var(--accent-lavender)" />
          </div>
          <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>Splits</span>
        </button>
        <button onClick={() => navigate('/settings')} className="glass-card pressable" style={{ padding: '14px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', background: 'var(--bg-surface)', cursor: 'pointer' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '14px', background: 'var(--bg-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Plus size={18} color="var(--text-primary)" />
          </div>
          <span style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>Top up</span>
        </button>
      </section>
      
      {/* SMS Review Banner */}
      {pendingSMSCount > 0 && (
        <section className="section-gap">
          <div 
            onClick={() => setShowSMSReview(true)}
            style={{
              background: 'var(--accent-green-light)',
              padding: '16px 20px',
              borderRadius: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              cursor: 'pointer',
              border: '1px solid rgba(74,124,89,0.1)'
            }}
          >
            <div style={{
              width: '40px', height: '40px', borderRadius: '12px',
              background: 'var(--accent-green)', color: 'var(--on-accent-green)',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <Receipt size={20} />
            </div>
            <div style={{ flex: 1 }}>
              <p style={{ fontWeight: 600, fontSize: '14px', color: 'var(--accent-green)' }}>
                {pendingSMSCount} new transactions found
              </p>
              <p style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                Parsed from your bank SMS alerts
              </p>
            </div>
            <ArrowRight size={18} color="var(--accent-green)" />
          </div>
        </section>
      )}

      {/* Category Breakdown */}
      <section className="section-gap">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 className="italic" style={{ fontSize: '20px' }}>Where it goes</h3>
          <button onClick={() => navigate('/analytics')} style={{ background: 'none', border: 'none', color: 'var(--accent-orange)', fontSize: '11px', fontWeight: 600 }}>
            Full Report
          </button>
        </div>
        
        {categoryData.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px', fontSize: '14px' }}>No spending yet</p>
        ) : (
          <div className="glass-card pressable" onClick={() => navigate('/analytics')} style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '20px', cursor: 'pointer' }}>
            <div style={{ width: '100px', height: '100px', flexShrink: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={categoryData}
                    innerRadius={30}
                    outerRadius={45}
                    paddingAngle={2}
                    dataKey="value"
                    stroke="none"
                  >
                    {categoryData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {categoryData.slice(0, 3).map((cat, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: cat.color }} />
                  <div style={{ flex: 1 }}>
                    <p style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-primary)' }}>{cat.name}</p>
                    <p style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{cat.pct}%</p>
                  </div>
                  <p className="amount" style={{ fontSize: '13px' }}>{formatCurrency(cat.value, currency)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Spending Trend */}
      <section className="section-gap">
        <div className="glass-card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 className="italic" style={{ fontSize: '20px', color: 'var(--text-primary)' }}>Spending trend</h3>
            <div style={{ display: 'flex', gap: '6px' }}>
              {['14D', '8W', '6M'].map((t, i) => (
                <TagChip key={t} active={trendTab === i} onClick={() => setTrendTab(i)} style={{ padding: '4px 10px', fontSize: '11px' }}>
                  {t}
                </TagChip>
              ))}
            </div>
          </div>
          <div style={{ height: '180px', width: '100%' }}>
            {isMounted && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData}>
                  <defs>
                    <linearGradient id="spendTrendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--accent-lime)" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="var(--accent-lime)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 10, fontWeight: 500 }} padding={{ left: 10, right: 10 }} />
                  <YAxis hide domain={[0, 'auto']} />
                  <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }} />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    stroke="var(--accent-lime)"
                    strokeWidth={2.5}
                    fill="url(#spendTrendFill)"
                    dot={false}
                    activeDot={{ r: 5, fill: 'var(--accent-lime)', stroke: 'var(--bg-surface)', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>

      {/* Recent Transactions */}
      <section>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 className="label-caps">Transactions</h3>
          <div className="tag">For the Period</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {recentExpenses.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px', fontSize: '14px' }}>No transactions yet</p>
          ) : (
            recentExpenses.map((exp, i) => {
              const catColor = getCategoryColor(categories, exp.category_id)
              return (
                <TransactionRow 
                  key={exp.id}
                  icon={getCategoryIcon(categories, exp.category_id)}
                  title={exp.note || getCategoryName(categories, exp.category_id)}
                  subtitle={`${format(new Date(exp.date), 'dd MMM')} • ${exp.payment_method}`}
                  amount={exp.amount}
                  currency={currency}
                  isNegative={true}
                  iconBg={hexToRgba(catColor, 0.15)}
                  iconColor={catColor}
                  onClick={() => setDeleteId(exp.id)}
                />
              )
            })
          )}
        </div>
      </section>

      {/* Delete Confirmation */}
      {deleteId && (
        <div className="modal-overlay center" onClick={() => setDeleteId(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="glass-card" style={{ width: '90%', maxWidth: '320px' }} onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: '12px' }}>Delete transaction?</h3>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button onClick={() => setDeleteId(null)} className="btn-secondary" style={{ flex: 1 }}>Cancel</button>
              <button onClick={() => deleteExpense(deleteId)} className="btn-primary" style={{ flex: 1, background: 'var(--accent-orange)', color: 'white' }}>Delete</button>
            </div>
          </div>
        </div>
      )}
      {/* SMS Review Modal */}
      {showSMSReview && (
        <SMSReviewModal 
          onClose={() => setShowSMSReview(false)} 
          onUpdate={loadDashboard}
        />
      )}

      {/* Update Balance Modal */}
      {showBalanceModal && (
        <div className="modal-overlay center" onClick={() => setShowBalanceModal(false)}>
          <div className="modal-content center-modal" style={{ maxWidth: '380px', width: '92%' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 className="italic" style={{ fontSize: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Wallet size={20} /> Update Balance
              </h3>
              <button onClick={() => setShowBalanceModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {/* Mode Switch: Add to existing vs Set exact */}
            <div style={{
              display: 'flex',
              background: 'var(--bg-muted)',
              padding: '4px',
              borderRadius: '10px',
              marginBottom: '14px',
              border: '1px solid var(--border)',
            }}>
              <button
                type="button"
                onClick={() => {
                  setBalanceMode('add')
                  setEditCashBalance('')
                  setEditUpiBalance('')
                }}
                style={{
                  flex: 1, padding: '8px 10px', borderRadius: '8px', border: 'none',
                  fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                  background: balanceMode === 'add' ? 'var(--accent-lime)' : 'transparent',
                  color: balanceMode === 'add' ? 'var(--on-hero)' : 'var(--text-secondary)',
                  transition: 'all 0.2s ease',
                }}
              >
                + Add Money
              </button>
              <button
                type="button"
                onClick={() => {
                  setBalanceMode('set')
                  setEditCashBalance(cashBalance.toString())
                  setEditUpiBalance(upiBalance.toString())
                }}
                style={{
                  flex: 1, padding: '8px 10px', borderRadius: '8px', border: 'none',
                  fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                  background: balanceMode === 'set' ? 'var(--accent-lime)' : 'transparent',
                  color: balanceMode === 'set' ? 'var(--on-hero)' : 'var(--text-secondary)',
                  transition: 'all 0.2s ease',
                }}
              >
                Set Exact
              </button>
            </div>

            <p style={{ color: 'var(--text-secondary)', fontSize: '12px', marginBottom: '16px', lineHeight: 1.5 }}>
              {balanceMode === 'add'
                ? 'Add money on top of your existing Cash or UPI balance.'
                : 'Set exact Cash and UPI balances. Blank fields keep your existing balance.'}
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label className="label-caps" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>💵</span> {balanceMode === 'add' ? 'Add to Cash' : 'Cash Balance'}
                  </label>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Current: {formatCurrency(cashBalance, currency)}
                  </span>
                </div>
                <input
                  type="number"
                  min={balanceMode === 'add' ? '0' : undefined}
                  step="any"
                  value={editCashBalance}
                  onChange={e => setEditCashBalance(e.target.value)}
                  placeholder={balanceMode === 'add' ? 'Amount to add to Cash' : 'Enter cash balance'}
                  className="input-field"
                  style={{ border: '1px solid var(--border)', background: 'var(--bg-muted)' }}
                />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label className="label-caps" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>📱</span> {balanceMode === 'add' ? 'Add to UPI (Online)' : 'UPI Balance'}
                  </label>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Current: {formatCurrency(upiBalance, currency)}
                  </span>
                </div>
                <input
                  type="number"
                  min={balanceMode === 'add' ? '0' : undefined}
                  step="any"
                  value={editUpiBalance}
                  onChange={e => setEditUpiBalance(e.target.value)}
                  placeholder={balanceMode === 'add' ? 'Amount to add to UPI' : 'Enter UPI balance'}
                  className="input-field"
                  style={{ border: '1px solid var(--border)', background: 'var(--bg-muted)' }}
                />
              </div>
            </div>

            {(() => {
              const cVal = parseFloat(editCashBalance)
              const uVal = parseFloat(editUpiBalance)
              const nextCash = balanceMode === 'add'
                ? cashBalance + (Number.isFinite(cVal) && cVal > 0 ? cVal : 0)
                : (editCashBalance !== '' && Number.isFinite(cVal) ? cVal : cashBalance)
              const nextUpi = balanceMode === 'add'
                ? upiBalance + (Number.isFinite(uVal) && uVal > 0 ? uVal : 0)
                : (editUpiBalance !== '' && Number.isFinite(uVal) ? uVal : upiBalance)
              return (
                <div style={{
                  marginTop: '16px', padding: '12px', borderRadius: '10px',
                  background: 'var(--bg-muted)', border: '1px solid var(--border)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}>
                  <span className="label-caps" style={{ fontSize: '10px' }}>New Total Balance</span>
                  <span className="amount" style={{ fontSize: '18px', color: 'var(--accent-green)' }}>
                    {formatCurrency(nextCash + nextUpi, currency)}
                  </span>
                </div>
              )
            })()}

            <button
              onClick={() => {
                if (balanceMode === 'add') {
                  const addCash = parseFloat(editCashBalance) || 0
                  const addUpi = parseFloat(editUpiBalance) || 0
                  if (addCash <= 0 && addUpi <= 0) {
                    toast.error('Enter an amount to add')
                    return
                  }
                  if (addCash > 0) adjustBalance('Cash', addCash)
                  if (addUpi > 0) adjustBalance('UPI', addUpi)
                  setShowBalanceModal(false)
                  toast.success('Money added to balance! 💰')
                } else {
                  updateBalances(editCashBalance, editUpiBalance)
                  setShowBalanceModal(false)
                  toast.success('Balances updated! 💰')
                }
              }}
              className="btn-primary"
              style={{ width: '100%', marginTop: '20px' }}
            >
              {balanceMode === 'add' ? 'Add to Balance' : 'Save Balances'}
            </button>
          </div>
        </div>
      )}
    </motion.div>
  )
}



const LoadingSkeleton = () => (
  <div style={{ padding: '40px 20px' }}>
    <div className="shimmer" style={{ height: '180px', borderRadius: '16px', marginBottom: '24px' }} />
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', marginBottom: '24px' }}>
      <div className="shimmer" style={{ height: '70px', borderRadius: '12px' }} />
      <div className="shimmer" style={{ height: '70px', borderRadius: '12px' }} />
      <div className="shimmer" style={{ height: '70px', borderRadius: '12px' }} />
    </div>
    <div className="shimmer" style={{ height: '100px', borderRadius: '12px' }} />
  </div>
)

const getGreeting = () => {
  const h = new Date().getHours()
  if (h < 12) return 'morning'
  if (h < 17) return 'afternoon'
  return 'evening'
}
