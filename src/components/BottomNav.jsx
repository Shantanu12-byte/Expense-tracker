import { useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, CalendarDays, BarChart3, Settings, Plus } from 'lucide-react'

const navItems = [
  { path: '/', icon: LayoutDashboard, label: 'Home' },
  { path: '/history', icon: CalendarDays, label: 'History' },
  { path: '/add', icon: Plus, label: 'Add', isFab: true },
  { path: '/analytics', icon: BarChart3, label: 'Analytics' },
  { path: '/settings', icon: Settings, label: 'Settings' },
]

export default function BottomNav() {
  const location = useLocation()
  const navigate = useNavigate()

  return (
    <nav style={{
      position: 'absolute',
      bottom: 'max(12px, env(safe-area-inset-bottom))',
      left: '16px',
      right: '16px',
      background: 'var(--nav-bg)',
      backdropFilter: 'blur(16px)',
      WebkitBackdropFilter: 'blur(16px)',
      border: '1px solid var(--border)',
      borderRadius: '999px',
      boxShadow: 'var(--nav-shadow)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '6px',
      gap: '4px',
      zIndex: 100,
    }}>
      {navItems.map(({ path, icon: Icon, label, isFab }) => {
        const isActive = location.pathname === path

        if (isFab) {
          return (
            <button
              key={path}
              onClick={() => navigate(path)}
              aria-label={label}
              title={label}
              className="pressable"
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                background: isActive ? 'var(--accent-lime)' : 'var(--bg-muted)',
                border: '1px solid var(--border-strong)',
                color: isActive ? 'var(--on-hero)' : 'var(--accent-orange)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                flexShrink: 0,
              }}
            >
              <Plus size={20} strokeWidth={2.5} />
            </button>
          )
        }

        return (
          <button
            key={path}
            onClick={() => navigate(path)}
            aria-label={label}
            title={label}
            className="pressable"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              background: isActive ? 'var(--accent-lime)' : 'transparent',
              color: isActive ? 'var(--on-hero)' : 'var(--text-muted)',
              border: 'none',
              borderRadius: '999px',
              padding: isActive ? '10px 14px' : '10px 12px',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              flex: isActive ? '0 0 auto' : 1,
              height: '42px',
            }}
          >
            <Icon
              size={19}
              strokeWidth={isActive ? 2.2 : 1.75}
            />
            {isActive && (
              <span style={{
                fontSize: '12px',
                fontWeight: 700,
                fontFamily: 'var(--font-ui)',
                letterSpacing: '0.01em',
                whiteSpace: 'nowrap',
              }}>
                {label}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}
