<script lang="ts">
  import { renderChat } from '../../models/chat-markdown.mjs';
  let { text }: { text: string } = $props();
  let formatted = $derived(renderChat(text));
</script>

<div class="answer">{@html formatted}</div>

<style>
  .answer { font-size:13px; line-height:1.55; overflow-wrap:anywhere; min-width:0; overflow-x:auto; user-select:text; }
  .answer :global(p) { font-size:inherit; line-height:inherit; white-space:normal; margin:0 0 .65em; }
  .answer :global(strong) { font-weight:800; }
  .answer :global(ul),.answer :global(ol) { margin:.4em 0 .7em; padding-left:1.6em; }
  .answer :global(ul) { list-style:disc; }
  .answer :global(ol) { list-style:decimal; }
  .answer :global(li) { margin:.3em 0; }
  .answer :global(li::marker) { color:var(--accent); }
  .answer :global(:is(h1,h2,h3,h4,h5,h6)) { font-size:1.08em; margin:.8em 0 .35em; font-weight:750; }
  .answer :global(code) { font-family:monospace; background:var(--accent-soft); border-radius:4px; padding:1px 3px; }
  .answer :global(pre) { padding:8px; overflow-x:auto; background:var(--accent-soft); }
  .answer :global(pre code) { background:none; padding:0; }
  .answer :global(blockquote) { border-left:3px solid var(--accent); margin:.6em 0; padding-left:10px; }
  .answer :global(table) { border-collapse:collapse; font-size:12px; width:100%; }
  .answer :global(th),.answer :global(td) { padding:5px 7px; border:1px solid var(--border-card); }
  .answer :global(th) { background:var(--accent-soft); }
  .answer > :global(:first-child) { margin-top:0; }
  .answer > :global(:last-child) { margin-bottom:0; }
</style>
