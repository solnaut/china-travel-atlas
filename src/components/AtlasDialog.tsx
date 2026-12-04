import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export function AtlasDialog({ title, children, onClose, className = '', suspended = false }: {
  title: string; children: ReactNode; onClose(): void; className?: string; suspended?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    if (!suspended) dialog.showModal()
    return () => dialog.close()
  }, [suspended])
  return <dialog ref={ref} className={'atlas-dialog ' + className} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="dialog-shell">
      <header className="dialog-heading"><h2 id={id}>{title}</h2>
        <button type="button" className="icon-button" aria-label="关闭弹窗" onClick={onClose}><X size={19} /></button></header>
      <div className="dialog-content">{children}</div>
    </div>
  </dialog>
}

