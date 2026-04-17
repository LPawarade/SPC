// utils/inputHelpers.ts

export const preventScrollChange = (e: React.WheelEvent<HTMLInputElement>) => {
    e.currentTarget.blur()
  }
  
  export const preventPageUpDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'PageUp'   ||
      e.key === 'PageDown' ||
      e.key === 'ArrowUp'  ||
      e.key === 'ArrowDown'||
      e.key === 'Home'     ||
      e.key === 'End'
    ) {
      e.preventDefault()
    }
  }