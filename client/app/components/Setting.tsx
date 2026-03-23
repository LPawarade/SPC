'use client'

import { ArrowLeft, Settings, Wrench } from 'lucide-react'

interface SettingPageProps {
    onBack?: () => void
}

export default function SettingPage({ onBack }: SettingPageProps) {
    return (
        <div style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--surface-0)',
            fontFamily: 'var(--font-sans)',
        }}>

            {/* ── Header ── */}
            <header style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '0 24px',
                height: 56,
                background: 'var(--surface-0)',
                borderBottom: '1px solid var(--border-subtle)',
                flexShrink: 0,
            }}>
                <button
                    type="button"
                    onClick={onBack}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        height: 32,
                        padding: '0 12px',
                        background: 'var(--surface-1)',
                        border: '1px solid var(--border-default)',
                        borderRadius: 8,
                        fontSize: '0.875rem',
                        fontWeight: 600,
                        color: 'var(--text-500)',
                        cursor: 'pointer',
                        fontFamily: 'var(--font-sans)',
                    }}
                >
                    <ArrowLeft size={14} />
                    Back
                </button>

                {/* Divider */}
                <span style={{ width: 1, height: 20, background: 'var(--border-subtle)', flexShrink: 0 }} />

                {/* Title */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Settings size={16} color="var(--accent-600)" strokeWidth={2} />
                    <span style={{
                        fontFamily: 'var(--font-sans)',
                        fontSize: '1.125rem',
                        fontWeight: 600,
                        letterSpacing: '.18em',
                        color: 'var(--text-500)',
                        textTransform: 'uppercase' as const,
                    }}>
                        Settings
                    </span>
                </div>

                {/* Coming Soon badge */}
                <div style={{
                    marginLeft: 4,
                    padding: '3px 10px',
                    background: '#fef9c3',
                    border: '1px solid #fde68a',
                    borderRadius: 20,
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    letterSpacing: '.10em',
                    textTransform: 'uppercase' as const,
                    color: '#b45309',
                }}>
                    Coming Soon
                </div>
            </header>

            {/* ── Body ── */}
            <main style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 0,
            }}>

                {/* Icon */}
                <div style={{
                    width: 72,
                    height: 72,
                    borderRadius: 18,
                    background: 'var(--accent-50)',
                    border: '1.5px solid var(--accent-200)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 24,
                    position: 'relative',
                }}>
                    <Settings size={32} color="var(--accent-600)" strokeWidth={1.5} />
                    <div style={{
                        position: 'absolute',
                        bottom: -8,
                        right: -8,
                        width: 26,
                        height: 26,
                        borderRadius: 8,
                        background: '#fef9c3',
                        border: '1.5px solid #fde68a',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}>
                        <Wrench size={13} color="#d97706" />
                    </div>
                </div>

                <h2 style={{
                    fontSize: '1.25rem',
                    fontWeight: 800,
                    color: 'var(--text-700)',
                    margin: 0,
                    letterSpacing: '-.02em',
                }}>
                    Under Development
                </h2>

                <p style={{
                    marginTop: 12,
                    fontSize: '0.9375rem',
                    color: 'var(--text-400)',
                    textAlign: 'center',
                    maxWidth: 340,
                    lineHeight: 1.6,
                }}>
                    This section is currently under development.
                    <br />
                    Check back later for configuration options.
                </p>

            </main>
        </div>
    )
}