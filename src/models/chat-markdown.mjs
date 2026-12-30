import MarkdownIt from 'markdown-it';

// Only render typography. No HTML, navigation, images or remote content.
const md = new MarkdownIt({ html: false, breaks: true, linkify: false, maxNesting: 20 })
  .disable(['link', 'image', 'autolink', 'reference']);

export function renderChat(text) {
  // Some providers escape list markers and both sides of a bold span.
  // Keep fenced and inline code literal.
  let fence = '';
  const source = text.split('\n').map(line => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark?.startsWith(fence) && line.trim() === mark) fence = '';
      return line;
    }
    if (mark) { fence = mark; return line; }
    if (line.includes('`') || /^ {4}/.test(line)) return line;
    return line.replace(/^( *)\\- /, '$1- ').replace(/\\\*\\\*([^*\n]+?)\\\*\\\*/g, '**$1**');
  }).join('\n');
  return md.render(source);
}
