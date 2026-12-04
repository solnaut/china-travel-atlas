import { Sparkles, X } from 'lucide-react'

export function BlindBoxToast({ message, blind, onClose }: { message: string; blind: boolean; onClose(): void }) {
  return <div className="atlas-toast" role="status">{blind && <Sparkles size={19} />}<span>{message}</span>
    <button className="icon-button" aria-label="关闭提示" onClick={onClose}><X size={15} /></button>
  </div>
}

