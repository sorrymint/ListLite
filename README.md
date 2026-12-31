# LiteList

![Logo](./static/icons/icon-no-bg.svg)

A demo to-do list app for [sorrymint](https://github.com/sorrymint) to learn backend as a service (BaaS).
It is a learning project, not a template for production use.

See [PROJECT_PLAN.md](./PROJECT_PLAN.md) for the architecture, current status, and next steps.

## AI Disclosure

This project was created with the help of AI tools.
I used this project not only to learn about BaaS, but also to learn how to work effectively with AI. I am learning to use AI tools to help me write code, documentation, and tests. I am also learning to use AI tools to help me understand and debug code.

## Quick start

Run Supabase commands to create local Supabase environment.
Account deletion requires the Supabase `service_role` key. For local development, run
`npx supabase status` and copy the value labeled `service_role key`. For a hosted project, find
it in the Supabase dashboard under **Project Settings → API Keys → Legacy API Keys → `service_role`**.
Set `SUPABASE_SERVICE_ROLE_KEY` to that value in `.env`, then restart the dev server. Do not commit
this key or expose it to client-side code.

```bash
npm install # Install Project dependencies.
npx supabase start       # starts the local Supabase stack
npx supabase db reset    # applies migrations and seed data (deletes local data!)
npm run dev              # Starts the SvelteKit dev server
```

## Commands

Just a list of useful commands for local development and testing.
Also see [`package.json`](package.json) for npm scripts.s

```bash
# Apply new migrations without deleting local data
npx supabase migration up

# Recreate the local database from migrations and seed (deletes local data)
npx supabase db reset

# Show what would be pushed to the remote database without actually pushing it
npx supabase db push --remote --dry-run

# Push changes to the remote database
npx supabase db push --remote
```

## How to use Wiremd

