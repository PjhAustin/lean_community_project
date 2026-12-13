import { element } from "./dom.js";

// A small, explicit Markdown subset for local introductions. No raw HTML,
// executable links or remote resources are interpreted.
function inline(parent: HTMLElement, text: string): void {
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)) {
    if (part.startsWith("`") && part.endsWith("`")) parent.append(element("code", "", part.slice(1, -1)));
    else if (part.startsWith("**") && part.endsWith("**")) parent.append(element("strong", "", part.slice(2, -2)));
    else parent.append(document.createTextNode(part));
  }
}

export function markdownView(source: string): HTMLElement {
  const root = element("div", "markdown");
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: HTMLElement | null = null;
  const flush = () => {
    if (paragraph.length) {
      const p = element("p");
      inline(p, paragraph.join(" "));
      root.append(p);
      paragraph = [];
    }
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("```")) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !lines[i]!.startsWith("```")) code.push(lines[i]!);
      const pre = element("pre");
      pre.append(element("code", "", code.join("\n")));
      root.append(pre);
    } else if (/^#{1,6} /.test(line)) {
      flush();
      const match = /^(#{1,6}) (.*)$/.exec(line)!;
      const heading = element(`h${Math.min(match[1]!.length + 1, 6)}` as "h2");
      inline(heading, match[2]!);
      root.append(heading);
    } else if (/^\s*[-*] /.test(line)) {
      if (paragraph.length) flush();
      if (!list) { list = element("ul"); root.append(list); }
      const li = element("li");
      inline(li, line.replace(/^\s*[-*] /, ""));
      list.append(li);
    } else if (!line.trim()) flush();
    else { list = null; paragraph.push(line); }
  }
  flush();
  return root;
}
