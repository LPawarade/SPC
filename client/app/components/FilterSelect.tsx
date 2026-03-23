'use client'

// ============================================================
// FilterSelect.tsx — Custom combobox แทน <select> native
// Fixed: empty string value ("All Shifts") can be selected
// ============================================================

import {
  useRef, useState, useEffect, useCallback, useId,
} from 'react'
import { createPortal } from 'react-dom'
import s from './styles/FilterSelect.module.css'

export interface SelectOption {
  value: string | number
  label: string
}

interface FilterSelectProps {
  value:        string | number | undefined
  onChange:     (value: string) => void
  options:      SelectOption[]
  placeholder?: string
  disabled?:    boolean
  className?:   string
}

interface DropdownPos {
  top:    number
  left:   number
  width:  number
  openUp: boolean
}

function norm(v: string | number | undefined | null): string {
  return String(v ?? '').trim()
}

export default function FilterSelect({
  value,
  onChange,
  options,
  placeholder = '— Select —',
  disabled = false,
  className = '',
}: FilterSelectProps) {
  const id     = useId()
  const listId = `${id}-list`

  const [open,    setOpen]    = useState(false)
  const [focused, setFocused] = useState<number>(-1)
  const [pos,     setPos]     = useState<DropdownPos | null>(null)
  const mounted = typeof window !== 'undefined'

  const triggerRef   = useRef<HTMLButtonElement>(null)
  const listRef      = useRef<HTMLUListElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const normalizedValue = norm(value)

  // KEY FIX: ไม่ guard empty string — '' คือ valid value ("All Shifts")
  // guard เฉพาะ undefined เท่านั้น (= ยังไม่ได้เลือกอะไรเลย)
  const selectedIndex = value === undefined
    ? -1
    : options.findIndex(o => norm(o.value) === normalizedValue)

  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined

  const calcPos = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect       = trigger.getBoundingClientRect()
    const viewH      = window.innerHeight
    const spaceBelow = viewH - rect.bottom - 8
    const spaceAbove = rect.top - 8
    const dropH      = Math.min(options.length * 36 + 16, 220)
    const openUp     = spaceBelow < dropH && spaceAbove >= Math.min(dropH, 120)
    const actualH    = openUp ? Math.min(dropH, spaceAbove) : Math.min(dropH, spaceBelow)
    setPos({
      top:    openUp ? rect.top - actualH - 4 : rect.bottom + 4,
      left:   rect.left,
      width:  rect.width,
      openUp,
    })
  }, [options.length])

  const openDropdown = useCallback(() => {
    if (disabled) return
    calcPos()
    setOpen(true)
    setFocused(selectedIndex >= 0 ? selectedIndex : 0)
  }, [disabled, calcPos, selectedIndex])

  const closeDropdown = useCallback(() => {
    setOpen(false)
    setPos(null)
  }, [])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (listRef.current?.contains(target)) return
      if (containerRef.current?.contains(target)) return
      closeDropdown()
    }
    const onScroll = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return
      closeDropdown()
    }
    const onResize = () => closeDropdown()
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open, closeDropdown])

  useEffect(() => {
    if (!open || focused < 0) return
    const el = listRef.current?.children[focused] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [focused, open])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (disabled) return
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (!open) { openDropdown(); break }
        if (focused >= 0 && focused < options.length) {
          onChange(String(options[focused].value))
          closeDropdown()
          triggerRef.current?.focus()
        }
        break
      case 'Escape':
        e.preventDefault()
        closeDropdown()
        triggerRef.current?.focus()
        break
      case 'ArrowDown':
        e.preventDefault()
        if (!open) { openDropdown(); break }
        setFocused(f => Math.min(f + 1, options.length - 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        if (!open) { openDropdown(); break }
        setFocused(f => Math.max(f - 1, 0))
        break
      case 'Home':
        e.preventDefault()
        setFocused(0)
        break
      case 'End':
        e.preventDefault()
        setFocused(options.length - 1)
        break
      case 'Tab':
        closeDropdown()
        break
    }
  }, [disabled, open, focused, options, onChange, openDropdown, closeDropdown])

  const handleOptionMouseDown = (e: React.MouseEvent, opt: SelectOption) => {
    e.preventDefault()
    onChange(String(opt.value))
    closeDropdown()
    triggerRef.current?.focus()
  }

  const dropdown = open && pos && mounted
    ? createPortal(
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className={s.list}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 9999 }}
        >
          {options.map((opt, i) => {
            const isSelected = i === selectedIndex
            const isFocused  = focused === i
            return (
              <li
                key={`${String(opt.value)}-${i}`}
                role="option"
                aria-selected={isSelected}
                className={[s.option, isSelected ? s.optionSelected : '', isFocused ? s.optionFocused : ''].filter(Boolean).join(' ')}
                onMouseEnter={() => setFocused(i)}
                onMouseDown={e => handleOptionMouseDown(e, opt)}
              >
                {isSelected && (
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className={s.checkIcon}>
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
                <span>{opt.label}</span>
              </li>
            )
          })}
        </ul>,
        document.body,
      )
    : null

  return (
    <>
      <div ref={containerRef} className={`${s.wrap} ${className} ${disabled ? s.disabled : ''}`}>
        <button
          ref={triggerRef}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-disabled={disabled}
          disabled={disabled}
          className={`${s.trigger} ${open ? s.triggerOpen : ''}`}
          onClick={() => open ? closeDropdown() : openDropdown()}
          onKeyDown={handleKeyDown}
        >
          <span className={selected ? s.triggerValue : s.triggerPlaceholder}>
            {selected ? selected.label : placeholder}
          </span>
          <svg className={`${s.chevron} ${open ? s.chevronOpen : ''}`} width="10" height="6" viewBox="0 0 10 6" fill="none" aria-hidden="true">
            <path d="M1 1l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>
      {dropdown}
    </>
  )
}