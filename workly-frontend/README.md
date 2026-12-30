# Workly web app

Use [the root quick start](../README.md) to run the complete application.

For development, run the Go API on port 8080 with `CORS_ORIGIN=http://localhost:3000`, a private `DATABASE_URL` and a random `JWT_SECRET`. From this directory with Node.js 24 installed, run `npm ci` and `npm run dev`. Open [localhost:3000](http://localhost:3000).

The client reads `/config` at runtime. In development it defaults to `http://localhost:8080`. In production it uses the page origin. To use a separate API host, set `API_BASE_URL` on the frontend server and `CORS_ORIGIN` on the backend. Only public configuration belongs in the client.

Pages live in `app`, shared parts in `components`, server data in `hooks/use-queries.ts` and all colors and styles in `app/globals.css`. Filters and the open issue are part of the page address, so a copied link shows the same view.

`npm run build` produces a standalone Next.js server. The Dockerfile packages its static assets and public files. Fonts ship locally through Fontsource.
