<script lang="ts">
	import { resolve } from '$app/paths';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fade } from 'svelte/transition';
	import dashboardShot from '#lib/assets/screenshots/dashboard.webp?enhanced';
	import listShot from '#lib/assets/screenshots/list.webp?enhanced';
	import taskShot from '#lib/assets/screenshots/task.webp?enhanced';

	const features = [
		{
			title: 'Share a List',
			description:
				'Send a list to someone and invite them to help. Everyone in it can add, edit, and check off tasks.',
			accent: 'border-t-[#96f2d7]'
		},
		{
			title: 'Add the Details',
			description:
				'Set a priority, add a due date, or write a longer note when a task needs more than a title.',
			accent: 'border-t-[#a5d8ff]'
		},
		{
			title: 'PWA (Progressive Web App)',
			description:
				'No download or App Store required. In a Chrome based browser, you can install LiteList to your home screen for quick access.',
			accent: 'border-t-[#d0bfff]'
		}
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
		[
			[
				'Why is LiteList a thing?',
				'I used building it to learning Svelte and Supabase. It became something I wanted to share with others.'
			],
			[
				'Do I need an account?',
				'Yep. An account keeps track of your lists and is what lets you share them with other people. Currently, you just sign in with email and password. You also will be sent a confirmation email'
			]
		],
		[
			[
				'Can someone else edit my list?',
				'Anyone you invite can add, edit, and remove tasks in a shared list.'
			],
			[
				'Is my data encrypted?',
				'No :( Maybe one day. For now, it’s just stored in a Supabase database. So only I, your friendly developer, can see it.'
			]
		]
	];

	let currentSlide = $state(0);

	function showSlide(index: number) {
		currentSlide = (index + slides.length) % slides.length;
	}

	const focusRing =
		'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-500';
	const arrowControl = `inline-flex size-11 items-center justify-center rounded-full border border-teal-200 bg-white text-teal-700 motion-safe:transition-colors hover:border-teal-400 hover:bg-teal-50 ${focusRing}`;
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
					Another To-Do List App.
				</h1>
				<p class="text-lg">
					I tend to build a to-do app whenever I learn a new stack. I threw a lot of what I wanted
					into this one, and it ended up being the first one I actually like using myself.
				</p>
			</div>
			<img src="/icons/icon-no-bg.svg" alt="Hero" class="w-40 sm:w-60" />
		</section>

		<div class="grid gap-10 lg:grid-cols-2 lg:items-start lg:gap-8">
			<section aria-labelledby="preview-heading">
				<div
					role="group"
					aria-roledescription="carousel"
					aria-label="App screenshots"
					class="rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
				>
					<div class="rounded-xl p-2" id="preview-slide" aria-live="polite">
						{#key currentSlide}
							<div
								class="mx-auto max-w-60"
								in:fade={{ duration: prefersReducedMotion.current ? 0 : 200 }}
							>
								<enhanced:img
									src={slides[currentSlide].image}
									alt={slides[currentSlide].alt}
									loading={currentSlide === 0 ? 'eager' : 'lazy'}
									fetchpriority={currentSlide === 0 ? 'high' : 'auto'}
									sizes="(max-width: 450px) calc(100vw - 66px), 384px"
									class="h-auto w-full rounded-2xl border border-slate-200 shadow-md shadow-slate-900/15"
								/>
							</div>
						{/key}
					</div>
					<div class="mt-4 flex items-center justify-between gap-2">
						<button
							type="button"
							aria-label="Previous"
							aria-controls="preview-slide"
							onclick={() => showSlide(currentSlide - 1)}
							class={arrowControl}
						>
							<svg
								aria-hidden="true"
								class="size-5"
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
								stroke-width="2"
							>
								<path stroke-linecap="round" stroke-linejoin="round" d="m15 18-6-6 6-6" />
							</svg>
						</button>
						<div class="flex items-center justify-center">
							{#each slides as slide, index (slide.alt)}
								<button
									type="button"
									aria-label="Show slide {index + 1}"
									aria-controls="preview-slide"
									aria-current={index === currentSlide ? 'true' : undefined}
									onclick={() => showSlide(index)}
									class={['group grid size-11 place-items-center rounded-full', focusRing]}
								>
									<span
										class="size-2.5 rounded-full bg-slate-300 group-hover:bg-teal-400 group-aria-[current=true]:bg-teal-700 motion-safe:transition-colors"
									></span>
								</button>
							{/each}
						</div>
						<button
							type="button"
							aria-label="Next"
							aria-controls="preview-slide"
							onclick={() => showSlide(currentSlide + 1)}
							class={arrowControl}
						>
							<svg
								aria-hidden="true"
								class="size-5"
								fill="none"
								viewBox="0 0 24 24"
								stroke="currentColor"
								stroke-width="2"
							>
								<path stroke-linecap="round" stroke-linejoin="round" d="m9 18 6-6-6-6" />
							</svg>
						</button>
					</div>
				</div>
			</section>

			<section aria-labelledby="features-heading">
				<h2 id="features-heading" class="mb-4 text-2xl font-bold text-slate-900">Features</h2>
				<div class="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
					{#each features as feature (feature.title)}
						<div
							class={[
								'rounded-xl border border-t-4 border-slate-200 bg-white p-5 shadow-sm',
								feature.accent
							]}
						>
							<h3 class="mb-2 font-bold text-slate-900">{feature.title}</h3>
							<p>{feature.description}</p>
						</div>
					{/each}
				</div>
			</section>
		</div>

		<section aria-labelledby="tech-heading">
			<h2 id="tech-heading" class="mb-4 text-2xl font-bold text-slate-900">Tech stack</h2>
			<div class="grid gap-4 sm:grid-cols-2">
				<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:col-span-2">
					<div
						role="img"
						aria-label="App architecture overview"
						class="rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-2"
					>
						<img src="/icons/architecture-diagram.svg" alt="" class="h-auto w-full" />
					</div>
				</div>
				<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="mb-2 font-bold text-slate-900">Svelte</h3>
					<p>The UI is built with Svelte 5 and SvelteKit.</p>
				</div>
				<div class="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
					<h3 class="mb-2 font-bold text-slate-900">Supabase</h3>
					<p>Accounts, shared lists, and saved tasks all run through Supabase.</p>
				</div>
			</div>
		</section>

		<section aria-labelledby="faq-heading">
			<h2 id="faq-heading" class="mb-4 text-2xl font-bold text-slate-900">FAQ</h2>
			<div class="grid items-start gap-3 sm:grid-cols-2">
				{#each faqColumns as questions, column (column)}
					<div class="space-y-3">
						{#each questions as [question, answer] (question)}
							<details class="rounded-xl border border-slate-200 bg-white shadow-sm">
								<summary
									class={['cursor-pointer rounded-xl p-4 font-semibold text-slate-900', focusRing]}
								>
									{question}
								</summary>
								<p class="px-4 pb-4">{answer}</p>
							</details>
						{/each}
					</div>
				{/each}
			</div>
		</section>
	</main>

	<footer class="border-t border-slate-200 bg-white">
		<div class="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-6 px-4 py-6">
			<a
				href="https://github.com/sorrymint/ListLite"
				class={['inline-flex min-h-11 items-center gap-2 hover:underline', focusRing]}
			>
				<img src="/icons/favicon.svg" alt="" class="h-6 w-auto" />
				<span>List Lite Source Code</span>
			</a>
			<a
				href="https://github.com/sorrymint"
				class={['inline-flex min-h-11 items-center gap-2 hover:underline', focusRing]}
			>
				<img src="/icons/GitHub_Invertocat_Black.svg" alt="" class="size-5" />
				GitHub
			</a>
			<a
				href="https://www.linkedin.com/in/lukematheis/"
				class={['inline-flex min-h-11 items-center gap-2 hover:underline', focusRing]}
			>
				<img src="/icons/LinkedIn_icon.svg" alt="" class="size-5" />
				LinkedIn
			</a>
		</div>
	</footer>
</div>
