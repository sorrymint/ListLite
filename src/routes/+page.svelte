<script lang="ts">
	import { resolve } from '$app/paths';
	import dashboardShot from '#lib/assets/screenshots/dashboard.webp?enhanced';
	import listShot from '#lib/assets/screenshots/list.webp?enhanced';
	import taskShot from '#lib/assets/screenshots/task.webp?enhanced';

	const features = [
		{ title: 'Feature 1', accent: 'border-t-[#96f2d7]' },
		{ title: 'Feature 2', accent: 'border-t-[#a5d8ff]' },
		{ title: 'Feature 3', accent: 'border-t-[#d0bfff]' }
	];
	const slides = [
		{
			image: dashboardShot,
			alt: 'Lists dashboard with personal and shared lists, including a weekend camping trip'
		},
		{ image: listShot, alt: 'Camping trip task list showing priorities and due dates' },
		{ image: taskShot, alt: 'Task editor showing a formatted preview of the booking details' }
	];
	const faqColumns = [
		['Question 1', 'Question 2'],
		['Question 3', 'Question 4']
	];

	let currentSlide = $state(0);

	function showSlide(index: number) {
		currentSlide = (index + slides.length) % slides.length;
	}

	const focusRing =
		'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-500';
	const control = `min-h-11 min-w-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-teal-700 hover:bg-slate-50 ${focusRing}`;
</script>

<svelte:head>
	<title>LiteList - Simple collaborative to-do lists</title>
</svelte:head>

