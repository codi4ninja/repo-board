import { isValidElement, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import { t } from "./i18n";

let nextDiagramId = 0;

function MermaidDiagram({ source }: { source: string }) {
  const [result, setResult] = useState<{ source: string; svg?: string; error?: true }>();

  useEffect(() => {
    let active = true;
    const id = `mermaid-diagram-${++nextDiagramId}`;
    void import("mermaid").then(async ({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        htmlLabels: true,
        suppressErrorRendering: true,
        flowchart: { useMaxWidth: false },
        dompurifyConfig: { FORBID_TAGS: ["style", "img", "image", "iframe", "object", "embed"] },
      });
      try {
        const { svg } = await mermaid.render(id, source);
        if (active) setResult({ source, svg });
      } finally {
        document.getElementById(`d${id}`)?.remove();
      }
    }).catch((error: unknown) => {
      console.error("Mermaid render error:", error);
      if (active) setResult({ source, error: true });
    });
    return () => { active = false; };
  }, [source]);

  if (result?.source !== source) return <p>{t("Cargando…")}</p>;
  if (result.error) return <div role="alert">
    <p>{t("No se pudo mostrar el diagrama Mermaid.")}</p>
    <pre><code>{source}</code></pre>
  </div>;
  return <div className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: result.svg ?? "" }} />;
}

export function MarkdownContent({ markdown }: { markdown: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => /^https?:\/\//i.test(href ?? "") ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt }) => <span className="doc-image-alt">{alt}</span>,
    pre: ({ children }) => {
      if (isValidElement<{ className?: string; children?: unknown }>(children)
        && children.props.className?.split(/\s+/).includes("language-mermaid")
        && typeof children.props.children === "string") {
        return <MermaidDiagram source={children.props.children} />;
      }
      return <pre>{children}</pre>;
    },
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
