import {
  BoldItalicUnderlineToggles, InsertCodeBlock, InsertTable, ListsToggle, MDXEditor, SingleChoiceToggleGroup, codeBlockPlugin, convertSelectionToNode$, currentBlockType$,
  headingsPlugin, linkPlugin, listsPlugin, markdownShortcutPlugin, quotePlugin, tablePlugin, thematicBreakPlugin, toolbarPlugin, useCodeBlockEditorContext,
  type BlockType, type CodeBlockEditorDescriptor,
} from "@mdxeditor/editor";
import { useCellValue, usePublisher } from "@mdxeditor/gurx";
import { $createHeadingNode, $createQuoteNode } from "@lexical/rich-text";
import { $createParagraphNode } from "lexical";
import { Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, Pilcrow, TextQuote } from "lucide-react";
import type { ReactNode } from "react";
import { t, tf } from "./i18n";
import "@mdxeditor/editor/style.css";

type Props = {
  markdown: string;
  dark: boolean;
  overlayContainer: HTMLElement;
  onChange: (markdown: string) => void;
  onError: () => void;
};

const codeBlockEditor: CodeBlockEditorDescriptor = {
  priority: 0,
  match: () => true,
  Editor: ({ code }) => {
    const context = useCodeBlockEditorContext();
    return <textarea className="note-code-block" aria-label={t("Bloque de código")} defaultValue={code}
      onChange={(event) => context.setCode(event.target.value)} onKeyDown={(event) => event.nativeEvent.stopImmediatePropagation()} />;
  },
};

function BlockTypeButtons() {
  const currentBlockType = useCellValue(currentBlockType$);
  const convertSelection = usePublisher(convertSelectionToNode$);
  const headings = [
    { value: "h1", Icon: Heading1 }, { value: "h2", Icon: Heading2 }, { value: "h3", Icon: Heading3 },
    { value: "h4", Icon: Heading4 }, { value: "h5", Icon: Heading5 }, { value: "h6", Icon: Heading6 },
  ] as const;
  const items: { title: string; value: BlockType; contents: ReactNode }[] = [
    { title: t("Párrafo"), value: "paragraph", contents: <Pilcrow size={18} aria-hidden="true" /> },
    ...headings.map(({ value, Icon }, index) => ({
      title: tf("Encabezado {level}", { level: index + 1 }), value, contents: <Icon size={18} aria-hidden="true" />,
    })),
    { title: t("Cita"), value: "quote", contents: <TextQuote size={18} aria-hidden="true" /> },
  ];
  return <SingleChoiceToggleGroup value={currentBlockType} items={items} onChange={(value) => {
    if (value === "paragraph") convertSelection(() => $createParagraphNode());
    else if (value === "quote") convertSelection(() => $createQuoteNode());
    else if (value) convertSelection(() => $createHeadingNode(value));
  }} />;
}

export default function NotesEditor({ markdown, dark, overlayContainer, onChange, onError }: Props) {
  return <MDXEditor
    markdown={markdown}
    trim={false}
    suppressHtmlProcessing
    overlayContainer={overlayContainer}
    className={dark ? "dark-theme notes-editor" : "notes-editor"}
    contentEditableClassName="notes-editor-content"
    onChange={(value, initialNormalization) => { if (!initialNormalization) onChange(value); }}
    onError={onError}
    translation={(key, fallback, interpolations) => {
      switch (key) {
        case "contentArea.editableMarkdown":
        case "toolbar.toggleGroup": return t("Contenido");
        case "toolbar.bold":
        case "toolbar.removeBold": return t("Negrita");
        case "toolbar.italic":
        case "toolbar.removeItalic": return t("Cursiva");
        case "toolbar.bulletedList": return t("Lista con viñetas");
        case "toolbar.numberedList": return t("Lista numerada");
        case "toolbar.blockTypes.paragraph": return t("Párrafo");
        case "toolbar.blockTypes.quote": return t("Cita");
        case "toolbar.blockTypes.heading": return tf("Encabezado {level}", { level: Number(interpolations?.level) });
        case "toolbar.blockTypeSelect.selectBlockTypeTooltip":
        case "toolbar.blockTypeSelect.placeholder": return t("Tipo de bloque");
        case "toolbar.codeBlock": return t("Bloque de código");
        case "toolbar.table": return t("Insertar tabla");
        case "table.deleteTable": return t("Eliminar tabla");
        case "table.columnMenu": return t("Menú de columna");
        case "table.textAlignment": return t("Alineación del texto");
        case "table.alignLeft": return t("Alinear a la izquierda");
        case "table.alignCenter": return t("Alinear al centro");
        case "table.alignRight": return t("Alinear a la derecha");
        case "table.insertColumnLeft": return t("Insertar columna a la izquierda");
        case "table.insertColumnRight": return t("Insertar columna a la derecha");
        case "table.deleteColumn": return t("Eliminar columna");
        case "table.rowMenu": return t("Menú de fila");
        case "table.insertRowAbove": return t("Insertar fila arriba");
        case "table.insertRowBelow": return t("Insertar fila abajo");
        case "table.deleteRow": return t("Eliminar fila");
        default: return fallback;
      }
    }}
    plugins={[
      headingsPlugin(), listsPlugin(), quotePlugin(), thematicBreakPlugin(), linkPlugin(), tablePlugin(),
      codeBlockPlugin({ defaultCodeBlockLanguage: "", codeBlockEditorDescriptors: [codeBlockEditor] }), markdownShortcutPlugin(),
      toolbarPlugin({ toolbarContents: () => <><BlockTypeButtons /><BoldItalicUnderlineToggles options={["Bold", "Italic"]} /><ListsToggle options={["bullet", "number"]} /><InsertCodeBlock /><InsertTable /></> }),
    ]}
  />;
}
