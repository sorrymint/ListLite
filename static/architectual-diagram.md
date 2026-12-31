# LiteList and Supabase

```mermaid
flowchart LR
    browser["User's browser"]
    server["LiteList server<br/>SvelteKit + Supabase JS"]

    subgraph supabase["Supabase"]
        direction TB
        auth["Auth<br/>Accounts and sessions"]
        database[("Postgres database<br/>Lists, tasks, profiles and sharing<br/>Row-level security controls access")]
        storage[("Storage<br/>Private profile pictures")]
    end

    browser <-->|"Pages, requests and session cookies"| server
    server <-->|"Sign in and verify users"| auth
    server <-->|"Query data with Supabase JS"| database
    server <-->|"Process pictures and create signed URLs"| storage
    browser <-->|"Upload original and view picture"| storage

    classDef frontend fill:#f0fdfa,stroke:#14b8a6,color:#134e4a,stroke-width:2px
    classDef backend fill:#eff6ff,stroke:#2563eb,color:#1e3a8a,stroke-width:2px
    classDef data fill:#f5f3ff,stroke:#7c3aed,color:#4c1d95,stroke-width:2px
    class browser frontend
    class server backend
    class auth,database,storage data
```

Supabase JS is the database client; the app does not use a separate ORM. Profile
pictures are uploaded to private staging storage, cropped and converted to WebP
on the server with Sharp, then saved in private storage and accessed with
short-lived signed URLs.
