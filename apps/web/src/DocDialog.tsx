import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import { t } from "./i18n";

export function MarkdownContent({ markdown }: { markdown: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => /^https?:\/\//i.test(href ?? "") ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt }) => <span className="doc-image-alt">{alt}</span>,
  }}>{markdown}</ReactMarkdown>;
}

export function DocDialog({ title, markdown, onClose }: { title: string; markdown: string; onClose: () => void }) {
  return <dialog className="space-picker doc-dialog" aria-labelledby="doc-dialog-title"
    ref={(element) => { if (element && !element.open) element.showModal(); }}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="space-picker-content">
      <div className="panel-heading">
        <span className="eyebrow" id="doc-dialog-title">{t("DOCUMENTACIÓN -")} {title}</span>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} autoFocus onClick={onClose}><X size={18} /></button>
      </div>
      <div className="doc-content"><MarkdownContent markdown={markdown} /></div>
      <div className="modal-actions">
        <button type="button" className="button soft" onClick={onClose}>{t("Cerrar")}</button>
      </div>
    </div>
  </dialog>;
}
