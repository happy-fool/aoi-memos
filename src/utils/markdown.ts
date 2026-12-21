import { marked } from "marked";
import DOMPurify from "dompurify";

// Extract #tags while ignoring code blocks, inline code, and URL fragments
export function extractTags(content: string): string[] {
  const stripped = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ");

  const tagRegex = /(?:^|[\s\u3000(（[【])#([\p{L}\p{N}_\-/]{1,40})/gu;
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(stripped)) !== null) {
    const cleaned = match[1].replace(/\/+$/, "");
    if (cleaned && !/^\d+$/.test(cleaned)) {
      found.add(cleaned);
    }
  }
  return Array.from(found);
}

// Toggle N-th markdown checkbox (- [ ] / - [x]) in raw markdown
export function toggleCheckboxAtIndex(content: string, targetIndex: number): string {
  let index = 0;
  return content.replace(/^([ \t]*(?:[-*+]|\d+\.)[ \t]+\[)([ xX])(\])/gm, (full, prefix, mark, suffix) => {
    if (index++ === targetIndex) {
      return `${prefix}${mark === " " ? "x" : " "}${suffix}`;
    }
    return full;
  });
}

// Render markdown safely with interactive task checkboxes & clickable #tags
export function renderMemoMarkdown(content: string): string {
  let taskIndex = 0;

  // Convert standalone #tags outside code fences/inline code into styled span buttons
  const tokens: string[] = [];
  const placeholderText = content.replace(/(```[\s\S]*?```|`[^`\n]+`|https?:\/\/\S+)/g, (m) => {
    const idx = tokens.length;
    tokens.push(m);
    return `@@CODE_TOKEN_${idx}@@`;
  });

  const withTags = placeholderText.replace(
    /(^|[\s\u3000(（[【])#([\p{L}\p{N}_\-/]{1,40})/gu,
    (full, lead, tag) => {
      if (/^\d+$/.test(tag)) return full;
      const safeTag = tag.replace(/"/g, "&quot;");
      return `${lead}<span class="memo-tag-chip" data-tag="${safeTag}">#${safeTag}</span>`;
    }
  );

  const restored = withTags.replace(/@@CODE_TOKEN_(\d+)@@/g, (_, idx) => tokens[Number(idx)] ?? "");

  const renderer = new marked.Renderer();
  renderer.checkbox = ({ checked }) => {
    const idx = taskIndex++;
    return `<input type="checkbox" class="memo-task-checkbox" data-task-index="${idx}" ${
      checked ? "checked" : ""
    } />`;
  };
  renderer.link = ({ href, title, text }) => {
    const safeHref = href || "#";
    const titleAttr = title ? ` title="${title.replace(/"/g, "&quot;")}"` : "";
    return `<a href="${safeHref}" data-external-link="true"${titleAttr} rel="noopener noreferrer">${text}</a>`;
  };

  const rawHtml = marked.parse(restored, {
    gfm: true,
    breaks: true,
    renderer,
  }) as string;

  return DOMPurify.sanitize(rawHtml, {
    ADD_ATTR: ["data-tag", "data-task-index", "data-external-link", "checked"],
  });
}
