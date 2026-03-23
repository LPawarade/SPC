'use client'

// OvenPage.tsx — SPC System / Offline / Oven
// Oven only — Trend chart (same as Temperature page but locked to Oven mode)

import { useEffect, useState, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { Database, RefreshCw } from 'lucide-react'
import {
  LineChart, Line, YAxis, XAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Area,
} from 'recharts'
import ThemeToggle from '@/app/components/ThemeToggle'
import { useTheme } from '@/app/context/ThemeContext'
import FilterSelect from '@/app/components/FilterSelect'
import { SkeletonSpecSection, SkeletonChartSection } from '@/app/components/SkeletonDashboard'
import {
  MOCK_TEMPERATURE, filterByMonth, getAvailableMonths,
  type TempRecord, type TempSpec,
} from '@/app/lib/mockTemperatureData'
import { useChartColors } from '@/app/lib/helpers'
import layoutStyles from '../styles/layout.module.css'
import topbarStyles from '../styles/topbar.module.css'
import filterStyles from '../styles/filter.module.css'
import specStyles   from '@/app/components/styles/spec.module.css'
import chartStyles  from '../styles/chart.module.css'
import tableStyles  from '../styles/table.module.css'
import config from '@/config'

// ── Helpers ───────────────────────────────────────────────────────────────
function clearCookie(n: string) {
  document.cookie = `${n}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Strict`
}
function getToken(): string {
  return decodeURIComponent(
    document.cookie.split('; ').find(c => c.startsWith('spc_token='))?.split('=')[1] ?? ''
  )
}
function fmtDate(d: string): string { const [y,m,dd] = d.split('-'); return `${dd}/${m}/${y}` }
function fmtTime(t: string): string { return t.slice(0, 5) }
function formatMonthDisplay(ym: string): string {
  if (!ym) return ''
  const [y, m] = ym.split('-')
  const names = ['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${names[parseInt(m)]} ${y}`
}
function formatLabel(date: string, time: string): string {
  const [,m,d] = date.split('-'); const [h, min] = time.split(':')
  return `${d}/${m} ${h}:${min}`
}
function getTempStatus(temp: number, spec: TempSpec): 'ok'|'warn'|'ooc' {
  if (temp > spec.max || temp < spec.min) return 'ooc'
  if (temp > spec.ucl || temp < spec.lcl) return 'warn'
  return 'ok'
}

// ── Dot payload type ──────────────────────────────────────────────────────
type OvenDotPayload = {
  status: string
  rawDate: string
  rawTime: string
  temp: number
  label: string
}

// ── Tooltip ───────────────────────────────────────────────────────────────
function OvenTooltip({ active, payload, spec }: {
  active?: boolean
  payload?: Array<{ payload: OvenDotPayload }>
  spec?: TempSpec
}) {
  if (!active || !payload?.length || !spec) return null
  const d = payload[0].payload
  const isOoc = d.status === 'ooc'; const isWarn = d.status === 'warn'
  return (
    <div style={{ background:'var(--surface-0)', border:`1px solid ${isOoc?'#fca5a5':'var(--border-default)'}`, borderRadius:8, padding:'10px 14px', fontSize:12, fontFamily:'var(--font-mono)', boxShadow:'0 8px 24px rgba(0,0,0,.14)', minWidth:160 }}>
      <div style={{ fontWeight:700, fontSize:11, color:'var(--text-700)', marginBottom:4 }}>{d.rawDate} {d.rawTime}</div>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', borderTop:'1px solid var(--border-subtle)', paddingTop:6 }}>
        <span style={{ fontSize:11, color:'var(--text-500)', fontWeight:600 }}>Temp</span>
        <span style={{ fontSize:22, fontWeight:800, color: isOoc?'#dc2626':isWarn?'#d97706':'var(--accent-600)', fontVariantNumeric:'tabular-nums' }}>{d.temp.toFixed(2)}</span>
      </div>
    </div>
  )
}

// ── Dot ───────────────────────────────────────────────────────────────────
function OvenDot({ cx, cy, payload }: { cx?: number; cy?: number; payload?: OvenDotPayload }) {
  if (!cx || !cy || !payload) return null
  const fill = payload.status==='ooc' ? '#dc2626' : payload.status==='warn' ? '#d97706' : '#059669'
  const r    = payload.status==='ooc' ? 6 : 4
  return (
    <g>
      {payload.status==='ooc' && <circle cx={cx} cy={cy} r={r+5} fill="none" stroke={fill} strokeWidth={1} strokeOpacity={0.35}/>}
      <circle cx={cx} cy={cy} r={r+3} fill={fill} fillOpacity={0.12}/>
      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="#fff" strokeWidth={1.5}/>
    </g>
  )
}

// ══════════════════════════════════════════════════════════════════════════
export default function OvenPage() {
  const router = useRouter()
  const { theme } = useTheme()
  const colors = useChartColors(theme)

  const [role,   setRole]   = useState('')
  const [user,   setUser]   = useState('')
  const [ready,  setReady]  = useState(false)
  const [isReal, setIsReal] = useState(false)
  const [realError, setRealError] = useState<string|null>(null)

  const spec         = MOCK_TEMPERATURE['oven'].spec
  const availMonths  = useMemo(() => getAvailableMonths('oven'), [])
  const [month,   setMonth]   = useState('')
  const [applied, setApplied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [records, setRecords] = useState<TempRecord[]>([])
  const [showTable, setShowTable] = useState(false)
  const showSkeleton = loading || !applied

  // Auth
  useEffect(() => {
    const storedRole = sessionStorage.getItem('spc_role') ?? ''
    const storedUser = sessionStorage.getItem('spc_user') ?? ''
    if (!storedRole) { router.replace('/login'); return }
    setRole(storedRole); setUser(storedUser)
    if (availMonths.length > 0) setMonth(availMonths[0])
    setReady(true)
  }, [router, availMonths])

  useEffect(() => { setApplied(false); setRecords([]) }, [month])

  const handleApply = useCallback(async () => {
    if (!month) return
    setLoading(true); setRealError(null)
    try {
      await new Promise(r => setTimeout(r, 350))
      setRecords(filterByMonth('oven', month))
      setApplied(true)
    } finally { setLoading(false) }
  }, [month])

  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${config.apiServer}/api/auth/logout`, {
        method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${getToken()}` }
      })
    } catch { /* continue */ } finally {
      clearCookie('spc_token'); sessionStorage.clear(); router.replace('/login')
    }
  }, [router])

  // Derived
  const chartData = useMemo(() => records.map(r => ({
    label:   formatLabel(r.date, r.time),
    temp:    r.temp,
    status:  getTempStatus(r.temp, spec),
    rawDate: r.date,
    rawTime: r.time,
  })), [records, spec])

  const domain = useMemo((): [number,number] => {
    if (!chartData.length) return [98, 115]
    const temps = chartData.map(d => d.temp)
    const mn = Math.min(spec.min, ...temps); const mx = Math.max(spec.max, ...temps)
    const pad = (mx - mn) * 0.08 || 2
    return [mn - pad, mx + pad]
  }, [chartData, spec])

  const tickInterval  = chartData.length > 20 ? Math.ceil(chartData.length/20)-1 : 0
  const countOk   = records.filter(r => getTempStatus(r.temp, spec)==='ok').length
  const countWarn = records.filter(r => getTempStatus(r.temp, spec)==='warn').length
  const countOoc  = records.filter(r => getTempStatus(r.temp, spec)==='ooc').length
  const avgTemp   = records.length > 0 ? records.reduce((s,r)=>s+r.temp,0)/records.length : null
  const initials  = user ? user.slice(0,2).toUpperCase() : '??'

  if (!ready) return null

  return (
    <div className={layoutStyles.root}>
      <div className={layoutStyles.bgGrid}/>

      {/* TopBar */}
      <header className={topbarStyles.topBar}>
        <div className={topbarStyles.brand}>
          <button type="button" onClick={() => router.push('/offline')}
            style={{ display:'flex',alignItems:'center',justifyContent:'center',width:30,height:30,border:'1px solid var(--border-subtle)',borderRadius:8,background:'transparent',color:'var(--text-400)',cursor:'pointer' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <span className={topbarStyles.brandName}>SPC System</span>
          <span className={topbarStyles.pageBreadcrumb}>/ Offline / Oven</span>
        </div>
        <div className={topbarStyles.topRight}>
          <ThemeToggle/>
          {role === 'admin' && (
            <button className={`${topbarStyles.dbToggle} ${isReal?topbarStyles.dbToggleReal:''}`}
              onClick={() => setIsReal(p=>!p)} title={isReal?'Real data':'Fake data'}>
              <Database size={13}/>
            </button>
          )}
          <div className={topbarStyles.userBadge}>
            <div className={topbarStyles.avatar}>{initials}</div>
            <span className={topbarStyles.userName}>{user}</span>
            <span className={`${topbarStyles.rolePill} ${role==='admin'?topbarStyles.pillAdmin:topbarStyles.pillProd}`}>{role}</span>
          </div>
          <button className={topbarStyles.logoutBtn} onClick={handleLogout}>Sign out</button>
        </div>
      </header>

      <main className={layoutStyles.main}>

        {/* Filter */}
        <section className={filterStyles.filterSection}>
          <div className={filterStyles.filterGrid} style={{ gridTemplateColumns:'repeat(3, minmax(0,1fr))' }}>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Month</label>
              <FilterSelect
                value={month}
                options={availMonths.map(m => ({ value:m, label:formatMonthDisplay(m) }))}
                onChange={v => setMonth(v)}
              />
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Machine No.</label>
              <div style={{ height:32,display:'flex',alignItems:'center',paddingLeft:12,fontFamily:'var(--font-mono)',fontSize:'0.875rem',color:'var(--text-500)',background:'var(--surface-2)',border:'1px solid var(--border-subtle)',borderRadius:'var(--r-sm)' }}>
                {spec.machineNo}
              </div>
            </div>
            <div className={filterStyles.filterField}>
              <label className={filterStyles.filterLabel}>Mode</label>
              <div style={{ height:32,display:'flex',alignItems:'center',paddingLeft:12,fontFamily:'var(--font-sans)',fontSize:'0.875rem',color:'#d97706',fontWeight:600,background:'#fffbeb',border:'1px solid #fde68a',borderRadius:'var(--r-sm)' }}>
                Oven
              </div>
            </div>
          </div>
          <div className={filterStyles.filterActions}>
            <button className={topbarStyles.btnSecondary} onClick={() => { setApplied(false); setRecords([]); setRealError(null) }}>Clear</button>
            <button className={topbarStyles.btnPrimary} onClick={handleApply} disabled={loading||!month}>
              {loading ? <><RefreshCw size={13} style={{ animation:'spin .8s linear infinite' }}/> Loading…</> : 'Apply Filter'}
            </button>
          </div>
          {realError && <p className={filterStyles.errorMsg}>{realError}</p>}
        </section>

        {/* Spec + KPI */}
        {showSkeleton ? <SkeletonSpecSection labels={['USL','UCL','CL','LCL','LSL','Avg']} kpiLabels={['OOC / Status', 'Warn']} /> : applied && (
          <section className={specStyles.specSection}>
            <div className={specStyles.specCard}>
              <div className={specStyles.specCardHeader}>
                <span className={specStyles.specCardTitle}>Oven Trend Chart</span>
                <span className={specStyles.specCardMeta}>{isReal?'Real':'Fake'}</span>
              </div>
              <div className={specStyles.specCardProcess}>
                <span className={specStyles.specProcessName}>{spec.process}</span>
                <span className={specStyles.specMachine}>{spec.machineNo}</span>
              </div>
              <div className={specStyles.specLimitsTable}>
                {[
                  { label:'USL', value:spec.max, color:'#be123c' },
                  { label:'UCL', value:spec.ucl, color:'#b45309' },
                  { label:'CL',  value:spec.cl,  color:'#059669' },
                  { label:'LCL', value:spec.lcl, color:'#b45309' },
                  { label:'LSL', value:spec.min, color:'#be123c' },
                  { label:'Avg', value:avgTemp,  color:'var(--accent-600)' },
                ].map(c => (
                  <div key={c.label} className={specStyles.specCell}>
                    <span className={specStyles.specCellLabel}>{c.label}</span>
                    <span className={specStyles.specCellValue} style={{ color:c.color }}>
                      {c.value !== null ? Number(c.value).toFixed(1) : '---'}
                    </span>
                  </div>
                ))}
              </div>
              <div className={specStyles.specCardFooter}>
                <div className={specStyles.specSampling}>
                  <span className={specStyles.specSamplingLabel}>Period:</span>
                  <span className={specStyles.specSamplingValue}>{formatMonthDisplay(month)}</span>
                </div>
                <div className={specStyles.specUnitBadge}>
                  <span className={specStyles.specUnitLabel}>Unit:</span>
                  <span className={specStyles.specUnitValue}>{spec.unit}</span>
                </div>
              </div>
            </div>
            <div className={specStyles.specCardSide}>
              <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${countOoc>0?specStyles.kpiNotCap:specStyles.kpiCapable}`}
                style={{ '--kpi-bg': countOoc>0?'rgba(220,38,38,.06)':'rgba(5,150,105,.06)' } as React.CSSProperties}>
                <span className={specStyles.kpiLabel}>{countOoc>0?'OOC':'Status'}</span>
                <span className={specStyles.kpiValue} style={{ color: countOoc>0?'#dc2626':'#059669' }}>
                  {records.length>0?(countOoc>0?countOoc:countOk):'---'}
                </span>
                <span className={specStyles.kpiSub} style={{ color: countOoc>0?'#dc2626':'#059669' }}>
                  {records.length===0?'No data':countOoc>0?'Points OOC':`${countOk} in spec`}
                </span>
              </div>
              <div className={`${specStyles.specCard} ${specStyles.specCardKpi} ${countWarn>0?specStyles.kpiMarginal:specStyles.kpiDefault}`}
                style={{ '--kpi-bg': countWarn>0?'rgba(217,119,6,.06)':'transparent' } as React.CSSProperties}>
                <span className={specStyles.kpiLabel}>Warn</span>
                <span className={specStyles.kpiValue} style={{ color: countWarn>0?'#d97706':'var(--text-300)' }}>
                  {records.length>0?countWarn:'---'}
                </span>
                <span className={specStyles.kpiSub} style={{ color: countWarn>0?'#d97706':'var(--text-300)' }}>
                  {records.length===0?'No data':countWarn>0?'Near limit':'All clear'}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Chart */}
        {showSkeleton ? <SkeletonChartSection variant="trend" /> : applied && chartData.length > 0 && (
          <section className={chartStyles.chartSection}>
            <div className={chartStyles.chartSectionToolbar}>
              <div className={chartStyles.chartSectionMeta}>
                <span className={chartStyles.chartSectionTitle}>Oven Trend Chart</span>
                <span className={chartStyles.chartSectionSub}>{chartData.length} records · {spec.machineNo}</span>
              </div>
            </div>
            <div className={chartStyles.chartCard}>
              <div className={chartStyles.chartHeader}>
                <h3 className={chartStyles.chartTitle}>Oven Temperature Trend</h3>
                <div className={chartStyles.chartLegend}>
                  {[
                    { color:colors.error,   label:`USL ${spec.max} / LSL ${spec.min} ${spec.unit}`, dash:true },
                    { color:colors.warning, label:`UCL ${spec.ucl} / LCL ${spec.lcl}`,              dash:true },
                    { color:'#16a34a',      label:`CL ${spec.cl}`,                                  dash:false },
                  ].map((item,i) => (
                    <div key={i} style={{ display:'flex',alignItems:'center',gap:6 }}>
                      <span style={{ display:'inline-block',width:22,height:0,borderTop:`2px ${item.dash?'dashed':'solid'} ${item.color}`,opacity:0.9 }}/>
                      <span style={{ fontSize:10,color:'var(--text-400)',fontFamily:'var(--font-mono)',fontWeight:600 }}>{item.label}</span>
                    </div>
                  ))}
                  <button className={chartStyles.tableToggleBtn} onClick={() => setShowTable(p=>!p)} aria-pressed={showTable}>
                    {showTable ? 'Chart' : 'Table'}
                  </button>
                </div>
              </div>

              {showTable ? (
                <div className={tableStyles.wrap}>
                  <div className={tableStyles.summary}>
                    <span className={tableStyles.summaryTotal}>{records.length} records</span>
                    <span className={tableStyles.summarySep}/>
                    {countOk>0   && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOk}`}><span className={tableStyles.summaryDot} style={{ background:'#059669' }}/>{countOk} OK</span>}
                    {countWarn>0 && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryWarn}`}><span className={tableStyles.summaryDot} style={{ background:'#d97706' }}/>{countWarn} Warn</span>}
                    {countOoc>0  && <span className={`${tableStyles.summaryItem} ${tableStyles.summaryOoc}`}><span className={tableStyles.summaryDot} style={{ background:'#dc2626' }}/>{countOoc} OOC</span>}
                  </div>
                  <div className={tableStyles.scroll}>
                    <table className={tableStyles.table} style={{ tableLayout:'fixed', width:'100%' }}>
                      <thead>
                        <tr>
                          <th className={tableStyles.th} style={{ width:120 }}>Date</th>
                          <th className={tableStyles.th} style={{ width:90 }}>Time</th>
                          <th className={`${tableStyles.th} ${tableStyles.thNum}`} style={{ width:130 }}>Temp ({spec.unit})</th>
                          <th className={tableStyles.th} style={{ width:100 }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {records.map((r, i) => {
                          const st = getTempStatus(r.temp, spec)
                          return (
                            <tr key={r.id} className={`${tableStyles.row} ${i%2===1?tableStyles.rowEven:''} ${st==='ooc'?tableStyles.rowOoc:st==='warn'?tableStyles.rowWarn:''}`}>
                              <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{fmtDate(r.date)}</td>
                              <td className={`${tableStyles.td} ${tableStyles.tdMono}`}>{fmtTime(r.time)}</td>
                              <td className={`${tableStyles.td} ${tableStyles.tdNum} ${tableStyles.tdMono} ${tableStyles.tdPrimary}`}>{r.temp.toFixed(2)}</td>
                              <td className={tableStyles.td}>
                                <span className={`${tableStyles.statusBadge} ${st==='ok'?tableStyles.status_ok:st==='warn'?tableStyles.status_warn:tableStyles.status_ooc}`}>
                                  <span className={tableStyles.statusDot} style={{ background: st==='ok'?'#059669':st==='warn'?'#d97706':'#dc2626' }}/>
                                  {st.toUpperCase()}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className={chartStyles.chartWrap}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top:16,right:24,left:0,bottom:70 }}>
                      <defs>
                        <linearGradient id="ovenGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={colors.accent} stopOpacity={0.15}/>
                          <stop offset="100%" stopColor={colors.accent} stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={colors.grid} vertical={false}/>
                      <XAxis dataKey="label" stroke={colors.axis} tick={{ fontSize:10,dy:10,dx:14,fill:colors.axis }} tickLine={false} axisLine={{ stroke:colors.axis,strokeOpacity:0.4 }} angle={40} textAnchor="start" interval={tickInterval} height={70}/>
                      <YAxis domain={domain} tick={{ fontSize:11,fill:colors.axis }} tickLine={false} axisLine={false} tickFormatter={(v:number)=>v.toFixed(1)} width={52}/>
                      <Tooltip content={<OvenTooltip spec={spec}/>} cursor={{ stroke:colors.axis,strokeWidth:1,strokeDasharray:'4 2',opacity:0.5 }}/>
                      <ReferenceLine y={spec.max} stroke={colors.error}   strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85}/>
                      <ReferenceLine y={spec.min} stroke={colors.error}   strokeDasharray="7 4" strokeWidth={1.5} strokeOpacity={0.85}/>
                      <ReferenceLine y={spec.ucl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85}/>
                      <ReferenceLine y={spec.lcl} stroke={colors.warning} strokeDasharray="5 3" strokeWidth={1.2} strokeOpacity={0.85}/>
                      <ReferenceLine y={spec.cl}  stroke="#16a34a"        strokeWidth={1.5}     strokeOpacity={0.6}/>
                      <Area type="monotone" dataKey="temp" stroke="none" fill="url(#ovenGrad)" dot={false} activeDot={false} legendType="none" isAnimationActive={false}/>
                      <Line
                        type="monotone"
                        dataKey="temp"
                        stroke={colors.accent}
                        strokeWidth={2.5}
                        strokeOpacity={0.95}
                        dot={(p: { cx?: number; cy?: number; payload?: OvenDotPayload }) => (
                          <OvenDot key={`o-${p.payload?.rawDate}-${p.payload?.rawTime}`} {...p}/>
                        )}
                        activeDot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </section>
        )}

        {applied && chartData.length === 0 && !loading && (
          <div className={layoutStyles.emptyState}>
            <p>No records found for {formatMonthDisplay(month)}.</p>
          </div>
        )}

      </main>
    </div>
  )
}