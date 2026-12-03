import {
  App,
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  SuggestModal,
  TFile,
  editorInfoField,
  setIcon,
} from "obsidian";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { RangeSetBuilder, StateEffect } from "@codemirror/state";

const FM_KEY = "paragraph-links";
const refreshEffect = StateEffect.define<null>();

interface Para {
  from: number; // offset of paragraph start
  to: number; // offset of paragraph end (end of last line)
  id: string | null;
  text: string; // plain text without block id
}

/* ---------- Paragraph parsing ---------- */

// First lines that mean "this block is NOT a plain paragraph"
const EXCLUDE =
  /^(\s{0,3}#{1,6}\s|\s*>|\s*([-*+]|\d+[.)])\s|\s*\||\s*(-{3,}|\*{3,}|_{3,})\s*$|\s*\$\$|\s*<|\s*\[\^|( {4}|\t))/;
const ID_RE = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;

function parseParagraphs(text: string): Para[] {
  const lines = text.split("\n");
  const offsets: number[] = [];
  let acc = 0;
  for (const l of lines) {
    offsets.push(acc);
    acc += l.length + 1;
  }

  let i = 0;
  if (lines[0]?.trim() === "---") {
    let j = 1;
    while (j < lines.length) {
      const t = (lines[j] ?? "").trim();
      if (t === "---" || t === "...") break;
      j++;
    }
    i = j + 1;
  }

  const result: Para[] = [];
  let first = -1;
  let last = -1;
  let inFence = false;

  const flush = () => {
    if (first >= 0) {
      const firstLine = lines[first] ?? "";
      const lastLine = lines[last] ?? "";
      if (!EXCLUDE.test(firstLine)) {
        const m = lastLine.match(ID_RE);
        const body = lines
          .slice(first, last + 1)
          .map((l, idx, arr) =>
            idx === arr.length - 1 ? l.replace(ID_RE, "") : l
          )
          .join(" ")
          .trim();
        result.push({
          from: offsets[first] ?? 0,
          to: (offsets[last] ?? 0) + lastLine.length,
          id: m?.[1] ?? null,
          text: body,
        });
      }
    }
    first = -1;
    last = -1;
  };

  for (; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (line.trim() === "") {
      flush();
      continue;
    }
    if (first < 0) first = i;
    last = i;
  }
  flush();
  return result;
}

function snippet(text: string, max = 60): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max) + "…" : t || "(empty)";
}

