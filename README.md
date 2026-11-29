# Paragraph Linker

A personal-use [Obsidian](https://obsidian.md) plugin that creates **bidirectional** and **multiple** links between paragraphs within the same Markdown file.

Unlike standard `[[Page]]` links, links are not written inline within the text; instead, they are managed via a small icon next to each paragraph.

![Paragraph Linker demo](docs/demo.gif)

## Features

- Paragraphs are automatically detected (headings, lists, blockquotes, tables, code blocks, frontmatter, etc. are excluded).
- A small link icon appears at the end of each paragraph. For paragraphs with links, the link count is displayed next to the icon.
- Clicking the icon opens a menu where:
  - linked paragraphs are listed, and clicking one moves the cursor to that paragraph,
  - existing links can be removed individually,
  - a new link can be added from a searchable list via **Add link…**.
- A single paragraph can be linked to multiple paragraphs.
- Links are bidirectional: when A is linked to B, the link appears on both paragraphs; removing it removes it from both sides.
- Even if the paragraph text is edited, the link is not lost because it is tied to an ID rather than the text. Paragraphs with identical text are also distinguished from one another.

## How it works

1. The first time you link a paragraph, it is assigned a short, unique block ID appended to the end of the paragraph as `^abc123` (Obsidian's native block ID format).
2. Link pairs are stored in the file's frontmatter:

```yaml
---
paragraph-links:
  - abc123|xyz789
  - abc123|k4m2pq
---
```

3. Because pairs are written in a sorted order, `A|B` and `B|A` are treated as the same entry, preventing duplicate records.



## Usage

1. Click the link icon at the end of the paragraph you want to link.
2. Select **Add link…** and type part of the target paragraph's text into the search box.
3. Select the target; the link now appears on both paragraphs.
4. To remove a link, click the icon and select the **Remove: …** row.

## Known limitations

- **Reading View is not supported.** Icons are rendered as an editor (CodeMirror) extension; it currently works in Live Preview and Source mode.
- IDs (`^blockid`) and link data (frontmatter) are stored **inside the file**; a separate `data.json` is not used.
- Links can only be created between paragraphs **within the same file**.
- If the `^blockid` at the end of a paragraph is manually deleted, that link appears as `(missing paragraph)` in the menu; the frontmatter entry can be cleaned up manually.
- If the file is moved or renamed, links will not break because the data lives inside the file itself.

## Roadmap

- [ ] Reading View support
- [ ] Storing IDs and links in `data.json` (to keep the Markdown file clean)
- [ ] Automatic cleanup of removed/orphaned IDs


## License

This project is licensed under the [MIT License](LICENSE).
