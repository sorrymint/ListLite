<script lang="ts">
	import MarkdownIt from 'markdown-it';

	let { markdown }: { markdown: string } = $props();

	const renderer = new MarkdownIt({
		html: false,
		linkify: false,
		breaks: true
	});

	renderer.disable(['image']);
	renderer.renderer.rules.link_open = (tokens, idx, options, env, self) => {
		const token = tokens[idx];
		token.attrSet('target', '_blank');
		token.attrSet('rel', 'noopener noreferrer');
		return self.renderToken(tokens, idx, options);
	};

	const rendered = $derived(markdown.trim() ? renderer.render(markdown) : '');
</script>

{#if rendered}
	<div class="prose max-w-none prose-slate">
		{@html rendered}
	</div>
{:else}
	<p class="text-sm text-slate-500">Nothing to preview.</p>
{/if}