function newId(): string {
  return Math.random().toString(36).slice(2, 8);
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

/* ---------- Widget (the link icon) ---------- */

class LinkWidget extends WidgetType {
  constructor(private plugin: ParagraphLinksPlugin, private count: number) {
    super();
  }

  eq(other: LinkWidget): boolean {
    return other.count === this.count;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = createSpan({
      cls: "pl-widget" + (this.count > 0 ? " pl-has-links" : ""),
    });
    el.setAttribute(
      "aria-label",
      this.count > 0 ? `${this.count} linked paragraph(s)` : "Link paragraph"
    );
    const icon = el.createSpan();
    setIcon(icon, "link");
    if (this.count > 0) el.createSpan({ cls: "pl-count", text: String(this.count) });

    el.addEventListener("mousedown", (e) => e.preventDefault());
    el.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pos = view.posAtDOM(el);
      this.plugin.openMenu(view, pos, e);
    });
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildExtension(plugin: ParagraphLinksPlugin) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }

      update(u: ViewUpdate) {
        if (
          u.docChanged ||
          u.viewportChanged ||
          u.transactions.some((t) => t.effects.some((e) => e.is(refreshEffect)))
        ) {
          this.decorations = this.build(u.view);
        }
      }

      build(view: EditorView): DecorationSet {
        const file = view.state.field(editorInfoField, false)?.file;
        if (!file) return Decoration.none;
        const links = plugin.readLinks(file);
        const builder = new RangeSetBuilder<Decoration>();
        for (const p of parseParagraphs(view.state.doc.toString())) {
          const count = p.id
            ? links.filter((l) => l[0] === p.id || l[1] === p.id).length
            : 0;
          builder.add(
            p.to,
            p.to,
            Decoration.widget({ widget: new LinkWidget(plugin, count), side: 1 })
          );
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/* ---------- Paragraph picker modal ---------- */

class ParagraphSuggestModal extends SuggestModal<Para> {
  constructor(
    app: App,
    private items: Para[],
    private onChoose: (p: Para) => void
  ) {
    super(app);
    this.setPlaceholder("Search for a paragraph to link…");
  }

  getSuggestions(query: string): Para[] {
    const q = query.toLowerCase();
    return this.items.filter((p) => p.text.toLowerCase().includes(q));
  }

  renderSuggestion(p: Para, el: HTMLElement) {
    el.createDiv({ text: snippet(p.text, 100) });
  }

  onChooseSuggestion(p: Para) {
    this.onChoose(p);
  }
}

/* ---------- Plugin ---------- */

export default class ParagraphLinksPlugin extends Plugin {
  async onload() {
    this.registerEditorExtension(buildExtension(this));

    this.registerEvent(
      this.app.metadataCache.on("changed", () => this.refreshAll())
    );
    this.registerEvent(this.app.workspace.on("file-open", () => this.refreshAll()));
  }

  refreshAll() {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) {
        const cm = (leaf.view.editor as unknown as { cm?: EditorView }).cm;
        cm?.dispatch({ effects: refreshEffect.of(null) });
      }
    });
  }

  /** All links of a file as [idA, idB] pairs (read from frontmatter). */
  readLinks(file: TFile): [string, string][] {
    const fm: Record<string, unknown> | undefined =
      this.app.metadataCache.getFileCache(file)?.frontmatter;
    const raw = fm?.[FM_KEY];
    if (!Array.isArray(raw)) return [];
    const entries: unknown[] = raw;
    return entries
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.split("|"))
      .filter((p) => p.length === 2) as [string, string][];
  }

  openMenu(view: EditorView, pos: number, evt: MouseEvent) {
    const mv = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!mv || !mv.file) return;
    const file = mv.file;

    const paras = parseParagraphs(view.state.doc.toString());
    const current = paras.find((p) => pos >= p.from && pos <= p.to);
    if (!current) return;

    const otherIds = current.id
      ? this.readLinks(file)
          .filter((l) => l[0] === current.id || l[1] === current.id)
          .map((l) => (l[0] === current.id ? l[1] : l[0]))
      : [];

    const entries = otherIds.map((id) => ({
      id,
      para: paras.find((p) => p.id === id) ?? null,
    }));

    const menu = new Menu();

    for (const e of entries) {
      menu.addItem((item) => {
        item
          .setTitle(e.para ? snippet(e.para.text) : "(missing paragraph)")
          .setIcon("arrow-up-right")
          .setDisabled(!e.para)
          .onClick(() => this.goTo(mv, e.id));
      });
    }

    if (entries.length > 0) menu.addSeparator();

    for (const e of entries) {
      menu.addItem((item) => {
        item
          .setTitle("Remove: " + (e.para ? snippet(e.para.text, 40) : "(missing)"))
          .setIcon("unlink")
          .onClick(() => this.removeLink(file, current.id as string, e.id));
      });
    }

    if (entries.length > 0) menu.addSeparator();

    menu.addItem((item) => {
      item
        .setTitle("Add link…")
        .setIcon("plus")
        .onClick(() => {
          const already = new Set(otherIds);
          const candidates = parseParagraphs(view.state.doc.toString()).filter(
            (p) =>
              !(p.from === current.from) && !(p.id && already.has(p.id))
          );
          if (candidates.length === 0) {
            new Notice("No other paragraphs available to link.");
            return;
          }
          new ParagraphSuggestModal(this.app, candidates, (target) => {
            void this.addLink(mv, current, target);
          }).open();
        });
    });

    menu.showAtMouseEvent(evt);
  }

  goTo(mv: MarkdownView, id: string) {
    const editor = mv.editor;
    const target = parseParagraphs(editor.getValue()).find((p) => p.id === id);
    if (!target) {
      new Notice("Linked paragraph not found.");
      return;
    }
    const pos = editor.offsetToPos(target.from);
    editor.setCursor(pos);
    editor.scrollIntoView({ from: pos, to: pos }, true);
    editor.focus();
  }

  async addLink(mv: MarkdownView, a: Para, b: Para) {
    const file = mv.file;
    if (!file) return;
    const cm = (mv.editor as unknown as { cm: EditorView }).cm;

    const idA = a.id ?? newId();
    const idB = b.id ?? newId();

    const changes: { from: number; insert: string }[] = [];
    if (!a.id) changes.push({ from: a.to, insert: ` ^${idA}` });
    if (!b.id) changes.push({ from: b.to, insert: ` ^${idB}` });
    if (changes.length > 0) {
      cm.dispatch({ changes });
      await mv.save(); // make sure the block ids are on disk before touching frontmatter
    }

    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const data = fm as Record<string, unknown>;
      const raw = data[FM_KEY];
      const arr: string[] = Array.isArray(raw)
        ? (raw as unknown[]).filter((s): s is string => typeof s === "string")
        : [];
      const key = pairKey(idA, idB);
      if (!arr.includes(key)) arr.push(key);
      data[FM_KEY] = arr;
    });
  }

  async removeLink(file: TFile, idA: string, idB: string) {
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const data = fm as Record<string, unknown>;
      const raw = data[FM_KEY];
      const arr: string[] = Array.isArray(raw)
        ? (raw as unknown[]).filter((s): s is string => typeof s === "string")
        : [];
      const key = pairKey(idA, idB);
      const next = arr.filter((k) => k !== key);
      if (next.length > 0) data[FM_KEY] = next;
      else delete data[FM_KEY];
    });
  }
}