<div class="min-h-screen bg-slate-50 text-slate-600">
	<header class="border-b border-slate-200 bg-white">
		<nav
			aria-label="Main"
			class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3"
		>
			<a
				href={resolve('/')}
				class={['flex items-center gap-2 text-lg font-bold text-slate-900', focusRing]}
			>
				<img src="/icons/favicon.svg" alt="" class="h-10 w-auto" />
				LiteList
			</a>
			<div class="flex items-center gap-2">
				<a
					href={resolve('/auth')}
					class={[
						'inline-flex min-h-11 items-center rounded-lg px-4 font-semibold text-teal-700 hover:bg-slate-50',
						focusRing
					]}
				>
					Sign In
				</a>
				<a
					href={resolve('/auth')}
					class={[
						'inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 font-semibold text-white hover:bg-teal-800',
						focusRing
					]}
				>
					Sign Up
				</a>
			</div>
		</nav>
	</header>

	<main class="mx-auto max-w-5xl space-y-16 px-4 py-12">
		<section
			aria-labelledby="hero-heading"
			class="flex flex-col items-center gap-6 text-center sm:flex-row sm:text-left"
		>
			<div class="sm:flex-1">
				<h1 id="hero-heading" class="mb-4 text-4xl font-bold text-slate-900 sm:text-5xl">
					Lorem ipsum
				</h1>
				<p class="text-lg">Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>
			</div>
			<img src="/icons/icon-no-bg.svg" alt="Hero" class="w-56 sm:w-80" />
		</section>

		<div class="grid gap-16 lg:grid-cols-2 lg:items-start lg:gap-8">
			<section aria-labelledby="preview-heading">
				<h2 id="preview-heading" class="mb-6 text-2xl font-bold text-slate-900">App preview</h2>
				<div
					role="group"
					aria-roledescription="carousel"
					aria-label="App screenshots"
					class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
				>
					<div class="grid grid-cols-2 items-center gap-3 sm:grid-cols-[auto_1fr_auto]">
						<div
							aria-live="polite"
							class="col-span-2 mx-auto w-full max-w-64 sm:order-2 sm:col-span-1"
							id="preview-slide"
						>
							<enhanced:img
								src={slides[currentSlide].image}
								alt={slides[currentSlide].alt}
								loading={currentSlide === 0 ? 'eager' : 'lazy'}
								fetchpriority={currentSlide === 0 ? 'high' : 'auto'}
								sizes="(max-width: 322px) calc(100vw - 66px), 256px"
								class="h-auto w-full rounded-2xl border border-slate-200"
							/>
						</div>
						<button
							type="button"
							aria-controls="preview-slide"
							onclick={() => showSlide(currentSlide - 1)}
							class={['sm:order-1', control]}
						>
							Previous
						</button>
						<button
							type="button"
							aria-controls="preview-slide"
							onclick={() => showSlide(currentSlide + 1)}
							class={['sm:order-3', control]}
						>
							Next
						</button>
					</div>
					<div class="mt-4 flex justify-center gap-2">
						{#each slides as slide, index (slide.alt)}
							<button
								type="button"
								aria-label="Show slide {index + 1}"
								aria-controls="preview-slide"
								aria-current={index === currentSlide ? 'true' : undefined}
								onclick={() => showSlide(index)}
								class={[
									control,
									'aria-[current=true]:border-teal-700 aria-[current=true]:bg-[#96f2d7] aria-[current=true]:text-slate-900'
								]}
							>
								{index + 1}
							</button>
						{/each}
					</div>
				</div>
			</section>

			<section aria-labelledby="features-heading">
				<h2 id="features-heading" class="mb-6 text-2xl font-bold text-slate-900">Features</h2>
				<div class="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
					{#each features as feature (feature.title)}
						<div
							class={[
								'rounded-xl border border-t-4 border-slate-200 bg-white p-5 shadow-sm',
								feature.accent
							]}
						>
							<h3 class="mb-2 font-bold text-slate-900">{feature.title}</h3>
							<p>Lorem ipsum dolor sit amet.</p>
						</div>
					{/each}
				</div>
			</section>
		</div>

		<section aria-labelledby="tech-heading">
			<h2 id="tech-heading" class="mb-6 text-2xl font-bold text-slate-900">Tech stack</h2>
			<div class="grid gap-4 sm:grid-cols-3">
				<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="mb-2 font-bold text-slate-900">Svelte</h3>
					<p>Lorem ipsum dolor sit amet.</p>
				</div>
				<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="mb-2 font-bold text-slate-900">Supabase</h3>
					<p>Lorem ipsum dolor sit amet.</p>
				</div>
				<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="mb-2 font-bold text-slate-900">Diagram</h3>
					<div
						role="img"
						aria-label="Mermaid diagram placeholder"
						class="grid aspect-video place-items-center rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-2 text-center text-sm"
					>
						Mermaid diagram placeholder
					</div>
				</div>
			</div>
		</section>

		<section aria-labelledby="faq-heading">
			<h2 id="faq-heading" class="mb-6 text-2xl font-bold text-slate-900">FAQ</h2>
			<div class="grid items-start gap-3 sm:grid-cols-2">
				{#each faqColumns as questions, column (column)}
					<div class="space-y-3">
						{#each questions as question (question)}
							<details class="rounded-xl border border-slate-200 bg-white shadow-sm">
								<summary
									class={['cursor-pointer rounded-xl p-4 font-semibold text-slate-900', focusRing]}
								>
									{question}
								</summary>
								<p class="px-4 pb-4">Lorem ipsum dolor sit amet.</p>
							</details>
						{/each}
					</div>
				{/each}
			</div>
		</section>
	</main>

	<footer class="border-t border-slate-200 bg-white">
		<div class="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-6 px-4 py-6">
			<span class="font-bold text-slate-900">LiteList</span>
			<!-- svelte-ignore a11y_invalid_attribute -->
			<a href="#" class={['inline-flex min-h-11 items-center gap-2 hover:underline', focusRing]}>
				<img src="/icons/GitHub_Invertocat_Black.svg" alt="" class="size-5" />
				GitHub
			</a>
			<!-- svelte-ignore a11y_invalid_attribute -->
			<a href="#" class={['inline-flex min-h-11 items-center gap-2 hover:underline', focusRing]}>
				<img src="/icons/LinkedIn_icon.svg" alt="" class="size-5" />
				LinkedIn
			</a>
		</div>
	</footer>
</div>
