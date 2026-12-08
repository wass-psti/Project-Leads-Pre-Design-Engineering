# CP-PL-PDE-01H-UAT.1: portable, unactivated release candidate.
# Node image manifest verified against Docker Hub before pinning.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS candidate
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl poppler-utils && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.26.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
COPY scripts/uat-preflight.mjs ./scripts/uat-preflight.mjs
ARG NEXT_PUBLIC_API_URL=/api/v1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
# This placeholder is used for generation only; no real database connection at build time.
RUN pnpm install --frozen-lockfile && DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm db:generate && pnpm build
ARG RELEASE_SHA
LABEL org.opencontainers.image.revision=${RELEASE_SHA}
RUN node --input-type=module -e 'import fs from "node:fs"; const revision=process.argv[1]; if(!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Release SHA required"); fs.writeFileSync("release-revision.json", JSON.stringify({revision})+"\n");' "$RELEASE_SHA"
USER node
EXPOSE 3000 4000
# No network listener by default. Hosted activation requires the genuine identity boundary.
CMD ["node", "scripts/uat-preflight.mjs", "--inspect"]
